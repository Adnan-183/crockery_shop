import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class ResendOtpDto {
  @ApiProperty({
    example: 'uasd786asdf7978a6df9sa',
    description: 'OTP ID sent to API response when OTP is generated',
  })
  @IsNotEmpty()
  @IsString()
  otpId!: string;
}
