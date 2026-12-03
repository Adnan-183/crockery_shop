import { createHash } from 'crypto';
import { CookieOptions } from 'express';

export function guestCartCookieName(storeId: string) {
  return `guest_cart_${storeId.replace(/[^A-Za-z0-9]/g, '')}`;
}

export function hashGuestCartToken(rawToken: string) {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function isPlausibleGuestCartToken(
  rawToken?: string,
): rawToken is string {
  return (
    typeof rawToken === 'string' &&
    rawToken.length >= 32 &&
    rawToken.length <= 128 &&
    /^[A-Za-z0-9_-]+$/.test(rawToken)
  );
}

export function guestCartCookieOptions(storeSlug: string): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: `/storefront/${storeSlug}`,
  };
}

export function legacyGuestCartCookieOptions(storeSlug: string): CookieOptions {
  return {
    ...guestCartCookieOptions(storeSlug),
    path: `/storefront/${storeSlug}/cart`,
  };
}
