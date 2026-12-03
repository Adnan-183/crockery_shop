import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { OtpRequestType } from '../otp.service';

export class VerifyOtpDto {
  @ApiProperty({
    example: 'uasd786asdf7978a6df9sa',
    description: 'OTP ID sent to API response when OTP is generated',
  })
  @IsNotEmpty()
  @IsString()
  otpId!: string;

  @ApiProperty({
    example: '123456',
    description: "OTP code sent to user's email",
  })
  @IsNotEmpty()
  @IsString()
  otp!: string;

  @ApiProperty({
    example: 'verification',
    description:
      "Type of OTP request, either 'verification' or 'forgot-password'",
  })
  @IsNotEmpty()
  @IsString()
  type!: OtpRequestType;
}
