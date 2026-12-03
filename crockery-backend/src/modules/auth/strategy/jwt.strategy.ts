import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../../database/prisma.service';

interface JwtPayload {
  sub: string;
  sessionId: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
  ) {
    const secret = config.get<string>('JWT_SECRET_KEY');
    if (!secret) {
      throw new NotFoundException('JWT_SECRET is missing in .env file');
    }
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (req) => {
          if (req?.cookies?.accessToken) {
            return req.cookies.accessToken;
          }
          return null;
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: secret,
    });
  }

  async validate(payload: JwtPayload) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: payload.sub,
      },
      include: {
        role: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    const session = await this.prisma.session.findUnique({
      where: {
        id: payload.sessionId,
      },
    });

    if (!session) {
      throw new UnauthorizedException('Unauthorized - session not found');
    }

    if (session.invalidatedAt) {
      throw new UnauthorizedException('Unauthorized - session expired');
    }

    if (session.userId !== user.id) {
      throw new UnauthorizedException(
        'Unauthorized - session does not belong to user',
      );
    }

    if (session.expiresAt < new Date()) {
      throw new UnauthorizedException('Unauthorized - session expired');
    }

    return {
      id: user.id,
      email: user.email,
      sessionId: session.id,
      roleId: user.roleId,
      role: user.role.name,
    };
  }
}
