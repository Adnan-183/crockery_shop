import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';
import { OtpRequestType } from '../otp.service';

export class VerifyEmailDto {
  @ApiProperty({
    example: 'user@example.com',
    description: "User's email address",
  })
  @IsNotEmpty()
  @IsEmail()
  @IsString()
  @Transform(({ value }: { value: string }) => value.toLowerCase().trim())
  email!: string;
}
