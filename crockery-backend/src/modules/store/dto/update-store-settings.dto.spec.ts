import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateStoreSettingsDto } from '.';

const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };
const props = (errors: { property: string }[]) => errors.map((e) => e.property);
const check = async (body: object) => {
  const instance = plainToInstance(UpdateStoreSettingsDto, body);
  return { instance, errors: await validate(instance, OPTIONS) };
};

describe('UpdateStoreSettingsDto', () => {
  it('accepts an entirely empty body (a valid no-op)', async () => {
    expect((await check({})).errors).toHaveLength(0);
  });

  it('accepts currency and timezone together', async () => {
    const { instance, errors } = await check({
      currency: 'PKR',
      timezone: 'Asia/Karachi',
    });
    expect(errors).toHaveLength(0);
    expect(instance).toMatchObject({
      currency: 'PKR',
      timezone: 'Asia/Karachi',
    });
  });

  it('rejects storeId, id and timestamps in the body (whitelist)', async () => {
    const { errors } = await check({
      currency: 'PKR',
      storeId: 'store-b',
      id: 'settings-1',
      createdAt: '2020-01-01',
      updatedAt: '2020-01-01',
    });
    const rejected = props(errors);
    expect(rejected).toContain('storeId');
    expect(rejected).toContain('id');
    expect(rejected).toContain('createdAt');
    expect(rejected).toContain('updatedAt');
  });

  describe('currency', () => {
    it.each(['PKR', 'USD', 'INR', 'GBP', 'AED'])(
      'N/M. accepts %s',
      async (currency) => {
        expect((await check({ currency })).errors).toHaveLength(0);
      },
    );

    it('O. lowercase input is normalized to uppercase', async () => {
      expect((await check({ currency: 'usd' })).instance.currency).toBe('USD');
      expect((await check({ currency: 'Pkr' })).instance.currency).toBe('PKR');
    });

    it('trims surrounding whitespace', async () => {
      expect((await check({ currency: '  PKR  ' })).instance.currency).toBe(
        'PKR',
      );
    });

    it.each(['PK', 'PAKR', '123', 'P K R', 'PK1', ''])(
      'P. rejects malformed value %j',
      async (currency) => {
        expect(props((await check({ currency })).errors)).toContain('currency');
      },
    );

    it('Q. rejects a blank string (whitespace-only)', async () => {
      expect(props((await check({ currency: '   ' })).errors)).toContain(
        'currency',
      );
    });

    it('R. rejects null explicitly (the column is not nullable; omit instead to leave unchanged)', async () => {
      expect(props((await check({ currency: null })).errors)).toContain(
        'currency',
      );
    });

    it('rejects a non-string value', async () => {
      expect(props((await check({ currency: 123 })).errors)).toContain(
        'currency',
      );
      expect(props((await check({ currency: true })).errors)).toContain(
        'currency',
      );
    });

    it('omitting it entirely produces no error and no value', async () => {
      const { instance, errors } = await check({ timezone: 'UTC' });
      expect(errors).toHaveLength(0);
      expect(instance.currency).toBeUndefined();
    });
  });

  describe('timezone', () => {
    it.each([
      'Asia/Karachi',
      'Asia/Dubai',
      'Europe/London',
      'America/New_York',
      'UTC',
      'Pacific/Auckland',
    ])('S/T. accepts real IANA zone %s', async (timezone) => {
      expect((await check({ timezone })).errors).toHaveLength(0);
    });

    it('normalizes case to the canonical IANA form', async () => {
      expect(
        (await check({ timezone: 'asia/karachi' })).instance.timezone,
      ).toBe('Asia/Karachi');
      expect(
        (await check({ timezone: 'AMERICA/NEW_YORK' })).instance.timezone,
      ).toBe('America/New_York');
    });

    it('trims surrounding whitespace before validating', async () => {
      expect(
        (await check({ timezone: '  Asia/Karachi  ' })).instance.timezone,
      ).toBe('Asia/Karachi');
    });

    it.each([
      'Not/AZone',
      'Asia/Nowhere',
      'PKT',
      'GMT+5',
      '',
      '   ',
      123,
      true,
    ])('U. rejects invalid identifier %j', async (timezone) => {
      expect(props((await check({ timezone })).errors)).toContain('timezone');
    });

    it('V. rejects null explicitly (the column is not nullable; omit instead to leave unchanged)', async () => {
      expect(props((await check({ timezone: null })).errors)).toContain(
        'timezone',
      );
    });

    it('omitting it entirely produces no error and no value', async () => {
      const { instance, errors } = await check({ currency: 'USD' });
      expect(errors).toHaveLength(0);
      expect(instance.timezone).toBeUndefined();
    });
  });
});
