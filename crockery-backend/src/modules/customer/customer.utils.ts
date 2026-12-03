export const trimOrNull = (
  value: string | null | undefined,
): string | null | undefined => {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

export const normalizeEmail = (
  value: string | null | undefined,
): string | null | undefined => {
  const trimmed = trimOrNull(value);
  return typeof trimmed === 'string' ? trimmed.toLowerCase() : trimmed;
};

// Deliberately loose: 6-15 digits plus common separators. Real per-country validation belongs to checkout.
export const PHONE_PATTERN =
  /^(?=.{6,20}$)(?=(?:\D*\d){6,15}\D*$)\+?[\d(][\d\s\-().]*$/;

export function normalizeCheckoutPhone(
  value: string,
  country: string,
): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (country.toUpperCase() !== 'PK') return trimmed;

  const compact = trimmed.replace(/[\s().-]/g, '');
  if (/^\+923\d{9}$/.test(compact)) return compact;
  if (/^00923\d{9}$/.test(compact)) return `+${compact.slice(2)}`;
  if (/^923\d{9}$/.test(compact)) return `+${compact}`;
  if (/^03\d{9}$/.test(compact)) return `+92${compact.slice(1)}`;
  return null;
}
