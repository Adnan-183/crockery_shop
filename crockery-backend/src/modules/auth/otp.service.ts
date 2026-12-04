import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'node:crypto';
import { MailService } from '../mail/mail.services';

/** How long after a code is verified it may still be used to set a new password. */
export const PASSWORD_RESET_WINDOW_MS = 15 * 60 * 1000;

/** Wrong guesses allowed before a code is consumed. Caps brute-force of the 6-digit code. */
export const MAX_OTP_ATTEMPTS = 5;

/** Minimum gap between OTPs for one email — a true per-email rate limit, even after a code is consumed. */
export const OTP_REQUEST_COOLDOWN_MS = 60 * 1000;

export enum OtpRequestType {
  VERIFICATION = 'verification',
  FORGOT_PASSWORD = 'forgot-password',
}

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private mailService: MailService,
  ) {}

  // Never log the raw error: ORM errors embed query arguments (which can include OTP codes).
  private logUnexpected(action: string, error: unknown) {
    if (error instanceof HttpException) return;
    const name = error instanceof Error ? error.name : 'UnknownError';
    this.logger.error(`Unexpected error while ${action}: ${name}`);
  }

  /** Six digits from a cryptographically secure source (Math.random is predictable). */
  generateOtp(): string {
    return randomInt(100000, 1000000).toString();
  }

  async sendOtp(email: string, otpRequestType: OtpRequestType) {
    await this.checkEmailForOtpRequest(email, otpRequestType);

    const lastOtp = await this.prisma.oTP.findFirst({
      where: { generatedFor: email },
      orderBy: { createdAt: 'desc' },
    });

    // One code per email per cooldown, regardless of whether the last one was
    // used, verified or locked — otherwise a locked code could be re-minted in
    // a loop to keep brute-forcing.
    if (lastOtp) {
      const diff = Date.now() - lastOtp.createdAt.getTime();
      if (diff < OTP_REQUEST_COOLDOWN_MS) {
        throw new ForbiddenException(
          'Please wait before requesting another OTP',
        );
      }
    }

    await this.prisma.oTP.deleteMany({
      where: { generatedFor: email },
    });

    const otp = this.generateOtp();

    const otpRecord = await this.prisma.oTP.create({
      data: {
        code: otp,
        generatedFor: email,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    await this.mailService.sendEmail(email, 'Your OTP Code', otp);
    return {
      otpId: otpRecord.id,
    };
  }

  async verifyOtp(otpId: string, code: string, status: OtpRequestType) {
    try {
      const otpRecord = await this.prisma.oTP.findUnique({
        where: {
          id: otpId,
        },
      });
      if (!otpRecord) {
        throw new ForbiddenException('Invalid OTP');
      }
      if (otpRecord.isUsed) {
        throw new ForbiddenException('OTP has already been used');
      }
      if (otpRecord.expiresAt < new Date()) {
        throw new ForbiddenException('OTP has expired');
      }
      if (otpRecord.code !== code) {
        const attempts = (otpRecord.attempts ?? 0) + 1;
        // Consume the code once the guess budget is spent, so the remaining
        // codes in the 6-digit space can never be searched against it.
        if (attempts >= MAX_OTP_ATTEMPTS) {
          await this.prisma.oTP.update({
            where: { id: otpId },
            data: { attempts, isUsed: true },
          });
          throw new ForbiddenException(
            'Too many incorrect attempts. Please request a new code.',
          );
        }
        await this.prisma.oTP.update({
          where: { id: otpId },
          data: { attempts },
        });
        throw new ForbiddenException('Invalid OTP');
      }
      await this.checkEmailForOtpRequest(otpRecord.generatedFor, status);

      await this.prisma.oTP.update({
        where: {
          id: otpId,
        },
        data: {
          isUsed: true,
          isVerified: true,
        },
      });

      return {
        message: 'OTP verified successfully',
      };
    } catch (error) {
      this.logUnexpected('verifying OTP', error);
      throw error;
    }
  }

  async resendOtp(otpId: string) {
    try {
      const otpRecord = await this.prisma.oTP.findUnique({
        where: {
          id: otpId,
        },
      });
      if (!otpRecord) {
        throw new NotFoundException('OTP record not found');
      }

      if (otpRecord.isUsed || otpRecord.isVerified) {
        throw new ForbiddenException(
          'OTP has already been verified. Please request a new OTP.',
        );
      }

      const diff = Date.now() - otpRecord.updatedAt.getTime();
      if (diff < 60 * 1000) {
        throw new ForbiddenException(
          'Please wait before requesting another OTP',
        );
      }

      const newOtp = this.generateOtp();
      await this.prisma.oTP.update({
        where: {
          id: otpId,
        },
        data: {
          code: newOtp,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000), // Reset OTP validity
          isUsed: false, // Reset OTP usage
          isVerified: false,
          attempts: 0, // Fresh code gets a fresh guess budget
        },
      });

      await this.mailService.sendEmail(
        otpRecord.generatedFor,
        'Your OTP Code',
        newOtp,
      );
      return {
        message: 'OTP resent successfully',
        otpId: otpRecord.id,
      };
    } catch (error) {
      this.logUnexpected('resending OTP', error);
      throw error;
    }
  }

  async resetPassword(otpId: string, password: string) {
    try {
      const otpRecord = await this.prisma.oTP.findUnique({
        where: {
          id: otpId,
        },
      });

      if (!otpRecord) {
        throw new NotFoundException('OTP record not found');
      }

      if (!otpRecord.isVerified) {
        throw new ForbiddenException('OTP has not been verified');
      }

      // A verified code is only good for a short while, and only once (below).
      if (
        Date.now() - otpRecord.updatedAt.getTime() >
        PASSWORD_RESET_WINDOW_MS
      ) {
        throw new ForbiddenException(
          'This reset code has expired. Please request a new one.',
        );
      }

      const user = await this.prisma.user.findUnique({
        where: { email: otpRecord.generatedFor },
      });

      if (!user) {
        throw new NotFoundException('User not found');
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      await this.prisma.$transaction(async (tx) => {
        // Consuming the code is the lock: of two concurrent resets with the
        // same code only one deletes it, the other changes nothing.
        const consumed = await tx.oTP.deleteMany({
          where: { id: otpId, isVerified: true },
        });
        if (consumed.count === 0) {
          throw new ForbiddenException(
            'This reset code was already used. Please request a new one.',
          );
        }
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash: hashedPassword },
        });
        // Whoever knew the old password is signed out everywhere.
        await tx.session.updateMany({
          where: { userId: user.id, invalidatedAt: null },
          data: { invalidatedAt: new Date() },
        });
        // Any other outstanding code for this email is void too.
        await tx.oTP.deleteMany({
          where: { generatedFor: otpRecord.generatedFor },
        });
      });

      return {
        message: 'Password reset successfully',
      };
    } catch (error) {
      this.logUnexpected('resetting password', error);
      throw error;
    }
  }

  private async checkEmailForOtpRequest(
    email: string,
    otpRequestType: OtpRequestType,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (otpRequestType === OtpRequestType.VERIFICATION) {
      this.checkEmailForVerificationOtp(user);
      return;
    }

    this.checkUserForForgotPasswordOtp(user);
  }

  private checkEmailForVerificationOtp(
    user: { isVerified: boolean; isProfileCompleted: boolean } | null,
  ) {
    if (!user) {
      return;
    }

    if (user.isVerified && user.isProfileCompleted) {
      throw new ConflictException(
        'User already exists and is verified. Please login.',
      );
    }

    if (!user.isProfileCompleted) {
      throw new ConflictException(
        'A signup attempt already exists for this email. Please complete signup.',
      );
    }
  }

  private checkUserForForgotPasswordOtp(
    user: { isVerified: boolean; isProfileCompleted: boolean } | null,
  ) {
    if (!user) {
      throw new NotFoundException('No account found with this email.');
    }

    if (!user.isProfileCompleted) {
      throw new ForbiddenException(
        'Signup is not complete for this account. Please complete signup first.',
      );
    }

    if (!user.isVerified) {
      throw new ForbiddenException(
        'Email is not verified. Please verify your email before resetting password.',
      );
    }
  }
}
