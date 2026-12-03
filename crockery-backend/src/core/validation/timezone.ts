import { Transform } from 'class-transformer';
import { ValidateBy, ValidationOptions, buildMessage } from 'class-validator';

/**
 * Whether `value` is a real IANA timezone identifier, checked against the
 * runtime's own ICU data (Node's `Intl`) rather than a hardcoded list —
 * `Intl.DateTimeFormat` throws a RangeError for anything it doesn't recognize.
 */
function isValidIanaTimezone(value: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Trims the value and, when it is a real timezone, rewrites it to ICU's own
 * canonical casing (e.g. "asia/karachi" -> "Asia/Karachi"; ICU matches
 * case-insensitively but every other zone in the database is stored/returned
 * in canonical form, so this keeps stored values consistent). An invalid
 * value is left trimmed but otherwise unchanged, so `IsIanaTimezone` below
 * can report exactly what was rejected.
 */
export const NormalizeTimezone = () =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    if (trimmed === '' || !isValidIanaTimezone(trimmed)) return trimmed;
    return Intl.DateTimeFormat(undefined, {
      timeZone: trimmed,
    }).resolvedOptions().timeZone;
  });

/** Validates a string as a real IANA timezone identifier (see `isValidIanaTimezone`). */
export function IsIanaTimezone(validationOptions?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isIanaTimezone',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' &&
          value !== '' &&
          isValidIanaTimezone(value),
        defaultMessage: buildMessage(
          (eachPrefix) =>
            `${eachPrefix}$property must be a valid IANA timezone identifier, like "Asia/Karachi"`,
          validationOptions,
        ),
      },
    },
    validationOptions,
  );
}
