import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Store, StoreRole, User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { MailService } from '../mail/mail.services';
import { AssignStoreOwnerDto } from './dto';

const MERCHANT_ROLE_NAME = 'user';
const SUPER_ADMIN_ROLE_NAME = 'SuperAdmin';
const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type UserWithRole = User & { role: { name: string } };

/**
 * Builds the Admin Panel invitation link. `baseUrl` is the Admin Panel
 * origin only (no route) — the route is always appended here, so
 * STORE_OWNER_INVITE_BASE_URL must never include `/accept-store-invitation`.
 */
export function buildStoreOwnerInvitationUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/accept-store-invitation?token=${encodeURIComponent(token)}`;
}

/**
 * SENT: an invitation email was attempted and the mail provider accepted it.
 * FAILED: DB state (User + StoreUser OWNER + invitation) was created/updated
 * successfully, but the email did not go out — never reported as "sent".
 * NOT_APPLICABLE: the account was already active; no invitation was needed.
 */
export type InvitationDelivery = 'SENT' | 'FAILED' | 'NOT_APPLICABLE';

@Injectable()
export class StoreOwnerService {
  private readonly logger = new Logger(StoreOwnerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly config: ConfigService,
  ) {}

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token, 'utf8').digest('base64');
  }

  /** A merchant account that can't sign in until its invitation is accepted. */
  async createPendingUser(
    tx: Prisma.TransactionClient,
    email: string,
    firstName?: string,
    lastName?: string,
  ): Promise<UserWithRole> {
    const merchantRole = await tx.role.findUniqueOrThrow({ where: { name: MERCHANT_ROLE_NAME } });
    const placeholderPassword = crypto.randomBytes(32).toString('hex');
    const passwordHash = await bcrypt.hash(placeholderPassword, 10);
    return tx.user.create({
      data: {
        email,
        firstName: firstName ?? '',
        lastName: lastName ?? null,
        passwordHash,
        roleId: merchantRole.id,
        isVerified: false,
        isProfileCompleted: false,
      },
      include: { role: true },
    });
  }

  /**
   * Issues a fresh single-use invitation link for `userId` in `storeId`. A still
   * valid one is re-keyed (so any older link stops working) rather than piled up.
   * Returns the raw token; only its hash is stored.
   */
  async issueInvitation(tx: Prisma.TransactionClient, storeId: string, userId: string) {
    const existingInvitation = await tx.storeOwnerInvitation.findFirst({
      where: { storeId, userId, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_MS);

    if (existingInvitation) {
      await tx.storeOwnerInvitation.update({
        where: { id: existingInvitation.id },
        data: { tokenHash, expiresAt },
      });
    } else {
      await tx.storeOwnerInvitation.create({ data: { storeId, userId, tokenHash, expiresAt } });
    }
    return { rawToken, expiresAt };
  }

  /** The Admin Panel link for a raw invitation token, or null when no base URL is configured. */
  invitationUrlFor(rawToken: string): string | null {
    const baseUrl = this.config.get<string>('STORE_OWNER_INVITE_BASE_URL');
    return baseUrl ? buildStoreOwnerInvitationUrl(baseUrl, rawToken) : null;
  }

  /** Makes any unused invitation links for this person in this store unusable. */
  async cancelInvitations(tx: Prisma.TransactionClient | PrismaService, storeId: string, userId: string) {
    await tx.storeOwnerInvitation.deleteMany({ where: { storeId, userId, usedAt: null } });
  }

  /** ACTIVE once the person has set their password through an invitation (or signed up normally). */
  static memberStatus(user: Pick<User, 'isVerified' | 'isProfileCompleted'>): 'ACTIVE' | 'INVITED' {
    return user.isVerified && user.isProfileCompleted ? 'ACTIVE' : 'INVITED';
  }

  /** Platform-admin view of a store's owners, active and still invited. */
  async listOwners(store: Store) {
    const owners = await this.prisma.storeUser.findMany({
      where: { storeId: store.id, storeRole: StoreRole.OWNER },
      include: {
        user: { select: { id: true, email: true, firstName: true, lastName: true, isVerified: true, isProfileCompleted: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const pending = await this.prisma.storeOwnerInvitation.findMany({
      where: { storeId: store.id, usedAt: null, userId: { in: owners.map((o) => o.userId) } },
      select: { userId: true, expiresAt: true },
      orderBy: { createdAt: 'desc' },
    });
    return {
      message: 'Store owners retrieved successfully',
      data: owners.map(({ user, ...o }) => {
        const status = StoreOwnerService.memberStatus(user);
        const invite = pending.find((p) => p.userId === user.id);
        return {
          userId: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: StoreRole.OWNER,
          status,
          invitationExpiresAt: status === 'INVITED' ? (invite?.expiresAt ?? null) : null,
          createdAt: o.createdAt,
        };
      }),
    };
  }

  /**
   * Platform-admin removal of an owner (e.g. a mistaken or abandoned invite).
   * The store must keep at least one ACTIVE owner, so the last one can't be removed.
   * Any unused invitation link for them in this store stops working.
   */
  async removeOwner(store: Store, userId: string) {
    const membership = await this.prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: store.id, userId } },
      include: { user: { select: { isVerified: true, isProfileCompleted: true } } },
    });
    if (!membership || membership.storeRole !== StoreRole.OWNER) {
      throw new NotFoundException('Store owner not found');
    }
    if (StoreOwnerService.memberStatus(membership.user) === 'ACTIVE') {
      const activeOwners = await this.prisma.storeUser.count({
        where: { storeId: store.id, storeRole: StoreRole.OWNER, user: { isVerified: true, isProfileCompleted: true } },
      });
      if (activeOwners <= 1) {
        throw new ConflictException('A store needs at least one active owner; assign another owner first');
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await this.cancelInvitations(tx, store.id, userId);
      await tx.storeUser.delete({ where: { storeId_userId: { storeId: store.id, userId } } });
    });
    return { message: 'Store owner removed successfully' };
  }

  private buildOwnerResponse(
    store: Pick<Store, 'id' | 'name' | 'slug'>,
    user: Pick<User, 'id' | 'email' | 'firstName' | 'lastName'>,
    accountActive: boolean,
    invitationDelivery: InvitationDelivery,
  ) {
    let message: string;
    if (accountActive) {
      message = 'Store owner assigned successfully';
    } else if (invitationDelivery === 'FAILED') {
      // DB state (User + StoreUser OWNER + invitation) is real and correct;
      // only the email failed. Never claim delivery that didn't happen.
      message = 'Store owner created, but the invitation email could not be delivered';
    } else {
      message = 'Store owner invitation sent';
    }

    return {
      message,
      data: {
        store: { id: store.id, name: store.name, slug: store.slug },
        owner: {
          userId: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: StoreRole.OWNER,
          status: accountActive ? 'ACTIVE' : 'INVITED',
        },
        invitationRequired: !accountActive,
        invitationDelivery,
      },
    };
  }

  /**
   * Platform-admin-only. Assigns OWNER StoreAccess for `store` to the user
   * behind `dto.email`, creating a pending (unusable-password) account and
   * emailing an activation invitation if no account exists yet. Never
   * touches the caller's own StoreAccess, Store.ownerId, or any membership
   * on a different store.
   */
  async assignOwner(store: Store, dto: AssignStoreOwnerDto, attempt = 0) {
    const email = dto.email;

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      include: { role: true },
    });

    if (existingUser && existingUser.role.name === SUPER_ADMIN_ROLE_NAME) {
      throw new ConflictException(
        'This email belongs to a platform administrator account and cannot be assigned as a merchant Store owner. Use a separate merchant account.',
      );
    }

    let result: {
      user: UserWithRole;
      accountActive: boolean;
      invitationToken: string | null;
    };

    try {
      result = await this.prisma.$transaction(async (tx) => {
        let user: UserWithRole;

        if (existingUser) {
          user = existingUser;
        } else {
          user = await this.createPendingUser(tx, email, dto.firstName, dto.lastName);
        }

        await tx.storeUser.upsert({
          where: { storeId_userId: { storeId: store.id, userId: user.id } },
          update: { storeRole: StoreRole.OWNER },
          create: {
            storeId: store.id,
            userId: user.id,
            storeRole: StoreRole.OWNER,
          },
        });

        const accountActive = user.isVerified && user.isProfileCompleted;
        let invitationToken: string | null = null;

        if (!accountActive) {
          invitationToken = (await this.issueInvitation(tx, store.id, user.id)).rawToken;
        }

        return { user, accountActive, invitationToken };
      });
    } catch (error) {
      // Two concurrent requests for the same unknown email can both pass the
      // findUnique-is-null check above; the loser hits the email unique
      // constraint here. Re-resolve to the row the winner created and
      // proceed as the "existing user" case instead of failing the request.
      if (
        !existingUser &&
        attempt === 0 &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        JSON.stringify(error.meta ?? {}).includes('email')
      ) {
        this.logger.warn(
          `Owner assignment race on email for store ${store.id}; retrying against the existing row`,
        );
        return this.assignOwner(store, dto, attempt + 1);
      }
      throw error;
    }

    let invitationDelivery: InvitationDelivery = 'NOT_APPLICABLE';

    if (result.invitationToken) {
      invitationDelivery = await this.deliverInvitation(
        store,
        result.user.email,
        result.invitationToken,
      );
    }

    return this.buildOwnerResponse(store, result.user, result.accountActive, invitationDelivery);
  }

  /**
   * Sends the invitation email and reports whether it actually went out.
   * The owner/invitation DB rows are already committed by the time this
   * runs, so a delivery failure here must never surface as a 500 or roll
   * anything back — it's reported truthfully in the response instead, and
   * always logged (at error level) so a real production failure is never
   * silently swallowed.
   */
  async deliverInvitation(
    store: Pick<Store, 'id' | 'name'>,
    email: string,
    rawToken: string,
    role: StoreRole = StoreRole.OWNER,
  ): Promise<InvitationDelivery> {
    const baseUrl = this.config.get<string>('STORE_OWNER_INVITE_BASE_URL');

    if (!baseUrl) {
      // No safe URL can be built without a configured base — never fall
      // back to a guessed/misleading domain, and never email the raw token
      // on its own.
      this.logger.error(
        `STORE_OWNER_INVITE_BASE_URL is not configured; cannot build a store owner invitation link for store ${store.id}`,
      );
      return 'FAILED';
    }

    const invitationUrl = buildStoreOwnerInvitationUrl(baseUrl, rawToken);
    const expiresInDays = Math.round(INVITATION_TTL_MS / (24 * 60 * 60 * 1000));

    try {
      if (role === StoreRole.OWNER) {
        await this.mailService.sendStoreOwnerInvitationEmail(email, store.name, invitationUrl, expiresInDays);
      } else {
        await this.mailService.sendStoreInvitationEmail(email, store.name, invitationUrl, expiresInDays, role);
      }
      return 'SENT';
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      this.logger.error(
        `Store owner invitation email delivery failed for store ${store.id}: ${reason}`,
      );

      if (this.config.get<string>('NODE_ENV') !== 'production') {
        // Dev-only convenience so the flow can be exercised end-to-end
        // without working SMTP. The link is single-use, Store/OWNER-bound
        // and never appears in any API response — only here, in a local
        // server log, gated to non-production.
        this.logger.warn(
          `[dev-only] SMTP unavailable — invitation link for manual testing: ${invitationUrl}`,
        );
      }

      return 'FAILED';
    }
  }

  /**
   * Public. Consumes a store-owner invitation token and sets the invited
   * user's real credentials. Takes no storeId/role input — both were fixed
   * when the invitation (and its StoreUser(OWNER) row) were created.
   */
  async acceptInvitation(token: string, password: string) {
    const tokenHash = this.hashToken(token);

    const invitation = await this.prisma.storeOwnerInvitation.findUnique({
      where: { tokenHash },
    });

    if (!invitation) {
      throw new NotFoundException('Invalid or expired invitation');
    }

    if (invitation.usedAt) {
      throw new ForbiddenException('This invitation has already been used');
    }

    if (invitation.expiresAt < new Date()) {
      throw new ForbiddenException('This invitation has expired');
    }

    // Single-use, atomic: only succeeds if still unused at the moment of the
    // update, mirroring the refresh-token rotation pattern in AuthService.
    const consumed = await this.prisma.storeOwnerInvitation.updateMany({
      where: { id: invitation.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    if (consumed.count !== 1) {
      throw new ForbiddenException('This invitation has already been used');
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await this.prisma.user.update({
      where: { id: invitation.userId },
      data: {
        passwordHash: hashedPassword,
        isVerified: true,
        isProfileCompleted: true,
      },
    });

    return {
      message: 'Your account is activated. You can now log in.',
    };
  }
}
