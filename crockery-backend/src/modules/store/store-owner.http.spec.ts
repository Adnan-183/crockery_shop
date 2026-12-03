import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtGuard, PlatformAdminGuard, StoreContextGuard } from '../../core/guards';
import { PrismaService } from '../../database/prisma.service';
import { MailService } from '../mail/mail.services';
import { StoreOwnerController } from './store-owner.controller';
import { StoreOwnerService } from './store-owner.service';

const STORE = { id: 'store-a', name: 'Store A', slug: 'store-a', isActive: true };

async function buildApp(options: { mailService?: any; newUser?: boolean } = {}) {
  const prisma: any = {
    user: {
      findUnique: jest.fn(async () =>
        options.newUser
          ? null
          : {
              id: 'user2',
              email: 'owner@example.com',
              firstName: 'Ali',
              lastName: 'Khan',
              isVerified: true,
              isProfileCompleted: true,
              role: { name: 'user' },
            },
      ),
      create: jest.fn(async ({ data }: any) => ({
        id: 'new-user-1',
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        isVerified: false,
        isProfileCompleted: false,
        role: { name: 'user' },
      })),
      update: jest.fn(),
    },
    role: { findUniqueOrThrow: jest.fn(async () => ({ id: 'role-user', name: 'user' })) },
    storeUser: { upsert: jest.fn(async () => ({})) },
    storeOwnerInvitation: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(),
      update: jest.fn(),
    },
  };
  prisma.$transaction = jest.fn((cb: any) => cb(prisma));

  const allow = {
    canActivate: (ctx: any) => {
      const req = ctx.switchToHttp().getRequest();
      req.store = STORE;
      req.user = req.user ?? { id: 'admin1', role: 'SuperAdmin' };
      return true;
    },
  };

  const moduleRef = await Test.createTestingModule({
    controllers: [StoreOwnerController],
    providers: [
      StoreOwnerService,
      { provide: PrismaService, useValue: prisma },
      {
        provide: MailService,
        useValue: options.mailService ?? { sendStoreOwnerInvitationEmail: jest.fn() },
      },
      {
        provide: ConfigService,
        useValue: {
          get: jest.fn((key: string) =>
            key === 'STORE_OWNER_INVITE_BASE_URL' ? 'http://localhost:3000' : undefined,
          ),
        },
      },
    ],
  })
    .overrideGuard(JwtGuard)
    .useValue(allow)
    .overrideGuard(PlatformAdminGuard)
    .useValue(allow)
    .overrideGuard(StoreContextGuard)
    .useValue(allow)
    .compile();

  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.init();
  return { app, prisma };
}

describe('Store Owner onboarding API boundary (real ValidationPipe + controller + service)', () => {
  let app: INestApplication;
  const base = '/stores/store-a/owner';

  beforeEach(async () => {
    ({ app } = await buildApp());
  });
  afterEach(async () => app.close());

  it('accepts a plain {email} body', async () => {
    const res = await request(app.getHttpServer())
      .post(base)
      .send({ email: 'Owner@Example.com' })
      .expect(201);
    expect(res.body.data.owner.role).toBe('OWNER');
  });

  it('X: rejects a body trying to set role', async () => {
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com', role: 'SUPER_ADMIN' })
      .expect(400);
  });

  it('Y: rejects a body trying to set storeId (route storeId is the only source of truth)', async () => {
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com', storeId: 'another-store' })
      .expect(400);
  });

  it('Z: rejects a body trying to set userId', async () => {
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com', userId: 'user-999' })
      .expect(400);
  });

  it('AA: rejects a body trying to set password', async () => {
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com', password: 'Whatever@123' })
      .expect(400);
  });

  it('rejects a body trying to set isPlatformAdmin/permissions/membership id', async () => {
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com', isPlatformAdmin: true })
      .expect(400);
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com', permissions: ['*'] })
      .expect(400);
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com', membershipId: 'm1' })
      .expect(400);
  });

  it('400s on a missing/invalid email', async () => {
    await request(app.getHttpServer()).post(base).send({}).expect(400);
    await request(app.getHttpServer())
      .post(base)
      .send({ email: 'not-an-email' })
      .expect(400);
  });

  it('AD: the response never contains a password hash, token, or session id', async () => {
    const res = await request(app.getHttpServer())
      .post(base)
      .send({ email: 'owner@example.com' })
      .expect(201);
    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/passwordHash|refreshToken|sessionId|tokenHash/i);
  });
});

describe('Store Owner onboarding - SMTP failure no longer returns 500 (regression for the reported bug)', () => {
  let app: INestApplication;
  const base = '/stores/store-a/owner';

  afterEach(async () => {
    if (app) await app.close();
  });

  it('a mail-provider failure on a new invitation still responds 201 with truthful FAILED delivery status, not a 500', async () => {
    const failingMail = {
      sendStoreOwnerInvitationEmail: jest.fn(async () => {
        throw new Error('SMTP not configured');
      }),
    };
    ({ app } = await buildApp({ mailService: failingMail, newUser: true }));

    const res = await request(app.getHttpServer())
      .post(base)
      .send({ email: 'new-owner@example.com' })
      .expect(201);

    expect(res.body.data.invitationDelivery).toBe('FAILED');
    expect(res.body.data.owner.status).toBe('INVITED');
    expect(res.body.message).not.toMatch(/sent/i);
  });

  it('a working mail provider on a new invitation reports SENT', async () => {
    ({ app } = await buildApp({ newUser: true }));

    const res = await request(app.getHttpServer())
      .post(base)
      .send({ email: 'new-owner-2@example.com' })
      .expect(201);

    expect(res.body.data.invitationDelivery).toBe('SENT');
    expect(res.body.message).toBe('Store owner invitation sent');
  });
});
