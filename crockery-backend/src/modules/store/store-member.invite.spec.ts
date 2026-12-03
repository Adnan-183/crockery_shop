import { ConflictException, ForbiddenException } from '@nestjs/common';
import { StoreRole } from '@prisma/client';
import { StoreMemberService } from './store-member.service';
import { StoreOwnerService } from './store-owner.service';

const store = { id: 'store-a', name: 'Urban Threads', slug: 'urban-threads', ownerId: null } as any;
const activeUser = { id: 'u-active', email: 'ali@example.com', firstName: 'Ali', lastName: null, isVerified: true, isProfileCompleted: true, role: { name: 'user' } };
const pendingUser = { id: 'u-new', email: 'new@example.com', firstName: '', lastName: null, isVerified: false, isProfileCompleted: false, role: { name: 'user' } };

function setup(over: { user?: any; membership?: any } = {}) {
  const tx: any = {
    storeUser: {
      create: jest.fn().mockResolvedValue({}),
      findUniqueOrThrow: jest.fn(async ({ where }: any) => ({
        storeId: 'store-a',
        userId: where.storeId_userId.userId,
        storeRole: StoreRole.STAFF,
        createdAt: new Date(),
        user: where.storeId_userId.userId === 'u-active' ? activeUser : pendingUser,
      })),
      delete: jest.fn(),
    },
  };
  const prisma: any = {
    user: { findUnique: jest.fn().mockResolvedValue(over.user ?? null) },
    storeUser: { findUnique: jest.fn().mockResolvedValue(over.membership ?? null) },
    $transaction: jest.fn((fn: any) => fn(tx)),
  };
  const owners: any = {
    createPendingUser: jest.fn().mockResolvedValue(pendingUser),
    issueInvitation: jest.fn().mockResolvedValue({ rawToken: 'raw-token', expiresAt: new Date('2026-10-29T00:00:00Z') }),
    deliverInvitation: jest.fn().mockResolvedValue('SENT'),
    invitationUrlFor: jest.fn().mockReturnValue('https://admin.example.com/accept-store-invitation?token=raw-token'),
    cancelInvitations: jest.fn(),
  };
  return { service: new StoreMemberService(prisma, owners), prisma, tx, owners };
}

describe('StoreMemberService staff invitations', () => {
  it('invites a new email: pending account, STAFF membership, emailed link also returned for sharing', async () => {
    const { service, tx, owners } = setup();
    const res = await service.inviteMember(store, { email: 'new@example.com', storeRole: 'STAFF' });
    expect(owners.createPendingUser).toHaveBeenCalledWith(tx, 'new@example.com', undefined, undefined);
    expect(tx.storeUser.create).toHaveBeenCalledWith({ data: { storeId: 'store-a', userId: 'u-new', storeRole: 'STAFF' } });
    expect(owners.deliverInvitation).toHaveBeenCalledWith(store, 'new@example.com', 'raw-token', StoreRole.STAFF);
    expect(res.data).toMatchObject({
      member: { userId: 'u-new', status: 'INVITED', user: { email: 'new@example.com' } },
      invitationUrl: 'https://admin.example.com/accept-store-invitation?token=raw-token',
      invitationDelivery: 'SENT',
    });
    expect(res.data.member.user).not.toHaveProperty('isVerified');
  });

  it('adds an existing active account directly, without a link', async () => {
    const { service, owners } = setup({ user: activeUser });
    const res = await service.inviteMember(store, { email: 'ali@example.com', storeRole: 'ADMIN' });
    expect(owners.issueInvitation).not.toHaveBeenCalled();
    expect(owners.deliverInvitation).not.toHaveBeenCalled();
    expect(res.data).toMatchObject({ member: { status: 'ACTIVE' }, invitationUrl: null, invitationDelivery: 'NOT_APPLICABLE' });
  });

  it('refuses existing members and platform admins', async () => {
    await expect(setup({ user: activeUser, membership: { storeRole: 'STAFF' } }).service.inviteMember(store, { email: 'ali@example.com', storeRole: 'STAFF' })).rejects.toThrow(ConflictException);
    await expect(setup({ user: { ...activeUser, role: { name: 'SuperAdmin' } } }).service.inviteMember(store, { email: 'ali@example.com', storeRole: 'STAFF' })).rejects.toThrow(ConflictException);
  });

  it('issues a new link only for pending non-owner members', async () => {
    const pending = { storeId: 'store-a', userId: 'u-new', storeRole: StoreRole.STAFF, createdAt: new Date(), user: pendingUser };
    const ok = setup({ membership: pending });
    expect((await ok.service.regenerateInvitation(store, 'u-new')).data.invitationUrl).toContain('token=raw-token');
    await expect(setup({ membership: { ...pending, user: activeUser } }).service.regenerateInvitation(store, 'u-new')).rejects.toThrow(ConflictException);
    await expect(setup({ membership: { ...pending, storeRole: StoreRole.OWNER } }).service.regenerateInvitation(store, 'u-new')).rejects.toThrow(ForbiddenException);
  });

  it('removing a member also cancels their unused link', async () => {
    const { service, tx, owners } = setup({ membership: { storeRole: StoreRole.STAFF } });
    await service.removeMember(store, 'u-new');
    expect(owners.cancelInvitations).toHaveBeenCalledWith(tx, 'store-a', 'u-new');
    expect(tx.storeUser.delete).toHaveBeenCalled();
  });
});

describe('StoreOwnerService owners list and removal', () => {
  const owner = (id: string, active: boolean) => ({
    storeId: 'store-a', userId: id, storeRole: StoreRole.OWNER, createdAt: new Date(),
    user: { id, email: `${id}@example.com`, firstName: id, lastName: null, isVerified: active, isProfileCompleted: active },
  });
  const make = (owners: any[], activeCount = 1, membership: any = null) => {
    const tx: any = { storeOwnerInvitation: { deleteMany: jest.fn() }, storeUser: { delete: jest.fn() } };
    const prisma: any = {
      storeUser: { findMany: jest.fn().mockResolvedValue(owners), findUnique: jest.fn().mockResolvedValue(membership), count: jest.fn().mockResolvedValue(activeCount) },
      storeOwnerInvitation: { findMany: jest.fn().mockResolvedValue([{ userId: 'b', expiresAt: new Date('2026-10-29T00:00:00Z') }]) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    return { service: new StoreOwnerService(prisma, {} as any, {} as any), tx };
  };

  it('lists owners as ACTIVE or INVITED, with the pending link expiry', async () => {
    const res = await make([owner('a', true), owner('b', false)]).service.listOwners(store);
    expect(res.data.map((o: any) => [o.email, o.status, o.invitationExpiresAt?.toISOString() ?? null])).toEqual([
      ['a@example.com', 'ACTIVE', null],
      ['b@example.com', 'INVITED', '2026-10-29T00:00:00.000Z'],
    ]);
  });

  it('removes a pending owner (cancelling the link) but never the last active owner', async () => {
    const pending = make([], 1, owner('b', false));
    await pending.service.removeOwner(store, 'b');
    expect(pending.tx.storeOwnerInvitation.deleteMany).toHaveBeenCalledWith({ where: { storeId: 'store-a', userId: 'b', usedAt: null } });
    await expect(make([], 1, owner('a', true)).service.removeOwner(store, 'a')).rejects.toThrow('at least one active owner');
    await expect(make([], 2, owner('a', true)).service.removeOwner(store, 'a')).resolves.toMatchObject({ message: 'Store owner removed successfully' });
  });
});
