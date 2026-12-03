import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty } from 'class-validator';
import { StoreRole } from '@prisma/client';

const ASSIGNABLE_STORE_ROLES = [StoreRole.ADMIN, StoreRole.STAFF] as const;

export class UpdateStoreMemberDto {
  @ApiProperty({
    enum: ASSIGNABLE_STORE_ROLES,
    example: StoreRole.ADMIN,
    description:
      'New store role for the member. Can only toggle between ADMIN and STAFF.',
  })
  @IsNotEmpty({ message: 'Store role is required' })
  @IsEnum(ASSIGNABLE_STORE_ROLES, {
    message: 'storeRole must be one of: ADMIN, STAFF',
  })
  storeRole!: (typeof ASSIGNABLE_STORE_ROLES)[number];
}
