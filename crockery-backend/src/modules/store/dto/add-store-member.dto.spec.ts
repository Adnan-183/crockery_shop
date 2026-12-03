import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { StoreRole } from '@prisma/client';
import { AddStoreMemberDto } from './add-store-member.dto';
import { UpdateStoreMemberDto } from './update-store-member.dto';

describe('AddStoreMemberDto', () => {
  it('rejects OWNER as a requested storeRole', async () => {
    const dto = plainToInstance(AddStoreMemberDto, {
      userId: 'user2',
      storeRole: StoreRole.OWNER,
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'storeRole')).toBe(true);
  });

  it('accepts ADMIN and STAFF', async () => {
    for (const storeRole of [StoreRole.ADMIN, StoreRole.STAFF]) {
      const dto = plainToInstance(AddStoreMemberDto, { userId: 'user2', storeRole });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    }
  });
});

describe('UpdateStoreMemberDto', () => {
  it('rejects OWNER as a requested storeRole', async () => {
    const dto = plainToInstance(UpdateStoreMemberDto, { storeRole: StoreRole.OWNER });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'storeRole')).toBe(true);
  });
});
