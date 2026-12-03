import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCategoryDto, GetCategoriesQueryDto, UpdateCategoryDto } from '.';

const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };
const props = (errors: { property: string }[]) => errors.map((e) => e.property);
const check = async <T extends object>(cls: new () => T, body: object) => {
  const instance = plainToInstance(cls, body);
  return { instance, errors: await validate(instance, OPTIONS) };
};

const validCreate = { name: 'Shirts', slug: 'shirts' };
const INT4_MAX = 2147483647;

describe('CreateCategoryDto', () => {
  it('accepts a minimal and a full valid payload', async () => {
    expect((await check(CreateCategoryDto, validCreate)).errors).toHaveLength(0);
    expect(
      (await check(CreateCategoryDto, {
        ...validCreate,
        description: 'Men shirts',
        imageUrl: 'https://cdn.example.com/a.png',
        parentId: 'parent-1',
        isActive: false,
        sortOrder: 3,
      })).errors,
    ).toHaveLength(0);
  });

  describe('name', () => {
    it.each(['', '   ', '\t\n '])('rejects blank name %j', async (name) => {
      expect(props((await check(CreateCategoryDto, { ...validCreate, name })).errors)).toContain('name');
    });

    it('rejects a missing, null or non-string name', async () => {
      for (const name of [undefined, null, 42, ['x']]) {
        expect(props((await check(CreateCategoryDto, { ...validCreate, name })).errors)).toContain('name');
      }
    });

    it('trims the name', async () => {
      expect((await check(CreateCategoryDto, { ...validCreate, name: '  Shirts  ' })).instance.name).toBe('Shirts');
    });
  });

  describe('slug', () => {
    it.each(['', '   ', 'Has Space', 'UPPER_case', '-lead', 'trail-', 'a--b', 'ünï'])('rejects invalid slug %j', async (slug) => {
      expect(props((await check(CreateCategoryDto, { ...validCreate, slug })).errors)).toContain('slug');
    });

    it('rejects a missing or null slug', async () => {
      for (const slug of [undefined, null]) {
        expect(props((await check(CreateCategoryDto, { name: 'x', slug })).errors)).toContain('slug');
      }
    });

    it('still trims + lower-cases a valid slug (existing behavior)', async () => {
      const { instance, errors } = await check(CreateCategoryDto, { ...validCreate, slug: '  Mens-Clothing ' });
      expect(errors).toHaveLength(0);
      expect(instance.slug).toBe('mens-clothing');
    });
  });

  describe('description', () => {
    it('keeps a valid description, trimmed', async () => {
      const { instance, errors } = await check(CreateCategoryDto, { ...validCreate, description: '  Nice shirts  ' });
      expect(errors).toHaveLength(0);
      expect(instance.description).toBe('Nice shirts');
    });

    it.each(['', '   ', '\n\t'])('normalizes blank description %j to null', async (description) => {
      const { instance, errors } = await check(CreateCategoryDto, { ...validCreate, description });
      expect(errors).toHaveLength(0);
      expect(instance.description).toBeNull();
    });

    it('accepts an omitted or null description and rejects non-strings', async () => {
      expect((await check(CreateCategoryDto, validCreate)).instance.description).toBeUndefined();
      expect((await check(CreateCategoryDto, { ...validCreate, description: null })).errors).toHaveLength(0);
      expect(props((await check(CreateCategoryDto, { ...validCreate, description: 5 })).errors)).toContain('description');
    });
  });

  describe('imageUrl', () => {
    it.each(['http://cdn.example.com/a.png', 'https://cdn.example.com/a.png', 'https://cdn.example.com:8443/a/b.png?x=1'])(
      'accepts %s',
      async (imageUrl) => {
        expect((await check(CreateCategoryDto, { ...validCreate, imageUrl })).errors).toHaveLength(0);
      },
    );

    it('trims surrounding whitespace before validating', async () => {
      const { instance, errors } = await check(CreateCategoryDto, { ...validCreate, imageUrl: '  https://cdn.example.com/a.png  ' });
      expect(errors).toHaveLength(0);
      expect(instance.imageUrl).toBe('https://cdn.example.com/a.png');
    });

    it.each([
      ['javascript:', 'javascript:alert(1)'],
      ['data:', 'data:image/png;base64,AAAA'],
      ['file:', 'file:///etc/passwd'],
      ['ftp:', 'ftp://example.com/a.png'],
      ['embedded credentials', 'https://user:pass@example.com/a.png'],
      ['malformed', 'not a url'],
      ['missing protocol', 'cdn.example.com/a.png'],
      ['protocol only', 'https://'],
    ])('rejects %s', async (_label, imageUrl) => {
      expect(props((await check(CreateCategoryDto, { ...validCreate, imageUrl })).errors)).toContain('imageUrl');
    });

    it('rejects an oversized URL (> 2048 chars) but accepts one at the limit', async () => {
      const base = 'https://example.com/';
      const tooLong = base + 'a'.repeat(2048 - base.length + 1);
      const atLimit = base + 'a'.repeat(2048 - base.length);

      expect(tooLong).toHaveLength(2049);
      expect(atLimit).toHaveLength(2048);
      expect(props((await check(CreateCategoryDto, { ...validCreate, imageUrl: tooLong })).errors)).toContain('imageUrl');
      expect((await check(CreateCategoryDto, { ...validCreate, imageUrl: atLimit })).errors).toHaveLength(0);
    });

    it.each(['', '   '])('normalizes blank imageUrl %j to null instead of storing it', async (imageUrl) => {
      const { instance, errors } = await check(CreateCategoryDto, { ...validCreate, imageUrl });
      expect(errors).toHaveLength(0);
      expect(instance.imageUrl).toBeNull();
    });

    it('rejects a non-string imageUrl', async () => {
      expect(props((await check(CreateCategoryDto, { ...validCreate, imageUrl: 123 })).errors)).toContain('imageUrl');
    });
  });

  describe('sortOrder', () => {
    it.each([0, 1, 100, INT4_MAX])('accepts %d', async (sortOrder) => {
      expect((await check(CreateCategoryDto, { ...validCreate, sortOrder })).errors).toHaveLength(0);
    });

    it.each([1.5, 0.1, -1, INT4_MAX + 1, 2 ** 40, Number.MAX_SAFE_INTEGER, 1e21, 'abc', true, [1], {}])(
      'rejects %j',
      async (sortOrder) => {
        expect(props((await check(CreateCategoryDto, { ...validCreate, sortOrder })).errors)).toContain('sortOrder');
      },
    );

    it('rejects an explicit null (it must not silently become 0)', async () => {
      expect(props((await check(CreateCategoryDto, { ...validCreate, sortOrder: null })).errors)).toContain('sortOrder');
    });

    it('rejects a blank string', async () => {
      expect(props((await check(CreateCategoryDto, { ...validCreate, sortOrder: '' })).errors)).toContain('sortOrder');
    });

    it('rejects numeric strings outside the integer range and accepts in-range ones (existing coercion kept)', async () => {
      expect(props((await check(CreateCategoryDto, { ...validCreate, sortOrder: '2147483648' })).errors)).toContain('sortOrder');
      const ok = await check(CreateCategoryDto, { ...validCreate, sortOrder: '7' });
      expect(ok.errors).toHaveLength(0);
      expect(ok.instance.sortOrder).toBe(7);
    });
  });

  it('rejects a blank parentId (it used to reach Postgres as an FK violation)', async () => {
    for (const parentId of ['', '   ']) {
      expect(props((await check(CreateCategoryDto, { ...validCreate, parentId })).errors)).toContain('parentId');
    }
  });

  it('rejects storeId and other unknown fields', async () => {
    expect(props((await check(CreateCategoryDto, { ...validCreate, storeId: 'store-b' })).errors)).toContain('storeId');
  });

  it('rejects an explicit null isActive', async () => {
    expect(props((await check(CreateCategoryDto, { ...validCreate, isActive: null })).errors)).toContain('isActive');
  });
});

describe('UpdateCategoryDto - PATCH semantics', () => {
  it('accepts an empty body (everything omitted)', async () => {
    const { instance, errors } = await check(UpdateCategoryDto, {});
    expect(errors).toHaveLength(0);
    for (const key of ['name', 'slug', 'description', 'imageUrl', 'parentId', 'isActive', 'sortOrder']) {
      expect((instance as any)[key]).toBeUndefined();
    }
  });

  it('omitted fields stay undefined — they are never turned into null', async () => {
    const { instance } = await check(UpdateCategoryDto, { sortOrder: 4 });
    expect(instance.name).toBeUndefined();
    expect(instance.description).toBeUndefined();
    expect(instance.imageUrl).toBeUndefined();
    expect(instance.parentId).toBeUndefined();
  });

  it.each(['', '   ', '\t'])('rejects blank name %j', async (name) => {
    expect(props((await check(UpdateCategoryDto, { name })).errors)).toContain('name');
  });

  it('rejects null for the non-nullable fields name, slug, isActive and sortOrder', async () => {
    for (const field of ['name', 'slug', 'isActive', 'sortOrder']) {
      expect(props((await check(UpdateCategoryDto, { [field]: null })).errors)).toContain(field);
    }
  });

  it('trims a valid name', async () => {
    expect((await check(UpdateCategoryDto, { name: '  New name ' })).instance.name).toBe('New name');
  });

  it.each(['', '   ', 'Bad Slug!', 'a--b'])('rejects invalid/blank slug %j', async (slug) => {
    expect(props((await check(UpdateCategoryDto, { slug })).errors)).toContain('slug');
  });

  it('keeps the existing slug format rules and lower-casing', async () => {
    const { instance, errors } = await check(UpdateCategoryDto, { slug: ' New-Slug ' });
    expect(errors).toHaveLength(0);
    expect(instance.slug).toBe('new-slug');
  });

  it('valid description is kept trimmed; blank or null clears it', async () => {
    expect((await check(UpdateCategoryDto, { description: '  Hello ' })).instance.description).toBe('Hello');
    expect((await check(UpdateCategoryDto, { description: '   ' })).instance.description).toBeNull();
    expect((await check(UpdateCategoryDto, { description: null })).instance.description).toBeNull();
  });

  it('imageUrl null and blank clear it; valid http(s) is accepted', async () => {
    expect((await check(UpdateCategoryDto, { imageUrl: null })).instance.imageUrl).toBeNull();
    expect((await check(UpdateCategoryDto, { imageUrl: '  ' })).instance.imageUrl).toBeNull();
    for (const imageUrl of ['http://a.example.com/x.png', 'https://a.example.com/x.png']) {
      expect((await check(UpdateCategoryDto, { imageUrl })).errors).toHaveLength(0);
    }
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'ftp://example.com/a.png',
    'https://user:pw@example.com/a.png',
    'not a url',
    'https://example.com/' + 'a'.repeat(2100),
  ])('rejects unsafe/invalid imageUrl %#', async (imageUrl) => {
    expect(props((await check(UpdateCategoryDto, { imageUrl })).errors)).toContain('imageUrl');
  });

  it('bounds sortOrder to the PostgreSQL int range and rejects decimals', async () => {
    expect((await check(UpdateCategoryDto, { sortOrder: INT4_MAX })).errors).toHaveLength(0);
    for (const sortOrder of [INT4_MAX + 1, 2 ** 53, -1, 2.5]) {
      expect(props((await check(UpdateCategoryDto, { sortOrder })).errors)).toContain('sortOrder');
    }
  });

  it('parentId: null (make root) is allowed; blank string is rejected', async () => {
    expect((await check(UpdateCategoryDto, { parentId: null })).errors).toHaveLength(0);
    expect(props((await check(UpdateCategoryDto, { parentId: '  ' })).errors)).toContain('parentId');
  });

  it('rejects storeId and timestamps', async () => {
    expect(props((await check(UpdateCategoryDto, { storeId: 's', createdAt: 'x' })).errors)).toEqual(
      expect.arrayContaining(['storeId', 'createdAt']),
    );
  });
});

describe('GetCategoriesQueryDto - pagination bounds', () => {
  it('accepts limits up to 100 and coerces query strings', async () => {
    const { instance, errors } = await check(GetCategoriesQueryDto, { page: '2', limit: '100' });
    expect(errors).toHaveLength(0);
    expect(instance).toMatchObject({ page: 2, limit: 100 });
  });

  it.each(['101', '1000', '100000'])('rejects limit %s with a 400-level validation error', async (limit) => {
    const { errors } = await check(GetCategoriesQueryDto, { limit });
    expect(props(errors)).toContain('limit');
    expect(JSON.stringify(errors)).toContain('limit must not be greater than 100');
  });

  it('still rejects limit 0, negatives and non-numbers', async () => {
    for (const limit of ['0', '-5', 'abc']) {
      expect(props((await check(GetCategoriesQueryDto, { limit })).errors)).toContain('limit');
    }
  });

  it('keeps the existing filters working', async () => {
    const { instance, errors } = await check(GetCategoriesQueryDto, { search: ' shirts ', isActive: 'false', parentId: 'p1' });
    expect(errors).toHaveLength(0);
    expect(instance).toMatchObject({ search: 'shirts', isActive: false, parentId: 'p1' });
  });
});
