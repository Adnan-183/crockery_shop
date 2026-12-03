import { ValidateBy, ValidationOptions, buildMessage } from 'class-validator';

// Prices are stored as numeric(65,30). Cents-level precision and a ceiling well inside both the
// column and IEEE-754 exact-cents range (1e14 cents < 2^53) keep float noise out of the database.
export const MAX_MONEY_AMOUNT = 999_999_999_999.99;
export const MONEY_DECIMAL_PLACES = 2;
export const MAX_PERCENT = 100;

/**
 * Rejects numbers with more than `places` decimal places, including float noise such as
 * 0.1 + 0.2 = 0.30000000000000004 and exponent forms like 1e-7.
 */
export function MaxDecimalPlaces(places: number, validationOptions?: ValidationOptions) {
  const factor = 10 ** places;
  return ValidateBy(
    {
      name: 'maxDecimalPlaces',
      constraints: [places],
      validator: {
        validate: (value: unknown) =>
          typeof value === 'number' &&
          Number.isFinite(value) &&
          Math.round(value * factor) / factor === value,
        defaultMessage: buildMessage(
          (eachPrefix) => `${eachPrefix}$property must have at most $constraint1 decimal places`,
          validationOptions,
        ),
      },
    },
    validationOptions,
  );
}
