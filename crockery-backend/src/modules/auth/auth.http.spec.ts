import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { IpBlockerGuard } from '../../core/guards';
import { PrismaService } from '../../database/prisma.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { JwtStrategy } from './strategy';
import { PASSWORD, buildFakeAuthPrisma } from './testing/fake-auth-prisma';
import { StoreOwnerService } from '../store/store-owner.service';

const JWT_SECRET = 'test-secret-test-secret-test-secret';

async function buildApp() {
  const fake = buildFakeAuthPrisma();
  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({})],
    controllers: [AuthController],
    providers: [
      AuthService,
      JwtStrategy,
      { provide: OtpService, useValue: {} },
      { provide: StoreOwnerService, useValue: {} },
      { provide: PrismaService, useValue: fake.prisma },
      { provide: ConfigService, useValue: { get: (k: string) => (k === 'JWT_SECRET_KEY' ? JWT_SECRET : undefined) } },
    ],
  })
    .overrideGuard(IpBlockerGuard)
    .useValue({ canActivate: () => true })
    .compile();

  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.use(cookieParser());
  await app.init();
  return { app, jwt: moduleRef.get(JwtService), authService: moduleRef.get(AuthService), ...fake };
}

const cookiesOf = (res: request.Response): string[] => {
  const raw = res.headers['set-cookie'] as unknown as string[] | string | undefined;
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
};
const cookieValue = (res: request.Response, name: string) => {
  const line = cookiesOf(res).find((c) => c.startsWith(`${name}=`));
  return line ? decodeURIComponent(line.split(';')[0].slice(name.length + 1)) : undefined;
};
const cookieHeader = (pairs: Record<string, string | undefined>) =>
  Object.entries(pairs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join('; ');

describe('Auth HTTP contract', () => {
  let app: INestApplication;
  let ctx: Awaited<ReturnType<typeof buildApp>>;
  const server = () => app.getHttpServer();

  beforeEach(async () => {
    ctx = await buildApp();
    app = ctx.app;
  });
  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  const login = (email = 'u1@example.com', password = PASSWORD) =>
    request(server()).post('/auth/login').send({ email, password });

  async function loggedIn(email = 'u1@example.com') {
    const res = await login(email).expect(200);
    return {
      accessToken: cookieValue(res, 'accessToken')!,
      refreshToken: cookieValue(res, 'refreshToken')!,
      res,
    };
  }

  describe('login', () => {
    it('sets HttpOnly SameSite=Lax cookies and never returns tokens in the body', async () => {
      const { res } = await loggedIn();
      const cookies = cookiesOf(res);
      const access = cookies.find((c) => c.startsWith('accessToken='))!;
      const refresh = cookies.find((c) => c.startsWith('refreshToken='))!;

      for (const c of [access, refresh]) {
        expect(c).toMatch(/HttpOnly/i);
        expect(c).toMatch(/SameSite=Lax/i);
        expect(c).toMatch(/Path=\//i);
        expect(c).not.toMatch(/Secure/i); // NODE_ENV is not production in tests
      }
      expect(access).toMatch(/Max-Age=900\b/);
      expect(refresh).toMatch(/Max-Age=604800\b/);
      expect(JSON.stringify(res.body)).not.toMatch(/token/i);
    });

    it('marks cookies Secure in production', async () => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const res = await login().expect(200);
        for (const c of cookiesOf(res)) expect(c).toMatch(/Secure/i);
      } finally {
        process.env.NODE_ENV = previous;
      }
    });

    it('issues an access JWT that lives as long as its cookie (15 minutes)', async () => {
      const { accessToken } = await loggedIn();
      const payload: any = ctx.jwt.decode(accessToken);
      expect(payload.exp - payload.iat).toBe(15 * 60);
    });

    it('K. unknown email gets the generic 401', async () => {
      const res = await login('nobody@example.com').expect(401);
      expect(res.body.message).toBe('Invalid email or password.');
    });

    it('L. wrong password gets the identical 401 body', async () => {
      const unknown = await login('nobody@example.com').expect(401);
      const wrong = await login('u1@example.com', 'wrong-password').expect(401);

      expect(wrong.body).toEqual(unknown.body);
      expect(wrong.status).toBe(unknown.status);
    });

    it('does not reveal an unverified account to someone without the password', async () => {
      const res = await login('unverified@example.com', 'wrong-password').expect(401);
      expect(res.body.message).toBe('Invalid email or password.');
    });

    it('still asks a correct-password unverified user to verify', async () => {
      const res = await login('unverified@example.com').expect(403);
      expect(res.body.message).toBe('OTP verification required');
    });

    it('preserves account lockout behavior', async () => {
      for (let i = 0; i < 4; i++) await login('u2@example.com', 'bad').expect(401);
      const fifth = await login('u2@example.com', 'bad').expect(403);
      expect(fifth.body.message).toBe('Account temporarily blocked');

      const afterLock = await login('u2@example.com').expect(403);
      expect(afterLock.body.message).toMatch(/^Account blocked/);
    });

    it('does not 500 on a malformed (non-string) email', async () => {
      const res = await request(server()).post('/auth/login').send({ email: 123, password: PASSWORD });
      expect(res.status).toBe(400);
    });
  });

  describe('GET /auth/me', () => {
    it('A. returns the authenticated user in the standard envelope', async () => {
      const { accessToken } = await loggedIn();
      const res = await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken })).expect(200);

      expect(res.body.message).toEqual(expect.any(String));
      expect(res.body.data.user).toEqual({
        id: 'u1',
        email: 'u1@example.com',
        firstName: 'U1',
        lastName: 'Tester',
        role: 'user',
        isPlatformAdmin: false,
      });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|refreshTokenHash/);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('B/C. returns only the user\'s memberships, with their store role', async () => {
      const { accessToken } = await loggedIn();
      const res = await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken })).expect(200);

      expect(res.body.data.stores).toEqual([
        { id: 'store-a', name: 'Alpha Store', slug: 'alpha-store', isActive: true, role: 'OWNER', accessType: 'MEMBERSHIP' },
        { id: 'store-b', name: 'Bravo Store', slug: 'bravo-store', isActive: false, role: 'STAFF', accessType: 'MEMBERSHIP' },
      ]);
    });

    it('D. never includes stores the user is not a member of, nor internal store fields', async () => {
      const { accessToken } = await loggedIn();
      const res = await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken })).expect(200);
      const ids = res.body.data.stores.map((s: any) => s.id);

      expect(ids).not.toContain('store-c');
      expect(ids).not.toContain('store-d');
      expect(JSON.stringify(res.body)).not.toMatch(/ownerId|description|createdAt|updatedAt|settings/);
    });

    it('a different user only ever sees their own memberships', async () => {
      const { accessToken } = await loggedIn('u2@example.com');
      const res = await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken })).expect(200);

      expect(res.body.data.user.id).toBe('u2');
      expect(res.body.data.stores.map((s: any) => [s.id, s.role])).toEqual([['store-c', 'ADMIN']]);
    });

    it('ignores userId/storeId/role supplied by the client', async () => {
      const { accessToken } = await loggedIn();
      const res = await request(server())
        .get('/auth/me?userId=u2&storeId=store-c&role=SuperAdmin')
        .set('Cookie', cookieHeader({ accessToken }))
        .expect(200);

      expect(res.body.data.user.id).toBe('u1');
      expect(res.body.data.user.role).toBe('user');
    });

    it('F. returns inactive stores flagged isActive=false (documented decision)', async () => {
      const { accessToken } = await loggedIn();
      const res = await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken }));
      const inactive = res.body.data.stores.find((s: any) => s.id === 'store-b');

      expect(inactive).toMatchObject({ isActive: false, role: 'STAFF' });
    });

    it('G. SuperAdmin gets platform-admin access to all stores, explicitly marked, without fake memberships', async () => {
      const { accessToken } = await loggedIn('super@example.com');
      const res = await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken })).expect(200);

      expect(res.body.data.user).toMatchObject({ role: 'SuperAdmin', isPlatformAdmin: true });
      const stores = res.body.data.stores;
      expect(stores.map((s: any) => s.id)).toEqual(['store-a', 'store-b', 'store-c', 'store-d']);
      expect(stores.every((s: any) => s.accessType === 'PLATFORM_ADMIN')).toBe(true);

      // real membership role is reported as-is; everywhere else it is null (no invented OWNER)
      expect(stores.find((s: any) => s.id === 'store-a').role).toBe('STAFF');
      expect(stores.filter((s: any) => s.id !== 'store-a').every((s: any) => s.role === null)).toBe(true);
      expect(ctx.memberships.filter((m) => m.userId === 'super')).toHaveLength(1);
    });

    it('E. no cookie -> 401 (never 200 with a null user)', async () => {
      const res = await request(server()).get('/auth/me').expect(401);
      expect(res.body.data).toBeUndefined();
    });

    it('E. malformed / wrongly-signed / expired access tokens -> 401', async () => {
      const forged = await ctx.jwt.signAsync({ sub: 'u1', sessionId: 'sess-1' }, { secret: 'other-secret', expiresIn: 60 });
      const expired = await ctx.jwt.signAsync({ sub: 'u1', sessionId: 'sess-1' }, { secret: JWT_SECRET, expiresIn: -10 });

      for (const accessToken of ['garbage', forged, expired]) {
        await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken })).expect(401);
      }
    });

    it('E. a valid JWT whose session was invalidated or expired -> 401', async () => {
      const { accessToken } = await loggedIn();
      ctx.sessions[0].expiresAt = new Date(Date.now() - 1000);
      await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken })).expect(401);
    });
  });

  describe('POST /auth/refresh-token', () => {
    it('H. succeeds with only the refresh cookie (no access cookie) and re-issues both cookies', async () => {
      const { refreshToken } = await loggedIn();

      const res = await request(server())
        .post('/auth/refresh-token')
        .set('Cookie', cookieHeader({ refreshToken }))
        .expect(200);

      expect(cookieValue(res, 'accessToken')).toBeTruthy();
      expect(cookieValue(res, 'refreshToken')).toBeTruthy();
      for (const c of cookiesOf(res)) {
        expect(c).toMatch(/HttpOnly/i);
        expect(c).toMatch(/SameSite=Lax/i);
      }
      expect(JSON.stringify(res.body)).not.toMatch(new RegExp(refreshToken));
    });

    it('H. also succeeds when a stale/expired access cookie is sent alongside', async () => {
      const { refreshToken } = await loggedIn();
      const expired = await ctx.jwt.signAsync({ sub: 'u1', sessionId: 'sess-1' }, { secret: JWT_SECRET, expiresIn: -60 });

      await request(server())
        .post('/auth/refresh-token')
        .set('Cookie', cookieHeader({ refreshToken, accessToken: expired }))
        .expect(200);
    });

    it('the refreshed access token works on /auth/me (full browser lifecycle)', async () => {
      const first = await loggedIn();
      const refreshed = await request(server())
        .post('/auth/refresh-token')
        .set('Cookie', cookieHeader({ refreshToken: first.refreshToken }))
        .expect(200);

      const res = await request(server())
        .get('/auth/me')
        .set('Cookie', cookieHeader({ accessToken: cookieValue(refreshed, 'accessToken') }))
        .expect(200);
      expect(res.body.data.user.id).toBe('u1');
    });

    it('I. rejects a missing, garbage, or body-supplied refresh token', async () => {
      const { refreshToken } = await loggedIn();

      await request(server()).post('/auth/refresh-token').expect(401);
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken: 'garbage' })).expect(401);
      // the credential must come from the HttpOnly cookie, not the body
      await request(server()).post('/auth/refresh-token').send({ refreshToken }).expect(401);
    });

    it('I. an access token is not accepted as a refresh credential', async () => {
      const { accessToken } = await loggedIn();
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken: accessToken })).expect(401);
    });

    it('J. rejects an expired session', async () => {
      const { refreshToken } = await loggedIn();
      ctx.sessions[0].expiresAt = new Date(Date.now() - 1000);
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken })).expect(401);
    });

    it('J. rejects an expired refresh token', async () => {
      const { refreshToken } = await loggedIn();
      ctx.sessions[0].refreshTokenExpiresAt = new Date(Date.now() - 1000);
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken })).expect(401);
    });

    it('J. rejects an invalidated (logged-out) session', async () => {
      const { refreshToken } = await loggedIn();
      ctx.sessions[0].invalidatedAt = new Date();
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken })).expect(401);
    });

    it('a failed refresh neither sets nor clears cookies (would clobber a concurrent successful rotation)', async () => {
      const res = await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken: 'garbage' })).expect(401);
      expect(cookiesOf(res)).toEqual([]);
    });

    it('N. rotates: the old refresh token stops working, the new one works', async () => {
      const { refreshToken: oldToken } = await loggedIn();

      const rotated = await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken: oldToken })).expect(200);
      const newToken = cookieValue(rotated, 'refreshToken')!;

      expect(newToken).not.toBe(oldToken);
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken: oldToken })).expect(401);
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken: newToken })).expect(200);
    });

    it('N. stores only the hash of the refresh token and keeps the same session', async () => {
      const { refreshToken } = await loggedIn();
      const before = ctx.sessions[0].refreshTokenHash;
      expect(before).not.toContain(refreshToken);

      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken })).expect(200);

      expect(ctx.sessions).toHaveLength(1);
      expect(ctx.sessions[0].refreshTokenHash).not.toBe(before);
    });

    it('N. two simultaneous refreshes with the same token: exactly one wins (atomic rotation)', async () => {
      const { refreshToken } = await loggedIn();

      // Same tick, so both read the session before either rotates it.
      const results = await Promise.allSettled([
        ctx.authService.refreshToken(refreshToken),
        ctx.authService.refreshToken(refreshToken),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.getStatus()).toBe(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('M. invalidates the session, clears cookies, and kills both access and refresh', async () => {
      const { accessToken, refreshToken } = await loggedIn();
      const cookies = cookieHeader({ accessToken, refreshToken });

      const res = await request(server()).post('/auth/logout').set('Cookie', cookies).expect(200);

      expect(ctx.sessions[0].invalidatedAt).toBeInstanceOf(Date);
      const cleared = cookiesOf(res);
      expect(cleared.find((c) => c.startsWith('accessToken=;'))).toBeDefined();
      expect(cleared.find((c) => c.startsWith('refreshToken=;'))).toBeDefined();
      for (const c of cleared) expect(c).toMatch(/Expires=Thu, 01 Jan 1970/);

      await request(server()).get('/auth/me').set('Cookie', cookies).expect(401);
      await request(server()).post('/auth/refresh-token').set('Cookie', cookies).expect(401);
    });

    it('requires authentication', async () => {
      await request(server()).post('/auth/logout').expect(401);
    });
  });

  describe('O. no sensitive logging in the auth flow', () => {
    it('never logs tokens, cookies, passwords or request objects during login/me/refresh/logout', async () => {
      const spies = [
        jest.spyOn(console, 'log').mockImplementation(() => undefined),
        jest.spyOn(console, 'error').mockImplementation(() => undefined),
        jest.spyOn(console, 'warn').mockImplementation(() => undefined),
        jest.spyOn(console, 'info').mockImplementation(() => undefined),
        jest.spyOn(console, 'debug').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined),
        jest.spyOn(Logger.prototype, 'verbose').mockImplementation(() => undefined),
      ];

      // exercise success AND failure paths
      await login('nobody@example.com', 'secret-guess-1');
      await login('u1@example.com', 'secret-guess-2');
      const { accessToken, refreshToken } = await loggedIn();
      await request(server()).get('/auth/me').set('Cookie', cookieHeader({ accessToken }));
      const rotated = await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken }));
      await request(server()).post('/auth/refresh-token').set('Cookie', cookieHeader({ refreshToken })); // replay
      await request(server()).post('/auth/logout').set('Cookie', cookieHeader({ accessToken }));

      const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls.map((c) => c.map(String))));
      for (const secret of [
        accessToken,
        refreshToken,
        cookieValue(rotated, 'refreshToken')!,
        cookieValue(rotated, 'accessToken')!,
        PASSWORD,
        'secret-guess-1',
        'secret-guess-2',
        'accessToken=',
        'refreshToken=',
      ]) {
        expect(logged).not.toContain(secret);
      }
    });

    it('auth source files contain no console logging and mail does not log OTP values', () => {
      const read = (p: string) => readFileSync(join(process.cwd(), 'src', p), 'utf8');
      for (const file of [
        'modules/auth/auth.controller.ts',
        'modules/auth/auth.service.ts',
        'modules/auth/otp.service.ts',
        'modules/auth/auth-cookies.ts',
        'modules/auth/strategy/jwt.strategy.ts',
      ]) {
        expect(read(file)).not.toMatch(/console\.(log|error|warn|info|debug)/);
      }
      expect(read('modules/mail/mail.services.ts')).not.toMatch(/\$\{otp\}/);
    });
  });
});
