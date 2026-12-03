import { Logger } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

/**
 * Parses a comma-separated CORS_ORIGINS value into exact, normalised origins.
 * Wildcards and malformed values are rejected: credentialed CORS must never
 * be combined with '*' or with reflecting arbitrary origins.
 */
export function parseCorsOrigins(raw: string | undefined): {
  origins: string[];
  rejected: string[];
} {
  const origins = new Set<string>();
  const rejected: string[] = [];

  for (const entry of (raw ?? '').split(',')) {
    const value = entry.trim();
    if (!value) continue;

    try {
      const url = new URL(value);
      if (
        value === '*' ||
        (url.protocol !== 'http:' && url.protocol !== 'https:') ||
        url.username ||
        url.password
      ) {
        rejected.push(value);
        continue;
      }
      origins.add(url.origin);
    } catch {
      rejected.push(value);
    }
  }

  return { origins: [...origins], rejected };
}

export function buildCorsOptions(raw: string | undefined): CorsOptions {
  const { origins, rejected } = parseCorsOrigins(raw);
  const logger = new Logger('CORS');

  for (const value of rejected) {
    logger.warn(`Ignoring invalid CORS_ORIGINS entry: "${value}"`);
  }
  if (origins.length === 0) {
    logger.warn(
      'CORS_ORIGINS is empty: no cross-origin browser requests will be allowed',
    );
  }

  const allowed = new Set(origins);

  return {
    // Exact-match allow-list; anything else gets no CORS headers (never reflected).
    origin: (origin, callback) => callback(null, !!origin && allowed.has(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 600,
  };
}
