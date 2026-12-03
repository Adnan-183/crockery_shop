import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateCustomerAddressDto,
  CreateCustomerDto,
  GetCustomersQueryDto,
  UpdateCustomerAddressDto,
  UpdateCustomerDto,
} from '.';

const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };
const props = (errors: { property: string }[]) => errors.map((e) => e.property);
const check = async <T extends object>(cls: new () => T, body: object) => {
  const instance = plainToInstance(cls, body);
  return { instance, errors: await validate(instance, OPTIONS) };
};

const validAddress = {
  fullName: 'Ayesha Khan',
  phone: '0300-1234567',
  addressLine1: 'House 12, DHA',
  city: 'Karachi',
  country: 'PK',
};

describe('CreateCustomerDto', () => {
  it('accepts every field optional individually', async () => {
    for (const body of [{}, { firstName: 'A' }, { email: 'a@b.co' }, { phone: '03001234567' }]) {
      expect((await check(CreateCustomerDto, body)).errors).toHaveLength(0);
    }
  });

  it('normalizes email (trim + lowercase) and trims names and phone', async () => {
    const { instance, errors } = await check(CreateCustomerDto, {
      firstName: '  Ayesha ',
      lastName: ' Khan  ',
      email: '  Ayesha@Example.COM ',
      phone: ' 0300-1234567 ',
    });
    expect(errors).toHaveLength(0);
    expect(instance).toMatchObject({
      firstName: 'Ayesha',
      lastName: 'Khan',
      email: 'ayesha@example.com',
      phone: '0300-1234567',
    });
  });

  it('U. rejects storeId, isActive, id and timestamps in the body', async () => {
    const { errors } = await check(CreateCustomerDto, {
      firstName: 'A',
      storeId: 'store-b',
      isActive: false,
      id: 'x',
      createdAt: '2020-01-01',
      updatedAt: '2020-01-01',
    });
    expect(props(errors)).toEqual(expect.arrayContaining(['storeId', 'isActive', 'id', 'createdAt', 'updatedAt']));
  });

  it('rejects password/session/guest fields (no customer auth or guest identity in this phase)', async () => {
    const { errors } = await check(CreateCustomerDto, { firstName: 'A', password: 'x', isGuest: true, token: 't' });
    expect(props(errors)).toEqual(expect.arrayContaining(['password', 'isGuest', 'token']));
  });

  it.each(['not-an-email', 'a@', '@b.com', ''])('rejects invalid email %p', async (email) => {
    expect(props((await check(CreateCustomerDto, { email })).errors)).toContain('email');
  });

  it.each(['abc', '123', 'phone-number', '', '0300-1234567-8-9-0-1-2-3-4-5'])('rejects invalid phone %p', async (phone) => {
    expect(props((await check(CreateCustomerDto, { phone })).errors)).toContain('phone');
  });

  it.each(['03001234567', '0300-1234567', '+92 300 1234567', '(021) 3456-7890'])('accepts phone %p', async (phone) => {
    expect((await check(CreateCustomerDto, { phone })).errors).toHaveLength(0);
  });
});

describe('UpdateCustomerDto', () => {
  it('allows partial bodies, null to clear contact fields, and isActive', async () => {
    for (const body of [{}, { email: null }, { phone: null }, { firstName: null }, { isActive: false }]) {
      expect((await check(UpdateCustomerDto, body)).errors).toHaveLength(0);
    }
  });

  it('U. rejects storeId and timestamps', async () => {
    const { errors } = await check(UpdateCustomerDto, { storeId: 'store-b', createdAt: 'x' });
    expect(props(errors)).toEqual(expect.arrayContaining(['storeId', 'createdAt']));
  });

  it('coerces isActive strings and rejects garbage', async () => {
    expect((await check(UpdateCustomerDto, { isActive: 'false' })).instance.isActive).toBe(false);
    expect(props((await check(UpdateCustomerDto, { isActive: 'maybe' })).errors)).toContain('isActive');
  });

  it('normalizes email on update too', async () => {
    expect((await check(UpdateCustomerDto, { email: ' NEW@X.com ' })).instance.email).toBe('new@x.com');
  });
});

describe('GetCustomersQueryDto', () => {
  it('coerces paging and status filters', async () => {
    const { instance, errors } = await check(GetCustomersQueryDto, { page: '2', limit: '20', isActive: 'true', search: ' ayesha ' });
    expect(errors).toHaveLength(0);
    expect(instance).toMatchObject({ page: 2, limit: 20, isActive: true, search: 'ayesha' });
  });

  it('caps the page size and rejects bad paging', async () => {
    expect(props((await check(GetCustomersQueryDto, { limit: '1000' })).errors)).toContain('limit');
    expect(props((await check(GetCustomersQueryDto, { page: '0' })).errors)).toContain('page');
  });

  it('rejects an unknown storeId query parameter', async () => {
    expect(props((await check(GetCustomersQueryDto, { storeId: 'store-b' })).errors)).toContain('storeId');
  });
});

describe('CreateCustomerAddressDto', () => {
  it('accepts a minimal valid address and all optional fields', async () => {
    expect((await check(CreateCustomerAddressDto, validAddress)).errors).toHaveLength(0);
    expect(
      (await check(CreateCustomerAddressDto, {
        ...validAddress,
        label: 'Home',
        addressLine2: 'Flat 4',
        stateProvince: 'Sindh',
        postalCode: '75500',
        isDefault: true,
      })).errors,
    ).toHaveLength(0);
  });

  it.each(['fullName', 'phone', 'addressLine1', 'city', 'country'])('requires %s', async (field) => {
    const body: any = { ...validAddress };
    delete body[field];
    expect(props((await check(CreateCustomerAddressDto, body)).errors)).toContain(field);
  });

  it('trims strings and upper-cases the country code', async () => {
    const { instance } = await check(CreateCustomerAddressDto, {
      ...validAddress,
      fullName: '  Ayesha Khan ',
      city: ' Karachi  ',
      country: ' pk ',
      label: ' Home ',
    });
    expect(instance).toMatchObject({ fullName: 'Ayesha Khan', city: 'Karachi', country: 'PK', label: 'Home' });
  });

  it('is not tied to Pakistan: any ISO alpha-2 country is accepted, other formats are not', async () => {
    for (const country of ['AE', 'gb', 'US']) {
      expect((await check(CreateCustomerAddressDto, { ...validAddress, country })).errors).toHaveLength(0);
    }
    for (const country of ['PAK', 'P', '12', '']) {
      expect(props((await check(CreateCustomerAddressDto, { ...validAddress, country })).errors)).toContain('country');
    }
  });

  it('rejects whitespace-only required fields', async () => {
    expect(props((await check(CreateCustomerAddressDto, { ...validAddress, city: '   ' })).errors)).toContain('city');
  });

  it('P/U. rejects customerId, storeId and timestamps in the body', async () => {
    const { errors } = await check(CreateCustomerAddressDto, {
      ...validAddress,
      customerId: 'c-other',
      storeId: 'store-b',
      id: 'x',
      createdAt: '2020-01-01',
    });
    expect(props(errors)).toEqual(expect.arrayContaining(['customerId', 'storeId', 'id', 'createdAt']));
  });

  it('rejects a non-boolean isDefault', async () => {
    expect(props((await check(CreateCustomerAddressDto, { ...validAddress, isDefault: 'yes' })).errors)).toContain('isDefault');
  });
});

describe('UpdateCustomerAddressDto', () => {
  it('accepts partial updates and null for optional columns', async () => {
    for (const body of [{}, { city: 'Lahore' }, { isDefault: true }, { addressLine2: null, postalCode: null, label: null, stateProvince: null }]) {
      expect((await check(UpdateCustomerAddressDto, body)).errors).toHaveLength(0);
    }
  });

  it('never lets a required column be nulled or blanked', async () => {
    for (const field of ['fullName', 'phone', 'addressLine1', 'city', 'country']) {
      expect(props((await check(UpdateCustomerAddressDto, { [field]: null })).errors)).toContain(field);
    }
    expect(props((await check(UpdateCustomerAddressDto, { city: '  ' })).errors)).toContain('city');
  });

  it('P. rejects reassigning the address to another customer or store', async () => {
    const { errors } = await check(UpdateCustomerAddressDto, { customerId: 'c-other', storeId: 'store-b' });
    expect(props(errors)).toEqual(expect.arrayContaining(['customerId', 'storeId']));
  });
});
