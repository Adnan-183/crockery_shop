import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { StoreRole } from '@prisma/client';
import { StoreMemberService } from './store-member.service';

const store: any = { id: 'store-a', ownerId: 'owner1' };

function makePrisma(overrides: any = {}) {
  return {
    user: { findUnique: jest.fn().mockResolvedValue({ id: 'user2' }) },
    storeUser: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      ...overrides,
    },
  };
}

describe('StoreMemberService', () => {
  it('prevents adding a duplicate membership', async () => {
    const prisma = makePrisma({
      findUnique: jest.fn().mockResolvedValue({ storeId: 'store-a', userId: 'user2' }),
    });
    const service = new StoreMemberService(prisma as any, {} as any);

    await expect(
      service.addMember(store, { userId: 'user2', storeRole: StoreRole.STAFF }),
    ).rejects.toThrow(ConflictException);
  });

  it('cannot downgrade the OWNER membership', async () => {
    const prisma = makePrisma({
      findUnique: jest
        .fn()
        .mockResolvedValue({ storeId: 'store-a', userId: 'owner1', storeRole: StoreRole.OWNER }),
    });
    const service = new StoreMemberService(prisma as any, {} as any);

    await expect(
      service.updateMember(store, 'owner1', { storeRole: StoreRole.ADMIN }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.storeUser.update).not.toHaveBeenCalled();
  });

  it('cannot delete the OWNER membership', async () => {
    const prisma = makePrisma({
      findUnique: jest
        .fn()
        .mockResolvedValue({ storeId: 'store-a', userId: 'owner1', storeRole: StoreRole.OWNER }),
    });
    const service = new StoreMemberService(prisma as any, {} as any);

    await expect(service.removeMember(store, 'owner1')).rejects.toThrow(ForbiddenException);
    expect(prisma.storeUser.delete).not.toHaveBeenCalled();
  });

  it('allows updating an ADMIN membership to STAFF', async () => {
    const prisma = makePrisma({
      findUnique: jest
        .fn()
        .mockResolvedValue({ storeId: 'store-a', userId: 'user2', storeRole: StoreRole.ADMIN }),
      update: jest.fn().mockResolvedValue({
        storeRole: StoreRole.STAFF,
        user: { id: 'user2', email: 'u2@example.com', firstName: 'U', lastName: null, isVerified: true, isProfileCompleted: true },
      }),
    });
    const service = new StoreMemberService(prisma as any, {} as any);

    await service.updateMember(store, 'user2', { storeRole: StoreRole.STAFF });
    expect(prisma.storeUser.update).toHaveBeenCalledWith({
      where: { storeId_userId: { storeId: 'store-a', userId: 'user2' } },
      data: { storeRole: StoreRole.STAFF },
      include: expect.anything(),
    });
  });

  it('throws NotFoundException when the target membership does not exist', async () => {
    const prisma = makePrisma({ findUnique: jest.fn().mockResolvedValue(null) });
    const service = new StoreMemberService(prisma as any, {} as any);

    await expect(service.removeMember(store, 'ghost')).rejects.toThrow(NotFoundException);
  });
});
