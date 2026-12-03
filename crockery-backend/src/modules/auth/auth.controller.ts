import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  AcceptStoreOwnerInvitationDto,
  ForgotEmailDto,
  ResendOtpDto,
  ResetPasswordDto,
  SigninDto,
  SignupDto,
  VerifyEmailDto,
  VerifyOtpDto,
} from './dto';
import { AuthService } from './auth.service';
import { REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from './auth-cookies';
import { OtpRequestType, OtpService } from './otp.service';
import { IpBlockerGuard, JwtGuard } from '../../core/guards';
import { GetUser } from '../../config/decorators';
import { StoreOwnerService } from '../store/store-owner.service';
import express from 'express';
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private otpService: OtpService,
    private storeOwnerService: StoreOwnerService,
  ) {}

  @UseGuards(IpBlockerGuard)
  @Post('login')
  @HttpCode(200)
  async login(@Body() signinDto: SigninDto, @Res() res: express.Response) {
    const result = await this.authService.login(signinDto);
    setAuthCookies(res, result);
    return res.send({
      message: 'login successful',
    });
  }

  @UseGuards(JwtGuard)
  @Get('me')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async me(@GetUser('id') userId: string) {
    return this.authService.getMe(userId);
  }

  @Post('signup')
  @HttpCode(200)
  async signup(@Body() signupDto: SignupDto) {
    return this.authService.signup(signupDto);
  }

  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(@Body() verifyEmailDto: VerifyEmailDto) {
    return this.otpService.sendOtp(
      verifyEmailDto.email,
      OtpRequestType.VERIFICATION,
    );
  }

  @Post('verify-otp')
  @HttpCode(200)
  async verifyOtp(@Body() verifyOtpDto: VerifyOtpDto) {
    return this.otpService.verifyOtp(
      verifyOtpDto.otpId,
      verifyOtpDto.otp,
      verifyOtpDto.type,
    );
  }

  @Post('forgot-password')
  @HttpCode(200)
  async forgotPassword(@Body() forgotEmailDto: ForgotEmailDto) {
    return this.otpService.sendOtp(
      forgotEmailDto.email,
      OtpRequestType.FORGOT_PASSWORD,
    );
  }

  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(@Body() resetPasswordDto: ResetPasswordDto) {
    return this.otpService.resetPassword(
      resetPasswordDto.otpId,
      resetPasswordDto.password,
    );
  }

  @Post('resend-otp')
  @HttpCode(200)
  async resendOtp(@Body() resendOtpDto: ResendOtpDto) {
    return this.otpService.resendOtp(resendOtpDto.otpId);
  }

  @Post('accept-store-invitation')
  @HttpCode(200)
  async acceptStoreInvitation(@Body() dto: AcceptStoreOwnerInvitationDto) {
    return this.storeOwnerService.acceptInvitation(dto.token, dto.password);
  }

  @Post('refresh-token')
  @HttpCode(200)
  async refreshToken(
    @Req() req: express.Request,
    @Res() res: express.Response,
  ) {
    const refreshToken = req.cookies?.[REFRESH_COOKIE];

    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const result = await this.authService.refreshToken(refreshToken);
    setAuthCookies(res, result);

    return res.send({
      message: 'Token refreshed successfully',
    });
  }

  @UseGuards(JwtGuard)
  @Post('logout')
  @HttpCode(200)
  async logout(
    @GetUser() user: { sessionId: string },
    @Res() res: express.Response,
  ) {
    await this.authService.logout(user.sessionId);
    clearAuthCookies(res);
    return res.send({
      message: 'Logout successful',
    });
  }
}
