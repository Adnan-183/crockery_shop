import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class SigninDto {
  /// todo: change to username or email
  @ApiProperty({
    example: 'admin@superadmin.com',
    description: "User's email address",
  })
  @IsNotEmpty()
  @IsEmail()
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.toLowerCase().trim() : value,
  )
  email!: string;

  /// todo: add password strength validation
  @ApiProperty({ example: 'admin123', description: "User's password" })
  @IsNotEmpty()
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  password!: string;
}
