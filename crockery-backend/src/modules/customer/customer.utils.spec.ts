import { normalizeCheckoutPhone } from './customer.utils';

describe('normalizeCheckoutPhone', () => {
  it.each([
    ['03001234567', '+923001234567'],
    ['0300-1234567', '+923001234567'],
    ['+92 300 1234567', '+923001234567'],
    ['923001234567', '+923001234567'],
    ['00923001234567', '+923001234567'],
  ])('normalizes Pakistan equivalent %s', (input, expected) => {
    expect(normalizeCheckoutPhone(input, 'PK')).toBe(expected);
  });

  it('does not reinterpret an ambiguous foreign number', () => {
    expect(normalizeCheckoutPhone('+1 (202) 555-0100', 'US')).toBe(
      '+1 (202) 555-0100',
    );
  });

  it('rejects an invalid Pakistan number', () => {
    expect(normalizeCheckoutPhone('123456', 'PK')).toBeNull();
  });
});
