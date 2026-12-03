import { ConflictException, ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';

/**
 * Signup. (Login, /auth/me, refresh and logout are covered end to end through
 * HTTP in auth.http.spec.ts.)
 */
function setup(
  opts: {
    existing?: { isProfileCompleted: boolean };
    verified?: boolean;
  } = {},
) {
  const created: any[] = [];
  const otps =
    opts.verified === false
      ? []
      : [{ id: 'otp-1', generatedFor: 'sara@example.test' }];
  const prisma: any = {
    user: {
      findUnique: jest.fn(async () =>
        opts.existing ? { id: 'u0', ...opts.existing } : null,
      ),
      create: jest.fn(async ({ data }: any) => {
        created.push(data);
        return { id: 'u1', ...data };
      }),
    },
    role: {
      findFirst: jest.fn(async () => ({ id: 'role-user', name: 'user' })),
    },
    oTP: {
      findFirst: jest.fn(async () => otps[0] ?? null),
      deleteMany: jest.fn(async () => ({ count: otps.splice(0).length })),
    },
  };
  const service = new AuthService(prisma, {} as any, {} as any);
  return { service, prisma, created, otps };
}

const payload = {
  email: 'sara@example.test',
  firstName: 'Sara',
  lastName: 'Khan',
  password: 'Str0ng-pass',
};

describe('AuthService - signup', () => {
  it('creates a verified user with the default role and a bcrypt hash, never the password', async () => {
    const { service, created } = setup();
    const res = await service.signup(payload);
    expect(res.message).toMatch(/Signup successful/);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      email: 'sara@example.test',
      roleId: 'role-user',
      isVerified: true,
      isProfileCompleted: true,
    });
    expect(JSON.stringify(created[0])).not.toContain('Str0ng-pass');
    expect(bcrypt.compareSync('Str0ng-pass', created[0].passwordHash)).toBe(
      true,
    );
  });

  it('consumes the email verification code so it cannot be used again', async () => {
    const { service, otps, prisma } = setup();
    await service.signup(payload);
    expect(prisma.oTP.deleteMany).toHaveBeenCalledWith({
      where: { generatedFor: 'sara@example.test' },
    });
    expect(otps).toHaveLength(0);
  });

  it('requires a verified email first', async () => {
    const { service, created } = setup({ verified: false });
    await expect(service.signup(payload)).rejects.toThrow(ForbiddenException);
    expect(created).toHaveLength(0);
  });

  it('refuses an email that is already registered or mid-signup', async () => {
    for (const isProfileCompleted of [true, false]) {
      const { service, created } = setup({ existing: { isProfileCompleted } });
      await expect(service.signup(payload)).rejects.toThrow(ConflictException);
      expect(created).toHaveLength(0);
    }
  });
});
