/**
 * Escapes LIKE/ILIKE metacharacters so user search text is matched literally.
 * Prisma's `contains` passes the value straight into a LIKE pattern, so an
 * unescaped "%" or "_" would act as a wildcard. PostgreSQL's default LIKE
 * escape character is the backslash.
 */
export const escapeLikePattern = (value: string): string => value.replace(/[\\%_]/g, '\\$&');
