import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import {
  OtpRequestType,
  OtpService,
  PASSWORD_RESET_WINDOW_MS,
} from './otp.service';

interface Otp {
  id: string;
  generatedFor: string;
  code: string;
  expiresAt: Date;
  isUsed: boolean;
  isVerified: boolean;
  attempts: number;
  createdAt: Date;
  updatedAt: Date;
}

/** In-memory otp / user / session tables with the calls OtpService makes. */
function makeDb() {
  const otps: Otp[] = [];
  const users = [
    {
      id: 'u1',
      email: 'amna@example.test',
      passwordHash: bcrypt.hashSync('Old-pass-1', 4),
      isVerified: true,
      isProfileCompleted: true,
    },
  ];
  const sessions = [
    { id: 's1', userId: 'u1', invalidatedAt: null as Date | null },
    { id: 's2', userId: 'u1', invalidatedAt: null as Date | null },
    { id: 's3', userId: 'other', invalidatedAt: null as Date | null },
  ];
  let seq = 0;
  const matches = (row: any, where: any = {}) =>
    Object.entries(where).every(([k, v]) => row[k] === v);

  const db: any = {
    oTP: {
      findUnique: jest.fn(
        async ({ where }: any) => otps.find((o) => o.id === where.id) ?? null,
      ),
      findFirst: jest.fn(
        async ({ where }: any) =>
          [...otps].reverse().find((o) => matches(o, where)) ?? null,
      ),
      create: jest.fn(async ({ data }: any) => {
        const now = new Date();
        const row: Otp = {
          id: `otp-${++seq}`,
          isUsed: false,
          isVerified: false,
          attempts: 0,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        otps.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = otps.find((o) => o.id === where.id)!;
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        const before = otps.length;
        for (let i = otps.length - 1; i >= 0; i--) {
          if (matches(otps[i], where)) otps.splice(i, 1);
        }
        return { count: before - otps.length };
      }),
    },
    user: {
      findUnique: jest.fn(
        async ({ where }: any) =>
          users.find((u) => u.email === where.email) ?? null,
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const row = users.find((u) => u.id === where.id)!;
        Object.assign(row, data);
        return row;
      }),
    },
    session: {
      updateMany: jest.fn(async ({ where, data }: any) => {
        const hit = sessions.filter((s) => matches(s, where));
        hit.forEach((s) => Object.assign(s, data));
        return { count: hit.length };
      }),
    },
  };
  db.$transaction = jest.fn(async (cb: any) => cb(db));
  return { db, otps, users, sessions };
}

function setup() {
  const fake = makeDb();
  const mail = { sendEmail: jest.fn(async () => undefined) };
  const service = new OtpService(fake.db, {} as any, mail as any);
  return { ...fake, mail, service };
}

/** Requests and verifies a forgot-password code; returns its id. */
async function verifiedResetCode(ctx: ReturnType<typeof setup>) {
  const { otpId } = await ctx.service.sendOtp(
    'amna@example.test',
    OtpRequestType.FORGOT_PASSWORD,
  );
  const code = ctx.otps.find((o) => o.id === otpId)!.code;
  await ctx.service.verifyOtp(otpId, code, OtpRequestType.FORGOT_PASSWORD);
  return otpId;
}

describe('OtpService - codes', () => {
  it('generates six-digit codes from a secure source', () => {
    const { service } = setup();
    const random = jest.spyOn(Math, 'random');
    for (let i = 0; i < 200; i++)
      expect(service.generateOtp()).toMatch(/^\d{6}$/);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  it('emails the code and never returns it in the response', async () => {
    const ctx = setup();
    const res = await ctx.service.sendOtp(
      'new@example.test',
      OtpRequestType.VERIFICATION,
    );
    const code = ctx.otps[0].code;
    expect(ctx.mail.sendEmail).toHaveBeenCalledWith(
      'new@example.test',
      expect.any(String),
      code,
    );
    expect(JSON.stringify(res)).not.toContain(code);
  });

  it('refuses a second code within a minute', async () => {
    const ctx = setup();
    await ctx.service.sendOtp('new@example.test', OtpRequestType.VERIFICATION);
    await expect(
      ctx.service.sendOtp('new@example.test', OtpRequestType.VERIFICATION),
    ).rejects.toThrow(ForbiddenException);
  });

  it('locks the code after five wrong guesses, and the right code then fails too', async () => {
    const ctx = setup();
    const { otpId } = await ctx.service.sendOtp(
      'new@example.test',
      OtpRequestType.VERIFICATION,
    );
    const row = ctx.otps[0];
    const wrong = row.code === '000000' ? '111111' : '000000';
    // Four wrong guesses are rejected but leave the code usable.
    for (let i = 0; i < 4; i++) {
      await expect(
        ctx.service.verifyOtp(otpId, wrong, OtpRequestType.VERIFICATION),
      ).rejects.toThrow('Invalid OTP');
    }
    // The fifth wrong guess consumes the code.
    await expect(
      ctx.service.verifyOtp(otpId, wrong, OtpRequestType.VERIFICATION),
    ).rejects.toThrow('Too many incorrect attempts');
    // Even the correct code no longer works — brute force is capped at 5 tries.
    await expect(
      ctx.service.verifyOtp(otpId, row.code, OtpRequestType.VERIFICATION),
    ).rejects.toThrow('already been used');
    expect(row.attempts).toBe(5);
  });

  it('enforces the request cooldown even after a code is consumed (no re-mint loop)', async () => {
    const ctx = setup();
    await ctx.service.sendOtp('new@example.test', OtpRequestType.VERIFICATION);
    // Simulate the code being consumed (e.g. locked after wrong guesses).
    ctx.otps[0].isUsed = true;
    await expect(
      ctx.service.sendOtp('new@example.test', OtpRequestType.VERIFICATION),
    ).rejects.toThrow('wait before requesting');
  });

  it('a verification code is refused for an email that already has an account', async () => {
    const ctx = setup();
    await expect(
      ctx.service.sendOtp('amna@example.test', OtpRequestType.VERIFICATION),
    ).rejects.toThrow(ConflictException);
    expect(ctx.mail.sendEmail).not.toHaveBeenCalled();
  });

  it('verify: wrong, expired and reused codes are rejected', async () => {
    const ctx = setup();
    const { otpId } = await ctx.service.sendOtp(
      'new@example.test',
      OtpRequestType.VERIFICATION,
    );
    const row = ctx.otps[0];
    const wrong = row.code === '123456' ? '654321' : '123456';
    await expect(
      ctx.service.verifyOtp(otpId, wrong, OtpRequestType.VERIFICATION),
    ).rejects.toThrow('Invalid OTP');

    await ctx.service.verifyOtp(otpId, row.code, OtpRequestType.VERIFICATION);
    await expect(
      ctx.service.verifyOtp(otpId, row.code, OtpRequestType.VERIFICATION),
    ).rejects.toThrow('already been used');

    row.isUsed = false;
    row.expiresAt = new Date(Date.now() - 1);
    await expect(
      ctx.service.verifyOtp(otpId, row.code, OtpRequestType.VERIFICATION),
    ).rejects.toThrow('expired');
  });
});

describe('OtpService - password reset', () => {
  it('sets the new password, signs the user out everywhere and consumes the code', async () => {
    const ctx = setup();
    const otpId = await verifiedResetCode(ctx);

    await ctx.service.resetPassword(otpId, 'New-pass-22');

    expect(bcrypt.compareSync('New-pass-22', ctx.users[0].passwordHash)).toBe(
      true,
    );
    expect(
      ctx.sessions
        .filter((s) => s.userId === 'u1')
        .map((s) => !!s.invalidatedAt),
    ).toEqual([true, true]);
    expect(
      ctx.sessions.find((s) => s.userId === 'other')!.invalidatedAt,
    ).toBeNull();
    expect(ctx.otps).toHaveLength(0);
  });

  it('a code works only once: replaying it cannot change the password again', async () => {
    const ctx = setup();
    const otpId = await verifiedResetCode(ctx);
    await ctx.service.resetPassword(otpId, 'New-pass-22');
    const hash = ctx.users[0].passwordHash;

    await expect(
      ctx.service.resetPassword(otpId, 'Attacker-33'),
    ).rejects.toThrow(NotFoundException);
    expect(ctx.users[0].passwordHash).toBe(hash);
  });

  it('two resets racing with the same code: only one changes anything', async () => {
    const ctx = setup();
    const otpId = await verifiedResetCode(ctx);
    // Both pass the read checks before either commits.
    const original = ctx.db.oTP.findUnique.getMockImplementation();
    const snapshot = { ...ctx.otps[0] };
    ctx.db.oTP.findUnique.mockImplementation(async () => snapshot);

    const results = await Promise.allSettled([
      ctx.service.resetPassword(otpId, 'First-pass-1'),
      ctx.service.resetPassword(otpId, 'Second-pass-2'),
    ]);
    ctx.db.oTP.findUnique.mockImplementation(original);

    expect(results.map((r) => r.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(ctx.db.user.update).toHaveBeenCalledTimes(1);
  });

  it(`a verified code expires ${PASSWORD_RESET_WINDOW_MS / 60000} minutes after verification`, async () => {
    const ctx = setup();
    const otpId = await verifiedResetCode(ctx);
    ctx.otps[0].updatedAt = new Date(
      Date.now() - PASSWORD_RESET_WINDOW_MS - 1000,
    );
    const hash = ctx.users[0].passwordHash;

    await expect(
      ctx.service.resetPassword(otpId, 'Late-pass-44'),
    ).rejects.toThrow('expired');
    expect(ctx.users[0].passwordHash).toBe(hash);
  });

  it('an unverified code cannot reset the password', async () => {
    const ctx = setup();
    const { otpId } = await ctx.service.sendOtp(
      'amna@example.test',
      OtpRequestType.FORGOT_PASSWORD,
    );
    await expect(
      ctx.service.resetPassword(otpId, 'New-pass-22'),
    ).rejects.toThrow('not been verified');
    expect(ctx.db.user.update).not.toHaveBeenCalled();
  });

  it('an unknown code id is a 404 and changes nothing', async () => {
    const ctx = setup();
    await expect(
      ctx.service.resetPassword('nope', 'New-pass-22'),
    ).rejects.toThrow(NotFoundException);
    expect(ctx.db.user.update).not.toHaveBeenCalled();
  });
});
