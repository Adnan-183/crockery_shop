import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateProductDto,
  CreateProductVariantDto,
  GetProductsDto,
  UpdateProductDto,
  UpdateProductVariantDto,
} from '.';

const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };
const INT4_MAX = 2147483647;
const props = (errors: { property: string }[]) => errors.map((e) => e.property);
const flatten = (errors: any[], prefix = ''): string[] =>
  errors.flatMap((e) => [prefix + e.property, ...flatten(e.children ?? [], `${prefix}${e.property}.`)]);
const check = async <T extends object>(cls: new () => T, body: object) => {
  const instance = plainToInstance(cls, body);
  return { instance, errors: await validate(instance, OPTIONS) };
};

const variant = { name: 'Red', price: 100, sku: 'SKU-1', size: 'M', stock: 5 };
const product = { title: 'Shirt', categoryId: 'cat-1', productVariants: [variant] };

describe('CreateProductVariantDto', () => {
  it('accepts a minimal valid variant (description/color/discount are optional)', async () => {
    const { instance, errors } = await check(CreateProductVariantDto, variant);
    expect(errors).toHaveLength(0);
    expect(instance.color).toBeUndefined();
    expect(instance.discount).toBeUndefined();
  });

  describe.each(['name', 'sku', 'size'])('%s', (field) => {
    it('rejects missing, null, blank and non-string values', async () => {
      for (const value of [undefined, null, '', '   ', 42, ['x']]) {
        expect(props((await check(CreateProductVariantDto, { ...variant, [field]: value })).errors)).toContain(field);
      }
    });
    it('trims', async () => {
      expect(((await check(CreateProductVariantDto, { ...variant, [field]: '  x ' })).instance as any)[field]).toBe('x');
    });
  });

  describe('price', () => {
    it.each([0, 0.01, 19.99, 1200, 999999999999.99, '49.5'])('accepts %j', async (price) => {
      expect((await check(CreateProductVariantDto, { ...variant, price })).errors).toHaveLength(0);
    });

    it('coerces numeric strings into numbers', async () => {
      expect((await check(CreateProductVariantDto, { ...variant, price: '49.50' })).instance.price).toBe(49.5);
    });

    it.each(['abc', '', ' ', null, undefined, true, [], {}, '1e3', 'NaN', 'Infinity', NaN, Infinity, -Infinity, 1e999])(
      'rejects malformed price %j',
      async (price) => {
        expect(props((await check(CreateProductVariantDto, { ...variant, price })).errors)).toContain('price');
      },
    );

    it.each([-1, -0.01, '-5'])('rejects negative price %j', async (price) => {
      expect(JSON.stringify((await check(CreateProductVariantDto, { ...variant, price })).errors)).toContain('Price must not be negative');
    });

    it.each([10.999, 0.1 + 0.2, 1e-7])('rejects more than 2 decimal places (%j)', async (price) => {
      expect(props((await check(CreateProductVariantDto, { ...variant, price })).errors)).toContain('price');
    });

    it('rejects values beyond the ceiling that would overflow numeric(65,30)/lose cent precision', async () => {
      for (const price of [1e12, 1e21, 1e40]) {
        expect(props((await check(CreateProductVariantDto, { ...variant, price })).errors)).toContain('price');
      }
    });
  });

  describe('discount (percentage 0-100)', () => {
    it.each([0, 10, 12.5, 100, '10', '0'])('accepts %j', async (discount) => {
      expect((await check(CreateProductVariantDto, { ...variant, discount })).errors).toHaveLength(0);
    });

    it('create accepts BOTH a number and a numeric string, and always yields a number', async () => {
      const asNumber = await check(CreateProductVariantDto, { ...variant, discount: 10 });
      const asString = await check(CreateProductVariantDto, { ...variant, discount: '10' });
      expect(asNumber.errors).toHaveLength(0);
      expect(asString.errors).toHaveLength(0);
      expect(asNumber.instance.discount).toBe(10);
      expect(asString.instance.discount).toBe(10);
      expect(typeof asString.instance.discount).toBe('number');
    });

    it.each([-1, 100.01, 101, 1000, 'abc', '', null, true, NaN, 10.555])('rejects %j', async (discount) => {
      expect(props((await check(CreateProductVariantDto, { ...variant, discount })).errors)).toContain('discount');
    });
  });

  describe('stock (initial stock only)', () => {
    it.each([0, 1, 100, INT4_MAX, '7'])('accepts %j', async (stock) => {
      expect((await check(CreateProductVariantDto, { ...variant, stock })).errors).toHaveLength(0);
    });

    it('coerces a numeric string to an integer', async () => {
      expect((await check(CreateProductVariantDto, { ...variant, stock: '7' })).instance.stock).toBe(7);
    });

    it.each([-1, 1.5, 0.1, INT4_MAX + 1, 2 ** 40, 1e21, 'abc', '5.5', '', null, undefined, true, [5]])(
      'rejects %j',
      async (stock) => {
        expect(props((await check(CreateProductVariantDto, { ...variant, stock })).errors)).toContain('stock');
      },
    );
  });

  describe('color (optional)', () => {
    it('is optional: omitted, null and blank all validate; blank/null normalize to null', async () => {
      expect((await check(CreateProductVariantDto, variant)).errors).toHaveLength(0);
      expect((await check(CreateProductVariantDto, { ...variant, color: '   ' })).instance.color).toBeNull();
      expect((await check(CreateProductVariantDto, { ...variant, color: null })).errors).toHaveLength(0);
    });
    it('keeps a real color, trimmed, and rejects non-strings', async () => {
      expect((await check(CreateProductVariantDto, { ...variant, color: ' Red ' })).instance.color).toBe('Red');
      expect(props((await check(CreateProductVariantDto, { ...variant, color: 5 })).errors)).toContain('color');
    });
  });

  it('rejects unknown fields (storeId, productId, id)', async () => {
    expect(props((await check(CreateProductVariantDto, { ...variant, storeId: 's', productId: 'p', id: 'x' })).errors)).toEqual(
      expect.arrayContaining(['storeId', 'productId', 'id']),
    );
  });
});

describe('CreateProductDto', () => {
  it('accepts a valid product; description is optional', async () => {
    expect((await check(CreateProductDto, product)).errors).toHaveLength(0);
    expect((await check(CreateProductDto, { ...product, description: 'Nice' })).errors).toHaveLength(0);
  });

  it('description: omitted/null validate, blank normalizes to null, non-string rejected', async () => {
    expect((await check(CreateProductDto, { ...product, description: null })).errors).toHaveLength(0);
    expect((await check(CreateProductDto, { ...product, description: '   ' })).instance.description).toBeNull();
    expect((await check(CreateProductDto, { ...product, description: '  Hello ' })).instance.description).toBe('Hello');
    expect(props((await check(CreateProductDto, { ...product, description: 5 })).errors)).toContain('description');
  });

  it.each(['title', 'categoryId'])('rejects missing/null/blank %s', async (field) => {
    for (const value of [undefined, null, '', '   ', 5]) {
      expect(props((await check(CreateProductDto, { ...product, [field]: value })).errors)).toContain(field);
    }
  });

  it('trims the title', async () => {
    expect((await check(CreateProductDto, { ...product, title: '  Shirt  ' })).instance.title).toBe('Shirt');
  });

  it('requires at least one variant', async () => {
    for (const productVariants of [[], undefined, null, 'x', {}, 5]) {
      expect(props((await check(CreateProductDto, { ...product, productVariants })).errors)).toContain('productVariants');
    }
  });

  it('validates every nested variant (errors carry the array index)', async () => {
    const { errors } = await check(CreateProductDto, {
      ...product,
      productVariants: [variant, { ...variant, sku: 'SKU-2', price: 'abc' }, { ...variant, sku: 'SKU-3', stock: -1 }],
    });
    const paths = flatten(errors);
    expect(paths).toEqual(expect.arrayContaining(['productVariants.1.price', 'productVariants.2.stock']));
    expect(paths).not.toContain('productVariants.0.price');
  });

  it('rejects storeId and slug in the body (slug is generated, tenant comes from the route)', async () => {
    expect(props((await check(CreateProductDto, { ...product, storeId: 's', slug: 'x' })).errors)).toEqual(
      expect.arrayContaining(['storeId', 'slug']),
    );
  });
});

describe('UpdateProductDto — omitted vs null', () => {
  it('accepts an empty body and leaves everything undefined', async () => {
    const { instance, errors } = await check(UpdateProductDto, {});
    expect(errors).toHaveLength(0);
    expect(instance.name).toBeUndefined();
    expect(instance.description).toBeUndefined();
    expect(instance.categoryId).toBeUndefined();
  });

  it('rejects null and blank for name and categoryId', async () => {
    for (const field of ['name', 'categoryId']) {
      for (const value of [null, '', '   ']) {
        expect(props((await check(UpdateProductDto, { [field]: value })).errors)).toContain(field);
      }
    }
  });

  it('description: null or blank clears it; a value is trimmed', async () => {
    expect((await check(UpdateProductDto, { description: null })).instance.description).toBeNull();
    expect((await check(UpdateProductDto, { description: '  ' })).instance.description).toBeNull();
    expect((await check(UpdateProductDto, { description: ' x ' })).instance.description).toBe('x');
  });

  it('trims a valid name', async () => {
    expect((await check(UpdateProductDto, { name: ' New ' })).instance.name).toBe('New');
  });
});

describe('UpdateProductVariantDto — omitted vs null', () => {
  it('accepts an empty body', async () => {
    expect((await check(UpdateProductVariantDto, {})).errors).toHaveLength(0);
  });

  it('rejects null for every non-nullable field', async () => {
    for (const field of ['name', 'price', 'sku', 'discount', 'size', 'attributeValueIds']) {
      expect(props((await check(UpdateProductVariantDto, { [field]: null })).errors)).toContain(field);
    }
  });

  it('rejects blank name/sku/size', async () => {
    for (const field of ['name', 'sku', 'size']) {
      for (const value of ['', '   ']) {
        expect(props((await check(UpdateProductVariantDto, { [field]: value })).errors)).toContain(field);
      }
    }
  });

  it('color: null or blank clears it', async () => {
    expect((await check(UpdateProductVariantDto, { color: null })).errors).toHaveLength(0);
    expect((await check(UpdateProductVariantDto, { color: '  ' })).instance.color).toBeNull();
  });

  it('price obeys the same rules as create', async () => {
    expect((await check(UpdateProductVariantDto, { price: 19.99 })).errors).toHaveLength(0);
    for (const price of ['abc', -1, 10.999, 1e21, NaN, Infinity, true]) {
      expect(props((await check(UpdateProductVariantDto, { price })).errors)).toContain('price');
    }
  });

  it('discount contract is identical to create: number or numeric string, 0-100', async () => {
    for (const discount of [0, 10, '10', 100]) {
      const { instance, errors } = await check(UpdateProductVariantDto, { discount });
      expect(errors).toHaveLength(0);
      expect(typeof instance.discount).toBe('number');
    }
    for (const discount of [-1, 101, 'abc', 10.555]) {
      expect(props((await check(UpdateProductVariantDto, { discount })).errors)).toContain('discount');
    }
  });

  it('still rejects stock (no generic stock PATCH; the inventory ledger owns stock)', async () => {
    expect(props((await check(UpdateProductVariantDto, { stock: 5 })).errors)).toContain('stock');
  });
});

describe('GetProductsDto — pagination', () => {
  it('accepts valid paging and coerces query strings', async () => {
    const { instance, errors } = await check(GetProductsDto, { page: '2', limit: '100', search: ' shirt ', sortOrder: 'asc' });
    expect(errors).toHaveLength(0);
    expect(instance).toMatchObject({ page: 2, limit: 100, search: 'shirt', sortOrder: 'asc' });
  });

  it.each(['0', '-1', '-10', 'abc', '1.5', ''])('rejects page=%j', async (page) => {
    expect(props((await check(GetProductsDto, { page })).errors)).toContain('page');
  });

  it.each(['0', '-1', '101', '1000', 'abc', '2.5'])('rejects limit=%j', async (limit) => {
    expect(props((await check(GetProductsDto, { limit })).errors)).toContain('limit');
  });

  it('rejects an invalid sortOrder', async () => {
    expect(props((await check(GetProductsDto, { sortOrder: 'sideways' })).errors)).toContain('sortOrder');
  });
});
