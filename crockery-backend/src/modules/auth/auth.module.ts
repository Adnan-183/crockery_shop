import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtModule } from '@nestjs/jwt';
import { JwtConfig } from '../../config';
import { OtpService } from './otp.service';
import { PrismaModule } from '../../database/prisma.module';
import { JwtStrategy } from './strategy';
import { MailService } from '../mail/mail.services';
import { StoreModule } from '../store/store.module';

@Module({
  imports: [
    JwtModule.registerAsync({
      useClass: JwtConfig,
    }),
    PrismaModule,
    StoreModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, OtpService, JwtStrategy, MailService],
  exports: [AuthService],
})
export class AuthModule {}
