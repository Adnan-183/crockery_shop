import 'dotenv/config';
import {
  CanActivate,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { PrismaService } from '../../database/prisma.service';
import {
  JwtGuard,
  PlatformAdminGuard,
  StoreContextGuard,
  StoreMemberGuard,
  StoreRoleGuard,
} from '../../core/guards';
import { AuthService } from '../auth/auth.service';
import { MailService } from '../mail/mail.services';
import { StoreMemberController } from './store-member.controller';
import { StoreMemberService } from './store-member.service';
import { StoreOwnerController } from './store-owner.controller';
import { StoreOwnerService } from './store-owner.service';
import { StoreService } from './store.service';
import { describePostgresSuite } from '../../database/testing/postgres-tests';

const describePostgres = describePostgresSuite('RUN_OWNER_ONBOARDING_DB_TESTS');

// Remote Postgres (db.prisma.io) + several sequential round trips per test
// (transaction + invitation issuance + bcrypt + login + getMe) regularly
// exceed Jest's 5s default.
jest.setTimeout(30000);

describePostgres('Store owner onboarding - real PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let authService: AuthService;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slugA = `owner-onboard-a-${suffix}`;
  const slugB = `owner-onboard-b-${suffix}`;
  const users: Record<string, string> = {};
  const emails: Record<string, string> = {};
  let storeA: any;
  let storeB: any;
  let baseline: any;
  let sentInvitations: Array<{ to: string; storeName: string; invitationUrl: string }> = [];
  const failingEmails = new Set<string>();

  const counts = async () => ({
    users: await prisma.user.count(),
    stores: await prisma.store.count(),
    storeUsers: await prisma.storeUser.count(),
    invitations: await prisma.storeOwnerInvitation.count(),
  });
  const http = () => request(app.getHttpServer());
  const as = (user: string) => ({ 'x-test-user': users[user] });

  // The links asserted below are built from this; set here so the suite never
  // depends on (or sends mail to) whatever a developer's .env holds.
  const previousInviteBase = process.env.STORE_OWNER_INVITE_BASE_URL;

  beforeAll(async () => {
    process.env.STORE_OWNER_INVITE_BASE_URL = 'http://localhost:3000';
    prisma = new PrismaService();
    await prisma.$connect();

    const mailService = {
      sendStoreOwnerInvitationEmail: jest.fn(
        async (to: string, storeName: string, invitationUrl: string) => {
          if (failingEmails.has(to)) {
            throw new Error('Simulated SMTP failure (ECONNREFUSED)');
          }
          sentInvitations.push({ to, storeName, invitationUrl });
        },
      ),
    };

    const ownerService = new StoreOwnerService(prisma, mailService as any, new ConfigService());

    const fakeJwt: CanActivate = {
      canActivate: async (ctx) => {
        const req = ctx.switchToHttp().getRequest();
        const id = req.headers['x-test-user'];
        if (!id) throw new UnauthorizedException();
        const user = await prisma.user.findUniqueOrThrow({
          where: { id },
          include: { role: true },
        });
        req.user = { id: user.id, email: user.email, roleId: user.roleId, role: user.role.name };
        return true;
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [StoreOwnerController, StoreMemberController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: StoreOwnerService, useValue: ownerService },
        { provide: StoreMemberService, useValue: new StoreMemberService(prisma, ownerService) },
        PlatformAdminGuard,
        StoreContextGuard,
        StoreMemberGuard,
        StoreRoleGuard,
      ],
    })
      .overrideGuard(JwtGuard)
      .useValue(fakeJwt)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    authService = new AuthService(
      prisma,
      { get: (key: string) => process.env[key] } as unknown as ConfigService,
      new JwtService({ secret: process.env.JWT_SECRET_KEY }),
    );

    baseline = await counts();

    const userRole = await prisma.role.findUniqueOrThrow({ where: { name: 'user' } });
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { name: 'SuperAdmin' } });

    for (const name of ['initialOwnerA', 'initialOwnerB', 'merchantExisting', 'staffTarget', 'superAdmin']) {
      const email = `owner-onboard-${name.toLowerCase()}-${suffix}@example.test`;
      emails[name] = email;
      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: await bcrypt.hash('Password@123', 10),
          roleId: name === 'superAdmin' ? adminRole.id : userRole.id,
          isVerified: true,
          isProfileCompleted: true,
        },
      });
      users[name] = user.id;
    }

    const storeService = new StoreService(prisma);
    storeA = (
      await storeService.create({
        name: `Owner Onboard A ${suffix}`,
        slug: slugA,
        ownerId: users.initialOwnerA,
      })
    ).data;
    storeB = (
      await storeService.create({
        name: `Owner Onboard B ${suffix}`,
        slug: slugB,
        ownerId: users.initialOwnerB,
      })
    ).data;
  }, 60000);

  afterAll(async () => {
    if (previousInviteBase === undefined) delete process.env.STORE_OWNER_INVITE_BASE_URL;
    else process.env.STORE_OWNER_INVITE_BASE_URL = previousInviteBase;
    if (prisma && storeA && storeB) {
      const storeIds = [storeA.id, storeB.id];
      await prisma.storeOwnerInvitation.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.storeUser.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.storeSettings.deleteMany({ where: { storeId: { in: storeIds } } });
      await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
      await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
      const after = await counts();
      console.log('[owner-onboarding] baseline vs after cleanup', JSON.stringify({ baseline, after }));
      expect(after).toEqual(baseline);
    }
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  }, 60000);

  it('1-4: Platform SuperAdmin assigns an existing user OWNER on Store A; exactly one OWNER membership exists', async () => {
    const res = await http()
      .post(`/stores/${storeA.id}/owner`)
      .set(as('superAdmin'))
      .send({ email: emails.merchantExisting })
      .expect(201);

    expect(res.body.data.owner.status).toBe('ACTIVE');
    expect(res.body.data.invitationRequired).toBe(false);

    const memberships = await prisma.storeUser.findMany({
      where: { storeId: storeA.id, userId: users.merchantExisting },
    });
    expect(memberships).toHaveLength(1);
    expect(memberships[0].storeRole).toBe('OWNER');
  });

  it('5-6: calling it again is idempotent — still exactly one membership', async () => {
    await http()
      .post(`/stores/${storeA.id}/owner`)
      .set(as('superAdmin'))
      .send({ email: emails.merchantExisting })
      .expect(201);

    const memberships = await prisma.storeUser.findMany({
      where: { storeId: storeA.id, userId: users.merchantExisting },
    });
    expect(memberships).toHaveLength(1);
  });

  it('7-9: the merchant can log in and /auth/me exposes Store A with role OWNER', async () => {
    await expect(
      authService.login({ email: emails.merchantExisting, password: 'Password@123' } as any),
    ).resolves.toHaveProperty('accessToken');

    const me = await authService.getMe(users.merchantExisting);
    const found = me.data.stores.find((s: any) => s.id === storeA.id);
    expect(found).toBeDefined();
    expect(found!.role).toBe('OWNER');
    expect(found!.accessType).toBe('MEMBERSHIP');
  });

  it('10-11: the merchant OWNER can perform an OWNER-authorized Store operation (add a member)', async () => {
    await http()
      .post(`/stores/${storeA.id}/members`)
      .set(as('merchantExisting'))
      .send({ userId: users.staffTarget, storeRole: 'STAFF' })
      .expect(201);

    const membership = await prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: storeA.id, userId: users.staffTarget } },
    });
    expect(membership?.storeRole).toBe('STAFF');
  });

  it('12: the merchant cannot access an unrelated Store (Store B)', async () => {
    await http()
      .get(`/stores/${storeB.id}/members`)
      .set(as('merchantExisting'))
      .expect(403);
  });

  it('13/23: Platform SuperAdmin never received StoreAccess as a side effect of any of this, and Store B OWNER (initialOwnerB) is untouched', async () => {
    const superAdminMembership = await prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: storeA.id, userId: users.superAdmin } },
    });
    expect(superAdminMembership).toBeNull();

    const storeBOwner = await prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: storeB.id, userId: users.initialOwnerB } },
    });
    expect(storeBOwner?.storeRole).toBe('OWNER');
  });

  it('AC: assigning a Platform SuperAdmin email is rejected with 409', async () => {
    await http()
      .post(`/stores/${storeA.id}/owner`)
      .set(as('superAdmin'))
      .send({ email: emails.superAdmin })
      .expect(409);
  });

  it('B/C/D: a non-platform-admin (the merchant OWNER themself) gets 403 on the platform endpoint', async () => {
    await http()
      .post(`/stores/${storeA.id}/owner`)
      .set(as('merchantExisting'))
      .send({ email: emails.merchantExisting })
      .expect(403);
  });

  it('14-18: an unknown email gets a pending account + one-time invitation; accepting it activates the account and /auth/me then shows Store B', async () => {
    const newEmail = `owner-onboard-newmerchant-${suffix}@example.test`;
    emails.newMerchant = newEmail;

    const res = await http()
      .post(`/stores/${storeB.id}/owner`)
      .set(as('superAdmin'))
      .send({ email: newEmail, firstName: 'New', lastName: 'Owner' })
      .expect(201);

    expect(res.body.data.owner.status).toBe('INVITED');
    expect(res.body.data.invitationRequired).toBe(true);

    const pendingUser = await prisma.user.findUniqueOrThrow({ where: { email: newEmail } });
    expect(pendingUser.isProfileCompleted).toBe(false);
    users.newMerchant = pendingUser.id;

    const membership = await prisma.storeUser.findUnique({
      where: { storeId_userId: { storeId: storeB.id, userId: pendingUser.id } },
    });
    expect(membership?.storeRole).toBe('OWNER');

    const invitation = sentInvitations.find((i) => i.to === newEmail);
    expect(invitation).toBeDefined();
    expect(invitation!.invitationUrl).toMatch(
      /^http:\/\/localhost:3000\/accept-store-invitation\?token=.+$/,
    );
    const rawToken = new URL(invitation!.invitationUrl).searchParams.get('token')!;

    const storeOwnerService = new StoreOwnerService(
      prisma,
      { sendStoreOwnerInvitationEmail: jest.fn() } as any,
      new ConfigService(),
    );

    await storeOwnerService.acceptInvitation(rawToken, 'NewOwnerPass@123');

    const activated = await prisma.user.findUniqueOrThrow({ where: { id: pendingUser.id } });
    expect(activated.isVerified).toBe(true);
    expect(activated.isProfileCompleted).toBe(true);

    await expect(
      authService.login({ email: newEmail, password: 'NewOwnerPass@123' } as any),
    ).resolves.toHaveProperty('accessToken');

    const me = await authService.getMe(pendingUser.id);
    const found = me.data.stores.find((s: any) => s.id === storeB.id);
    expect(found?.role).toBe('OWNER');

    // one-time use: accepting again must fail safely
    await expect(
      storeOwnerService.acceptInvitation(rawToken, 'AnotherPass@123'),
    ).rejects.toThrow();
  });

  it('AE-AH: two concurrent assignments for the same brand-new email produce exactly one User and one OWNER membership', async () => {
    const raceEmail = `owner-onboard-race-${suffix}@example.test`;

    const [r1, r2] = await Promise.all([
      http().post(`/stores/${storeA.id}/owner`).set(as('superAdmin')).send({ email: raceEmail }),
      http().post(`/stores/${storeA.id}/owner`).set(as('superAdmin')).send({ email: raceEmail }),
    ]);

    expect([r1.status, r2.status].every((s) => s === 201)).toBe(true);

    const matchingUsers = await prisma.user.findMany({ where: { email: raceEmail } });
    expect(matchingUsers).toHaveLength(1);
    users.raceMerchant = matchingUsers[0].id;

    const memberships = await prisma.storeUser.findMany({
      where: { storeId: storeA.id, userId: matchingUsers[0].id },
    });
    expect(memberships).toHaveLength(1);
    expect(memberships[0].storeRole).toBe('OWNER');
  });

  it('C/D/E/F/G: a real SMTP failure commits DB state without a 500, and retrying does not duplicate anything', async () => {
    const failEmail = `owner-onboard-smtpfail-${suffix}@example.test`;
    failingEmails.add(failEmail);

    const first = await http()
      .post(`/stores/${storeA.id}/owner`)
      .set(as('superAdmin'))
      .send({ email: failEmail })
      .expect(201);

    expect(first.body.data.invitationDelivery).toBe('FAILED');
    expect(first.body.data.owner.status).toBe('INVITED');
    expect(first.body.message).not.toMatch(/sent/i);

    const pendingUser = await prisma.user.findUniqueOrThrow({ where: { email: failEmail } });
    users.smtpFailMerchant = pendingUser.id;

    const membershipsAfterFirst = await prisma.storeUser.findMany({
      where: { storeId: storeA.id, userId: pendingUser.id },
    });
    expect(membershipsAfterFirst).toHaveLength(1);
    const invitationsAfterFirst = await prisma.storeOwnerInvitation.findMany({
      where: { storeId: storeA.id, userId: pendingUser.id },
    });
    expect(invitationsAfterFirst).toHaveLength(1);

    // Now let delivery succeed and retry the same email.
    failingEmails.delete(failEmail);
    const second = await http()
      .post(`/stores/${storeA.id}/owner`)
      .set(as('superAdmin'))
      .send({ email: failEmail })
      .expect(201);

    expect(second.body.data.invitationDelivery).toBe('SENT');

    const usersAfterRetry = await prisma.user.findMany({ where: { email: failEmail } });
    expect(usersAfterRetry).toHaveLength(1); // E: no duplicate User

    const membershipsAfterRetry = await prisma.storeUser.findMany({
      where: { storeId: storeA.id, userId: pendingUser.id },
    });
    expect(membershipsAfterRetry).toHaveLength(1); // F: no duplicate StoreUser
    expect(membershipsAfterRetry[0].storeRole).toBe('OWNER');

    const invitationsAfterRetry = await prisma.storeOwnerInvitation.findMany({
      where: { storeId: storeA.id, userId: pendingUser.id },
    });
    expect(invitationsAfterRetry).toHaveLength(1); // G: rotated in place, not duplicated
    expect(invitationsAfterRetry[0].id).toBe(invitationsAfterFirst[0].id);
    expect(invitationsAfterRetry[0].tokenHash).not.toBe(invitationsAfterFirst[0].tokenHash);
  });
});
