import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { SigninDto, SignupDto } from './dto';
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_MS } from './auth-cookies';

const SUPER_ADMIN_ROLE = 'SuperAdmin';
const PLATFORM_ADMIN_STORE_LIMIT = 100;
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password.';
const INVALID_REFRESH_MESSAGE = 'Invalid or expired refresh token';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  // Compared against when the email is unknown so both failure paths cost one bcrypt.
  private readonly dummyPasswordHash = bcrypt.hashSync('unknown-user-placeholder', 10);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private jwt: JwtService,
  ) {}

  async signup(payload: SignupDto) {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: payload.email },
    });

    if (existingUser?.isProfileCompleted) {
      throw new ConflictException('Email is already registered');
    }

    if (existingUser) {
      throw new ConflictException(
        'A signup attempt has already been made with this email. Please complete that process.',
      );
    }

    await this.ensureEmailVerifiedForSignup(payload.email);

    const role = await this.prisma.role.findFirst({
      where: { name: 'user' },
    });

    if (!role) {
      throw new NotFoundException('Default user role not found');
    }

    const hashedPassword = await bcrypt.hash(payload.password, 10);

    await this.prisma.user.create({
      data: {
        email: payload.email,
        firstName: payload.firstName,
        lastName: payload.lastName,
        passwordHash: hashedPassword,
        roleId: role.id,
        isVerified: true,
        isProfileCompleted: true,
      },
    });
    // The verification code did its job; it must not linger as a credential.
    await this.prisma.oTP.deleteMany({ where: { generatedFor: payload.email } });

    return {
      message: 'Signup successful. You can now login.',
    };
  }

  generateRefreshToken() {
    const token = crypto.randomBytes(32).toString('base64');

    return {
      token,
      hash: this.hashToken(token),
    };
  }

  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token, 'utf8').digest('base64');
  }

  async login(payload: SigninDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: payload.email },
      include: {
        role: {
          include: { permissions: true },
        },
      },
    });

    if (!user) {
      await bcrypt.compare(payload.password, this.dummyPasswordHash);
      this.logger.warn('Login rejected: unknown account');
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    await this.releaseExpiredAccountLock(user.id, user.maxLockedUntil);

    if (
      user.isBlocked &&
      user.maxLockedUntil &&
      user.maxLockedUntil.getTime() > Date.now()
    ) {
      const remaining = user.maxLockedUntil.getTime() - Date.now();

      throw new ForbiddenException(
        `Account blocked. Try again in ${Math.ceil(remaining / 60000)} minutes`,
      );
    }

    const isMatch = await bcrypt.compare(payload.password, user.passwordHash);

    if (!isMatch) {
      this.logger.warn(`Login rejected: wrong password (user ${user.id})`);
      await this.recordFailedLogin(user.id);
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    // Only reachable with the correct password, so it does not reveal that an
    // arbitrary email is registered.
    if (!user.isVerified) {
      throw new ForbiddenException('OTP verification required');
    }

    const refreshToken = this.generateRefreshToken();
    const session = await this.prisma.session.create({
      data: {
        userId: user.id,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        refreshTokenHash: refreshToken.hash,
        refreshTokenExpiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      },
    });

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        loginAttempts: 0,
        isBlocked: false,
        maxLockedUntil: null,
      },
    });

    return {
      accessToken: await this.getAccessToken(user.id, session.id),
      refreshToken: refreshToken.token,
    };
  }

  async getAccessToken(userId: string, sessionId: string) {
    const secret = this.config.get<string>('JWT_SECRET_KEY');

    if (!secret) {
      throw new Error('JWT secret not configured');
    }

    return this.jwt.signAsync(
      {
        sub: userId,
        sessionId,
      },
      {
        secret,
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      },
    );
  }

  /**
   * The refresh token is the credential: the session is located by the hash of
   * the presented token, so an expired/missing access token does not matter.
   * Rotation is single-use and atomic — the UPDATE only succeeds if the stored
   * hash is still the one presented, so a replayed or concurrently-used token
   * is rejected.
   */
  async refreshToken(refreshToken: string | undefined) {
    if (!refreshToken || typeof refreshToken !== 'string') {
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    const currentHash = this.hashToken(refreshToken);
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: currentHash },
    });

    if (!session) {
      this.logger.warn('Refresh rejected: no session for presented token');
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    const now = new Date();
    if (
      session.invalidatedAt ||
      session.expiresAt <= now ||
      session.refreshTokenExpiresAt <= now
    ) {
      this.logger.warn(`Refresh rejected: session ${session.id} ended or expired`);
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true },
    });

    if (!user) {
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    const newRefreshToken = this.generateRefreshToken();
    const rotated = await this.prisma.session.updateMany({
      where: {
        id: session.id,
        refreshTokenHash: currentHash,
        invalidatedAt: null,
      },
      data: {
        refreshTokenHash: newRefreshToken.hash,
        refreshTokenExpiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      },
    });

    if (rotated.count !== 1) {
      this.logger.warn(`Refresh rejected: token already rotated (session ${session.id})`);
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    return {
      accessToken: await this.getAccessToken(session.userId, session.id),
      refreshToken: newRefreshToken.token,
    };
  }

  /**
   * Current user + the stores they can act in. The caller identity comes only
   * from the authenticated request; nothing here is client-supplied.
   *
   * - Normal users: only stores where they have a StoreUser membership
   *   (inactive stores included, flagged isActive=false; StoreContextGuard
   *   still refuses to operate on them).
   * - SuperAdmin: platform-admin access to stores (accessType PLATFORM_ADMIN,
   *   `role` is their real StoreUser role or null — no fake memberships).
   */
  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: { select: { name: true } },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Unauthorized');
    }

    const storeSelect = { id: true, name: true, slug: true, isActive: true } as const;

    const memberships = await this.prisma.storeUser.findMany({
      where: { userId: user.id },
      select: { storeRole: true, store: { select: storeSelect } },
      orderBy: { store: { name: 'asc' } },
    });

    const isPlatformAdmin = user.role.name === SUPER_ADMIN_ROLE;
    let stores: {
      id: string;
      name: string;
      slug: string;
      isActive: boolean;
      role: string | null;
      accessType: 'MEMBERSHIP' | 'PLATFORM_ADMIN';
    }[];

    if (isPlatformAdmin) {
      const roleByStore = new Map(
        memberships.map((m) => [m.store.id, m.storeRole as string]),
      );
      const allStores = await this.prisma.store.findMany({
        select: storeSelect,
        orderBy: { name: 'asc' },
        take: PLATFORM_ADMIN_STORE_LIMIT,
      });
      stores = allStores.map((store) => ({
        ...store,
        role: roleByStore.get(store.id) ?? null,
        accessType: 'PLATFORM_ADMIN' as const,
      }));
    } else {
      stores = memberships.map((m) => ({
        ...m.store,
        role: m.storeRole as string,
        accessType: 'MEMBERSHIP' as const,
      }));
    }

    return {
      message: 'Authenticated user retrieved successfully',
      data: {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role.name,
          isPlatformAdmin,
        },
        stores,
      },
    };
  }

  async logout(sessionId: string) {
    await this.prisma.session.update({
      where: {
        id: sessionId,
      },
      data: {
        invalidatedAt: new Date(),
      },
    });

    return {
      message: 'Logout successful',
      status: 200,
    };
  }

  private async ensureEmailVerifiedForSignup(email: string) {
    const verifiedOtp = await this.prisma.oTP.findFirst({
      where: {
        generatedFor: email,
        isUsed: true,
        isVerified: true,
        expiresAt: {
          gte: new Date(),
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });

    if (!verifiedOtp) {
      throw new ForbiddenException('Please verify your email before signup.');
    }
  }

  private async releaseExpiredAccountLock(
    userId: string,
    maxLockedUntil: Date | null,
  ) {
    if (!maxLockedUntil || maxLockedUntil.getTime() > Date.now()) {
      return;
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        isBlocked: false,
        loginAttempts: 0,
        maxLockedUntil: null,
      },
    });
  }

  private async recordFailedLogin(userId: string) {
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        loginAttempts: { increment: 1 },
      },
    });

    if (updated.loginAttempts < 5) {
      return;
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        isBlocked: true,
        maxLockedUntil: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    throw new ForbiddenException('Account temporarily blocked');
  }
}
