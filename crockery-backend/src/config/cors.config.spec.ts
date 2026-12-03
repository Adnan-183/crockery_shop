import { Controller, Get, INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import { buildCorsOptions, parseCorsOrigins } from './cors.config';

@Controller('ping')
class PingController {
  @Get() get() { return { ok: true }; }
  @Post() post() { return { ok: true }; }
}

async function appWith(corsOrigins: string | undefined) {
  const moduleRef = await Test.createTestingModule({ controllers: [PingController] }).compile();
  const app = moduleRef.createNestApplication();
  app.enableCors(buildCorsOptions(corsOrigins));
  await app.init();
  return app;
}

describe('parseCorsOrigins', () => {
  it('splits on commas, trims, and dedupes', () => {
    expect(parseCorsOrigins(' http://localhost:3000 , https://admin.example.com,http://localhost:3000 ').origins).toEqual([
      'http://localhost:3000',
      'https://admin.example.com',
    ]);
  });

  it('normalises trailing slashes/paths to a bare origin', () => {
    expect(parseCorsOrigins('https://admin.example.com/').origins).toEqual(['https://admin.example.com']);
  });

  it('rejects wildcards, non-http(s) schemes, credentials and garbage', () => {
    const { origins, rejected } = parseCorsOrigins('*, ftp://x.com, https://user:pw@x.com, not a url, http://ok.com');
    expect(origins).toEqual(['http://ok.com']);
    expect(rejected).toHaveLength(4);
  });

  it('treats unset/empty as "allow none"', () => {
    expect(parseCorsOrigins(undefined).origins).toEqual([]);
    expect(parseCorsOrigins('  ,  ').origins).toEqual([]);
  });
});

describe('CORS over HTTP (credentialed browser requests)', () => {
  let app: INestApplication;
  afterEach(async () => app?.close());

  it('answers the preflight for the configured admin origin with credentials allowed', async () => {
    app = await appWith('http://localhost:3000');

    const res = await request(app.getHttpServer())
      .options('/ping')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type')
      .expect(204);

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-methods']).toMatch(/POST/);
    expect(res.headers['access-control-allow-methods']).toMatch(/PATCH/);
    expect(res.headers['access-control-allow-headers']).toMatch(/content-type/i);
    expect(res.headers.vary).toMatch(/Origin/);
  });

  it('adds CORS headers to the actual credentialed request', async () => {
    app = await appWith('http://localhost:3000');

    const res = await request(app.getHttpServer()).get('/ping').set('Origin', 'http://localhost:3000').expect(200);

    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not reflect an untrusted origin, on preflight or on the request', async () => {
    app = await appWith('http://localhost:3000');

    const preflight = await request(app.getHttpServer())
      .options('/ping')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');
    const actual = await request(app.getHttpServer()).get('/ping').set('Origin', 'https://evil.example.com');

    for (const res of [preflight, actual]) {
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    }
  });

  it('matches origins exactly (no prefix/suffix/port tricks)', async () => {
    app = await appWith('http://localhost:3000');

    for (const origin of [
      'http://localhost:3001',
      'http://localhost:3000.evil.com',
      'https://localhost:3000',
      'http://evil.com/http://localhost:3000',
      'null',
    ]) {
      const res = await request(app.getHttpServer()).get('/ping').set('Origin', origin);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('supports multiple comma-separated origins', async () => {
    app = await appWith('http://localhost:3000, https://admin.example.com');

    for (const origin of ['http://localhost:3000', 'https://admin.example.com']) {
      const res = await request(app.getHttpServer()).get('/ping').set('Origin', origin);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
    }
  });

  it('never answers "*", even when "*" is configured', async () => {
    app = await appWith('*');

    const res = await request(app.getHttpServer()).get('/ping').set('Origin', 'https://anything.example.com');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });

  it('allows no cross-origin browser access when CORS_ORIGINS is unset', async () => {
    app = await appWith(undefined);

    const res = await request(app.getHttpServer()).get('/ping').set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('still serves non-browser requests that send no Origin header', async () => {
    app = await appWith('http://localhost:3000');
    await request(app.getHttpServer()).get('/ping').expect(200);
  });

  it('is wired into main.ts from the CORS_ORIGINS environment variable', () => {
    const main = readFileSync(join(process.cwd(), 'src/main.ts'), 'utf8');
    expect(main).toMatch(/enableCors\(buildCorsOptions\(process\.env\.CORS_ORIGINS\)\)/);
    expect(main).toMatch(/process\.env\.PORT/);
  });
});
