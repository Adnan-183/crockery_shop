import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma, StoreRole } from '@prisma/client';
import { buildStoreOwnerInvitationUrl, StoreOwnerService } from './store-owner.service';

const store: any = { id: 'store-a', name: 'Store A', slug: 'store-a', ownerId: 'owner1' };
const BASE_URL = 'http://localhost:3000';

function makePrisma(overrides: any = {}) {
  const db: any = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(async ({ data }: any) => ({ id: 'u-updated', ...data })),
    },
    role: {
      findUniqueOrThrow: jest.fn(async ({ where }: any) => ({
        id: `role-${where.name}`,
        name: where.name,
      })),
    },
    storeUser: {
      upsert: jest.fn(async () => ({})),
    },
    storeOwnerInvitation: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async () => ({})),
      update: jest.fn(async () => ({})),
      findUnique: jest.fn(),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    ...overrides,
  };
  db.$transaction = jest.fn((cb: any) => cb(db));
  return db;
}

function makeMailService() {
  return {
    sendStoreOwnerInvitationEmail: jest.fn(
      async (_to: string, _storeName: string, _invitationUrl: string, _expiresInDays?: number) =>
        undefined,
    ),
  };
}

function makeConfig(values: Record<string, string | undefined> = {}) {
  return { get: jest.fn((key: string) => values[key]) };
}

describe('StoreOwnerService.assignOwner', () => {
  it('G/ACTIVE: assigns OWNER to an existing, fully active user and never invites them', async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn(async () => ({
          id: 'user2',
          email: 'owner@example.com',
          firstName: 'Ali',
          lastName: 'Khan',
          isVerified: true,
          isProfileCompleted: true,
          role: { name: 'user' },
        })),
      },
    });
    const mail = makeMailService();
    const service = new StoreOwnerService(prisma, mail as any, makeConfig() as any);

    const result = await service.assignOwner(store, { email: 'owner@example.com' } as any);

    expect(prisma.storeUser.upsert).toHaveBeenCalledWith({
      where: { storeId_userId: { storeId: 'store-a', userId: 'user2' } },
      update: { storeRole: StoreRole.OWNER },
      create: { storeId: 'store-a', userId: 'user2', storeRole: StoreRole.OWNER },
    });
    expect(mail.sendStoreOwnerInvitationEmail).not.toHaveBeenCalled();
    expect(result.data.owner.status).toBe('ACTIVE');
    expect(result.data.invitationRequired).toBe(false);
    expect(result.message).toBe('Store owner assigned successfully');
  });

  it('I: is idempotent when the user is already OWNER (upsert still runs, no duplicate row, same active response)', async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn(async () => ({
          id: 'user2',
          email: 'owner@example.com',
          firstName: 'Ali',
          lastName: 'Khan',
          isVerified: true,
          isProfileCompleted: true,
          role: { name: 'user' },
        })),
      },
    });
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    const result = await service.assignOwner(store, { email: 'owner@example.com' } as any);

    expect(prisma.storeUser.upsert).toHaveBeenCalledTimes(1);
    expect(result.data.owner.status).toBe('ACTIVE');
  });

  it('J/K: promotes an existing ADMIN/STAFF membership to OWNER via the same upsert (no second row)', async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn(async () => ({
          id: 'user2',
          email: 'staff@example.com',
          firstName: 'Sara',
          lastName: null,
          isVerified: true,
          isProfileCompleted: true,
          role: { name: 'user' },
        })),
      },
    });
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    await service.assignOwner(store, { email: 'staff@example.com' } as any);

    expect(prisma.storeUser.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { storeRole: StoreRole.OWNER } }),
    );
  });

  it('AC: rejects with 409 when the email belongs to a platform SuperAdmin account', async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn(async () => ({
          id: 'admin1',
          email: 'root@platform.com',
          role: { name: 'SuperAdmin' },
        })),
      },
    });
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    await expect(
      service.assignOwner(store, { email: 'root@platform.com' } as any),
    ).rejects.toThrow(ConflictException);
    expect(prisma.storeUser.upsert).not.toHaveBeenCalled();
  });

  it('O/P/Q/R: unknown email creates a pending user with a random (unusable) password and a Store+OWNER-bound invitation, then emails it', async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(),
      },
    });
    prisma.user.create = jest.fn(async ({ data }: any) => ({
      id: 'new-user-1',
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      isVerified: data.isVerified,
      isProfileCompleted: data.isProfileCompleted,
      role: { name: 'user' },
      passwordHash: data.passwordHash,
    }));
    const mail = makeMailService();
    const service = new StoreOwnerService(
      prisma,
      mail as any,
      makeConfig({ STORE_OWNER_INVITE_BASE_URL: BASE_URL }) as any,
    );

    const result = await service.assignOwner(store, {
      email: 'new-owner@example.com',
      firstName: 'Bilal',
      lastName: 'Ahmed',
    } as any);

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'new-owner@example.com',
          isVerified: false,
          isProfileCompleted: false,
        }),
      }),
    );
    // never a guessable/fixed password
    const createdHash = (prisma.user.create as jest.Mock).mock.calls[0][0].data.passwordHash;
    expect(createdHash).not.toBe('');
    expect(createdHash).not.toMatch(/password/i);

    expect(prisma.storeUser.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { storeId: 'store-a', userId: 'new-user-1', storeRole: StoreRole.OWNER },
      }),
    );
    expect(prisma.storeOwnerInvitation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ storeId: 'store-a', userId: 'new-user-1' }),
      }),
    );

    expect(mail.sendStoreOwnerInvitationEmail).toHaveBeenCalledTimes(1);
    const [to, storeName, invitationUrl, expiresInDays] =
      mail.sendStoreOwnerInvitationEmail.mock.calls[0];
    expect(to).toBe('new-owner@example.com');
    expect(storeName).toBe('Store A');
    expect(invitationUrl).toMatch(
      /^http:\/\/localhost:3000\/accept-store-invitation\?token=.+$/,
    );
    expect(expiresInDays).toBe(7);

    const token = new URL(invitationUrl).searchParams.get('token')!;
    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThan(20);

    expect(result.message).toBe('Store owner invitation sent');
    expect(result.data.owner.status).toBe('INVITED');
    expect(result.data.invitationRequired).toBe(true);
    // AD: never leaks the password hash, raw token, or a hash of it
    // (the invitation URL itself, which carries the token, is email-only —
    // it must not appear in the API response either)
    expect(JSON.stringify(result)).not.toMatch(/passwordHash/i);
    expect(JSON.stringify(result)).not.toContain(token);
    expect(JSON.stringify(result)).not.toContain(invitationUrl);
  });

  it('point 13: reuses/rotates a still-valid pending invitation instead of creating a second row', async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn(async () => ({
          id: 'user2',
          email: 'pending@example.com',
          firstName: 'P',
          lastName: null,
          isVerified: false,
          isProfileCompleted: false,
          role: { name: 'user' },
        })),
      },
    });
    prisma.storeOwnerInvitation.findFirst = jest.fn(async () => ({ id: 'inv-1' }));
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    await service.assignOwner(store, { email: 'pending@example.com' } as any);

    expect(prisma.storeOwnerInvitation.create).not.toHaveBeenCalled();
    expect(prisma.storeOwnerInvitation.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'inv-1' } }),
    );
  });

  it('AE/concurrency: retries once against the winning row when two unknown-email assignments race on the email unique constraint', async () => {
    const prisma = makePrisma({
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(null) // first lookup: truly unknown
          .mockResolvedValueOnce({
            id: 'winner-user',
            email: 'race@example.com',
            firstName: '',
            lastName: null,
            isVerified: false,
            isProfileCompleted: false,
            role: { name: 'user' },
          }),
      },
    });
    prisma.user.create = jest.fn(async () => {
      throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['email'] },
      });
    });
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    const result = await service.assignOwner(store, { email: 'race@example.com' } as any);

    expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.storeUser.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { storeId_userId: { storeId: 'store-a', userId: 'winner-user' } },
      }),
    );
    expect(result.data.owner.userId).toBe('winner-user');
  });
});

describe('StoreOwnerService.assignOwner - email delivery failure semantics', () => {
  function makeNewUserPrisma() {
    const prisma = makePrisma({
      user: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(),
      },
    });
    prisma.user.create = jest.fn(async ({ data }: any) => ({
      id: 'new-user-1',
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      isVerified: data.isVerified,
      isProfileCompleted: data.isProfileCompleted,
      role: { name: 'user' },
    }));
    return prisma;
  }

  it('B: a working mail provider reports invitationDelivery SENT and a truthful "sent" message', async () => {
    const prisma = makeNewUserPrisma();
    const mail = makeMailService();
    const service = new StoreOwnerService(
      prisma,
      mail as any,
      makeConfig({ STORE_OWNER_INVITE_BASE_URL: BASE_URL }) as any,
    );

    const result = await service.assignOwner(store, { email: 'ok@example.com' } as any);

    expect(result.data.invitationDelivery).toBe('SENT');
    expect(result.message).toBe('Store owner invitation sent');
  });

  it('reports invitationDelivery FAILED (and never calls the mailer) when STORE_OWNER_INVITE_BASE_URL is not configured', async () => {
    const prisma = makeNewUserPrisma();
    const mail = makeMailService();
    const errorSpyConfig = makeConfig();
    const service = new StoreOwnerService(prisma, mail as any, errorSpyConfig as any);
    const errorSpy = jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);

    const result = await service.assignOwner(store, { email: 'no-base-url@example.com' } as any);

    expect(mail.sendStoreOwnerInvitationEmail).not.toHaveBeenCalled();
    expect(result.data.invitationDelivery).toBe('FAILED');
    expect(result.message).toMatch(/could not be delivered/i);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('STORE_OWNER_INVITE_BASE_URL'));
  });

  it('C/H/I: DB owner+invitation already committed when SMTP fails — no 500, truthful FAILED status, and the failure is logged (not swallowed)', async () => {
    const prisma = makeNewUserPrisma();
    const mail = {
      sendStoreOwnerInvitationEmail: jest.fn(async () => {
        throw new Error('ECONNREFUSED: smtp.gmail.com:587');
      }),
    };
    const service = new StoreOwnerService(
      prisma,
      mail as any,
      makeConfig({ NODE_ENV: 'production', STORE_OWNER_INVITE_BASE_URL: BASE_URL }) as any,
    );
    const errorSpy = jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);

    const result = await service.assignOwner(store, { email: 'smtp-down@example.com' } as any);

    // DB state is real: user created, OWNER row upserted, invitation persisted.
    expect(prisma.user.create).toHaveBeenCalledTimes(1);
    expect(prisma.storeUser.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.storeOwnerInvitation.create).toHaveBeenCalledTimes(1);

    // Never a 500: assignOwner resolves, doesn't throw.
    expect(result.data.owner.status).toBe('INVITED');
    expect(result.data.invitationRequired).toBe(true);
    expect(result.data.invitationDelivery).toBe('FAILED');
    // I: truthful message — never claims "sent" when it wasn't.
    expect(result.message).not.toMatch(/sent/i);
    expect(result.message).toMatch(/could not be delivered/i);

    // H: production failures are logged, not silently swallowed.
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('ECONNREFUSED: smtp.gmail.com:587'),
    );
  });

  it('A: in development, a dev-only console warning carries the raw token; in production it does not', async () => {
    const prisma = makeNewUserPrisma();
    const mail = {
      sendStoreOwnerInvitationEmail: jest.fn(async () => {
        throw new Error('SMTP not configured');
      }),
    };

    const devService = new StoreOwnerService(
      prisma,
      mail as any,
      makeConfig({ NODE_ENV: 'development', STORE_OWNER_INVITE_BASE_URL: BASE_URL }) as any,
    );
    const devWarnSpy = jest.spyOn((devService as any).logger, 'warn').mockImplementation(() => undefined);
    const devResult = await devService.assignOwner(store, { email: 'dev-user@example.com' } as any);
    expect(devWarnSpy).toHaveBeenCalledWith(expect.stringContaining('dev-only'));
    expect(devWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('http://localhost:3000/accept-store-invitation?token='),
    );
    // never in the API response
    expect(JSON.stringify(devResult)).not.toMatch(/dev-only/i);

    const prodPrisma = makeNewUserPrisma();
    const prodService = new StoreOwnerService(
      prodPrisma,
      mail as any,
      makeConfig({ NODE_ENV: 'production', STORE_OWNER_INVITE_BASE_URL: BASE_URL }) as any,
    );
    const prodWarnSpy = jest.spyOn((prodService as any).logger, 'warn').mockImplementation(() => undefined);
    await prodService.assignOwner(store, { email: 'prod-user@example.com' } as any);
    expect(prodWarnSpy).not.toHaveBeenCalled();
  });

  it('AD: the response never contains the raw or hashed token, even on delivery failure', async () => {
    const prisma = makeNewUserPrisma();
    const mail = {
      sendStoreOwnerInvitationEmail: jest.fn(async (_to: string, _storeName: string, _invitationUrl: string) => {
        throw new Error('SMTP not configured');
      }),
    };
    const service = new StoreOwnerService(
      prisma,
      mail as any,
      makeConfig({ STORE_OWNER_INVITE_BASE_URL: BASE_URL }) as any,
    );
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);
    jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);

    const result = await service.assignOwner(store, { email: 'no-leak@example.com' } as any);

    const invitationUrl = mail.sendStoreOwnerInvitationEmail.mock.calls[0]?.[2] as string;
    const token = new URL(invitationUrl).searchParams.get('token');
    expect(typeof token).toBe('string');
    expect(JSON.stringify(result)).not.toContain(token);
    expect(JSON.stringify(result)).not.toContain(invitationUrl);
  });

  it('D/E/F/G: retrying after a delivery failure does not duplicate the User or StoreUser, and rotates (not duplicates) the invitation', async () => {
    const persistentUser = {
      id: 'retry-user-1',
      email: 'retry@example.com',
      firstName: '',
      lastName: null,
      isVerified: false,
      isProfileCompleted: false,
      role: { name: 'user' },
    };
    const prisma = makePrisma({
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(null) // first attempt: unknown email
          .mockResolvedValueOnce(persistentUser), // retry: now exists from the first attempt's committed transaction
      },
    });
    prisma.user.create = jest.fn(async () => persistentUser);
    // Simulates the first attempt's invitation row already existing in DB by
    // the time of the retry (the earlier transaction committed it).
    let invitationRow: any = null;
    prisma.storeOwnerInvitation.findFirst = jest.fn(async () => invitationRow);
    prisma.storeOwnerInvitation.create = jest.fn(async (args: any) => {
      invitationRow = { id: 'inv-1', ...args.data };
      return invitationRow;
    });
    prisma.storeOwnerInvitation.update = jest.fn(async (args: any) => {
      invitationRow = { ...invitationRow, ...args.data };
      return invitationRow;
    });

    const failingMail = {
      sendStoreOwnerInvitationEmail: jest.fn(async () => {
        throw new Error('SMTP not configured');
      }),
    };
    const service = new StoreOwnerService(
      prisma,
      failingMail as any,
      makeConfig({ STORE_OWNER_INVITE_BASE_URL: BASE_URL }) as any,
    );
    jest.spyOn((service as any).logger, 'error').mockImplementation(() => undefined);
    jest.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);

    const first = await service.assignOwner(store, { email: 'retry@example.com' } as any);
    expect(first.data.invitationDelivery).toBe('FAILED');

    const second = await service.assignOwner(store, { email: 'retry@example.com' } as any);
    expect(second.data.owner.userId).toBe('retry-user-1');

    // E: exactly one user.create call across both attempts.
    expect(prisma.user.create).toHaveBeenCalledTimes(1);
    // F: exactly one StoreUser row (both upserts target the same composite key).
    expect(prisma.storeUser.upsert).toHaveBeenCalledTimes(2);
    expect(
      (prisma.storeUser.upsert as jest.Mock).mock.calls.every(
        ([arg]: any) => arg.where.storeId_userId.userId === 'retry-user-1',
      ),
    ).toBe(true);
    // G: the second attempt rotates the existing invitation row, never a second create.
    expect(prisma.storeOwnerInvitation.create).toHaveBeenCalledTimes(1);
    expect(prisma.storeOwnerInvitation.update).toHaveBeenCalledTimes(1);
  });
});

describe('StoreOwnerService.acceptInvitation', () => {
  it('U: activates the account and consumes the token exactly once', async () => {
    const prisma = makePrisma();
    prisma.storeOwnerInvitation.findUnique = jest.fn(async () => ({
      id: 'inv-1',
      userId: 'user2',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    }));
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    const result = await service.acceptInvitation('raw-token', 'Password@123');

    expect(prisma.storeOwnerInvitation.updateMany).toHaveBeenCalledWith({
      where: { id: 'inv-1', usedAt: null },
      data: { usedAt: expect.any(Date) },
    });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user2' },
      data: expect.objectContaining({ isVerified: true, isProfileCompleted: true }),
    });
    expect(JSON.stringify(result)).not.toMatch(/passwordHash|token/i);
  });

  it('rejects an unknown token', async () => {
    const prisma = makePrisma();
    prisma.storeOwnerInvitation.findUnique = jest.fn(async () => null);
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    await expect(service.acceptInvitation('bad-token', 'Password@123')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('T: rejects an already-used token', async () => {
    const prisma = makePrisma();
    prisma.storeOwnerInvitation.findUnique = jest.fn(async () => ({
      id: 'inv-1',
      userId: 'user2',
      usedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    }));
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    await expect(service.acceptInvitation('raw-token', 'Password@123')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('S: rejects an expired token', async () => {
    const prisma = makePrisma();
    prisma.storeOwnerInvitation.findUnique = jest.fn(async () => ({
      id: 'inv-1',
      userId: 'user2',
      usedAt: null,
      expiresAt: new Date(Date.now() - 1000),
    }));
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    await expect(service.acceptInvitation('raw-token', 'Password@123')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('T: a concurrent double-accept loses the race safely (atomic updateMany count check)', async () => {
    const prisma = makePrisma();
    prisma.storeOwnerInvitation.findUnique = jest.fn(async () => ({
      id: 'inv-1',
      userId: 'user2',
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    }));
    prisma.storeOwnerInvitation.updateMany = jest.fn(async () => ({ count: 0 }));
    const service = new StoreOwnerService(prisma, makeMailService() as any, makeConfig() as any);

    await expect(service.acceptInvitation('raw-token', 'Password@123')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});

describe('buildStoreOwnerInvitationUrl', () => {
  it('builds http://localhost:3000/accept-store-invitation?token=... from a local base', () => {
    expect(buildStoreOwnerInvitationUrl('http://localhost:3000', 'abc123')).toBe(
      'http://localhost:3000/accept-store-invitation?token=abc123',
    );
  });

  it('strips a trailing slash on the base to avoid a double slash', () => {
    expect(buildStoreOwnerInvitationUrl('http://localhost:3000/', 'abc123')).toBe(
      'http://localhost:3000/accept-store-invitation?token=abc123',
    );
  });

  it('URL-encodes characters in the token that are not otherwise URL-safe', () => {
    const url = buildStoreOwnerInvitationUrl('http://localhost:3000', 'a+b/c=d&e');
    expect(url).toBe(
      'http://localhost:3000/accept-store-invitation?token=a%2Bb%2Fc%3Dd%26e',
    );
    expect(new URL(url).searchParams.get('token')).toBe('a+b/c=d&e');
  });

  it('works with a production-style base URL', () => {
    expect(buildStoreOwnerInvitationUrl('https://admin.example.com', 'xyz')).toBe(
      'https://admin.example.com/accept-store-invitation?token=xyz',
    );
  });
});

describe('store-owner-invitation email template', () => {
  const Handlebars: typeof import('handlebars') = require('handlebars');
  const fs: typeof import('fs') = require('fs');
  const path: typeof import('path') = require('path');

  const templateSource = fs.readFileSync(
    path.join(__dirname, '../../../templates/store-owner-invitation.hbs'),
    'utf8',
  );
  const render = (context: Record<string, unknown>) =>
    Handlebars.compile(templateSource)(context);
  // Handlebars HTML-escapes {{expr}} output (including `=` -> `&#x3D;`),
  // which is correct for the rendered email but means raw string
  // containment checks need the entities decoded back first.
  const decodeEntities = (html: string) =>
    html
      .replace(/&amp;/g, '&')
      .replace(/&#x3D;/g, '=')
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');

  const invitationUrl = 'http://localhost:3000/accept-store-invitation?token=super-secret-raw-token';

  it('renders the CTA button linking to the invitation URL', () => {
    const html = decodeEntities(render({ storeName: 'Basant 2027', invitationUrl, expiresInDays: 7 }));

    expect(html).toContain('Set Password & Access Store');
    expect(html).toContain(`href="${invitationUrl}"`);
  });

  it('renders the fallback link and the invitation URL as plain text too', () => {
    const html = decodeEntities(render({ storeName: 'Basant 2027', invitationUrl, expiresInDays: 7 }));

    expect(html).toContain(invitationUrl);
  });

  it('renders the store name and expiry copy', () => {
    const html = render({ storeName: 'Basant 2027', invitationUrl, expiresInDays: 7 });

    expect(html).toContain('Basant 2027');
    expect(html).toContain('expires in 7 days');
  });

  it('never renders the raw token as a standalone block outside the URL', () => {
    const html = decodeEntities(render({ storeName: 'Basant 2027', invitationUrl, expiresInDays: 7 }));

    // The token appears embedded inside the invitation URL (CTA href, and
    // the plain-text fallback copy of that same URL) — never printed on its
    // own, outside a `token=` URL, anywhere in the email.
    const occurrences = html.split('super-secret-raw-token').length - 1;
    expect(occurrences).toBe(2);
    expect(html).not.toContain('>super-secret-raw-token<');
    expect(html.match(/(?<!token=)super-secret-raw-token/g)).toBeNull();
  });

  it('omits the CTA entirely when no invitationUrl is provided (never falls back to showing a bare token)', () => {
    const html = render({ storeName: 'Basant 2027', invitationUrl: null, expiresInDays: 7 });

    expect(html).not.toContain('<a class="button"');
    expect(html).not.toContain('Set Password');
  });
});
