import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsString } from 'class-validator';
import { StoreRole } from '@prisma/client';

const ASSIGNABLE_STORE_ROLES = [StoreRole.ADMIN, StoreRole.STAFF] as const;

export class AddStoreMemberDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'User ID of the user to add as a store member',
  })
  @IsNotEmpty({ message: 'User ID is required' })
  @IsString({ message: 'User ID must be a string' })
  @Transform(({ value }: { value: any }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  userId!: string;

  @ApiProperty({
    enum: ASSIGNABLE_STORE_ROLES,
    example: StoreRole.STAFF,
    description: 'Store role to assign. OWNER cannot be assigned here.',
  })
  @IsNotEmpty({ message: 'Store role is required' })
  @IsEnum(ASSIGNABLE_STORE_ROLES, {
    message: 'storeRole must be one of: ADMIN, STAFF',
  })
  storeRole!: (typeof ASSIGNABLE_STORE_ROLES)[number];
}
