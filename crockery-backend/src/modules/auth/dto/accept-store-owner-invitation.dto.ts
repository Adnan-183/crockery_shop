import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MinLength } from 'class-validator';

export class AcceptStoreOwnerInvitationDto {
  @ApiProperty({
    example: 'raw-invitation-token-from-the-emailed-link',
    description: 'The invitation token sent to the invited owner by email',
  })
  @IsNotEmpty({ message: 'Token is required' })
  @IsString({ message: 'Token must be a string' })
  token!: string;

  @ApiProperty({ example: 'Password@123', description: 'New account password' })
  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @Transform(({ value }: { value: string }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  password!: string;
}
