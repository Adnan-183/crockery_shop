import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({
    example: 'uasd786asdf7978a6df9sa',
    description: 'OTP ID sent to API response when OTP is generated',
  })
  @IsNotEmpty()
  @IsString()
  otpId!: string;

  @ApiProperty({ example: 'Password@123', description: "User's password" })
  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  password!: string;
}
