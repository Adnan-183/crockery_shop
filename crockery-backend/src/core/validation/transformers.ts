import { Transform } from 'class-transformer';
import { ValidateIf } from 'class-validator';

export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export const TrimLowercase = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  );

// Optional text: whitespace-only becomes null so meaningless blanks are never stored. null passes through.
export const TrimToNull = () =>
  Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  });

export const ToBoolean = () =>
  Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  });

// Only numeric strings are coerced; null/''/booleans/arrays are left alone so validation rejects them
// (Number(null) === 0 would otherwise silently turn an explicit null into 0).
export const ToInteger = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^-?\d+$/.test(value.trim())
      ? Number(value.trim())
      : value,
  );

// Field may be omitted, but if it is sent it must validate — and null is NOT accepted.
// (@IsOptional would let null through to a non-nullable column and surface as a 500.)
export const ValidateWhenPresent = () => ValidateIf((_o, value) => value !== undefined);

// Accepts a JSON number, or a strictly numeric string (canonical form is the number). Everything else is left
// untouched so validation rejects it — no Number('') === 0 / Number(true) === 1 / Number(null) === 0 surprises.
export const ToNumber = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(value)
      ? Number(value)
      : value,
  );
