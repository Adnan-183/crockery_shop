import type { CookieOptions, Response } from 'express';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const ACCESS_COOKIE = 'accessToken';
export const REFRESH_COOKIE = 'refreshToken';

/**
 * HttpOnly (never readable by JS), Secure in production, SameSite=Lax.
 * Lax works for localhost:3000 -> localhost:4000 (same site) and for an admin
 * app and API on sibling subdomains of one registrable domain. It would NOT
 * work for a truly cross-site deployment (that would need SameSite=None plus
 * CSRF protection) — deliberately not enabled. The deployed admin reaches the
 * API through its own same-origin /backend proxy, so its cookies are first-party.
 */
function baseOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
}

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
) {
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseOptions(),
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
  res.cookie(ACCESS_COOKIE, tokens.accessToken, {
    ...baseOptions(),
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(REFRESH_COOKIE, baseOptions());
  res.clearCookie(ACCESS_COOKIE, baseOptions());
}
