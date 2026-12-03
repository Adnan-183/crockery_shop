import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { AssignStoreOwnerDto } from './assign-store-owner.dto';

const INVITABLE_ROLES = ['ADMIN', 'STAFF'] as const;

/** Owner invites a teammate by email: same email/name rules as owner onboarding, plus the role. */
export class InviteStoreMemberDto extends AssignStoreOwnerDto {
  @ApiProperty({ enum: INVITABLE_ROLES, example: 'STAFF' })
  @IsEnum(INVITABLE_ROLES, { message: 'storeRole must be ADMIN or STAFF' })
  storeRole!: (typeof INVITABLE_ROLES)[number];
}
