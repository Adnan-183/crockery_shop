import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateProductMediaDto } from './create-product-media.dto';
import { UpdateProductMediaDto } from './update-product-media.dto';

const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };
const props = (errors: { property: string }[]) => errors.map((e) => e.property);

describe('CreateProductMediaDto', () => {
  const valid = { url: 'https://cdn.example.com/a.jpg' };

  it('accepts a valid payload with all optional fields', async () => {
    const dto = plainToInstance(CreateProductMediaDto, {
      ...valid,
      altText: 'Front',
      sortOrder: 2,
      isPrimary: true,
    });
    expect(await validate(dto, OPTIONS)).toHaveLength(0);
  });

  it('T. rejects storeId / productId / timestamps in the body', async () => {
    const dto = plainToInstance(CreateProductMediaDto, {
      ...valid,
      storeId: 'store-b',
      productId: 'prod-b',
      createdAt: '2020-01-01',
      updatedAt: '2020-01-01',
    });
    expect(props(await validate(dto, OPTIONS))).toEqual(
      expect.arrayContaining(['storeId', 'productId', 'createdAt', 'updatedAt']),
    );
  });

  it.each([
    ['not a url', 'not-a-url'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['data scheme', 'data:image/png;base64,AAAA'],
    ['file scheme', 'file:///etc/passwd'],
    ['ftp scheme', 'ftp://example.com/a.jpg'],
    ['embedded credentials', 'https://user:pass@example.com/a.jpg'],
    ['protocol missing', 'cdn.example.com/a.jpg'],
    ['empty', ''],
  ])('U. rejects an invalid URL (%s)', async (_label, url) => {
    const dto = plainToInstance(CreateProductMediaDto, { url });
    expect(props(await validate(dto, OPTIONS))).toContain('url');
  });

  it('U. rejects a missing url', async () => {
    const dto = plainToInstance(CreateProductMediaDto, {});
    expect(props(await validate(dto, OPTIONS))).toContain('url');
  });

  it('accepts http and https URLs and trims surrounding whitespace', async () => {
    for (const url of ['http://cdn.example.com/a.jpg', '  https://cdn.example.com/a.jpg  ']) {
      const dto = plainToInstance(CreateProductMediaDto, { url });
      expect(await validate(dto, OPTIONS)).toHaveLength(0);
    }
    expect(plainToInstance(CreateProductMediaDto, { url: '  https://a.example.com/x.jpg ' }).url).toBe(
      'https://a.example.com/x.jpg',
    );
  });

  it('trims altText', () => {
    expect(plainToInstance(CreateProductMediaDto, { ...valid, altText: '  Front view  ' }).altText).toBe(
      'Front view',
    );
  });

  it.each([-1, 1.5, '3'])('rejects invalid sortOrder %p', async (sortOrder) => {
    const dto = plainToInstance(CreateProductMediaDto, { ...valid, sortOrder });
    expect(props(await validate(dto, OPTIONS))).toContain('sortOrder');
  });

  it('rejects a non-boolean isPrimary', async () => {
    const dto = plainToInstance(CreateProductMediaDto, { ...valid, isPrimary: 'yes' });
    expect(props(await validate(dto, OPTIONS))).toContain('isPrimary');
  });
});

describe('UpdateProductMediaDto', () => {
  it('accepts a partial update and an empty body', async () => {
    for (const body of [{}, { sortOrder: 0 }, { isPrimary: true }, { altText: null }]) {
      const dto = plainToInstance(UpdateProductMediaDto, body);
      expect(await validate(dto, OPTIONS)).toHaveLength(0);
    }
  });

  it('T. rejects reassigning storeId or productId', async () => {
    const dto = plainToInstance(UpdateProductMediaDto, { storeId: 'store-b', productId: 'prod-b' });
    expect(props(await validate(dto, OPTIONS))).toEqual(
      expect.arrayContaining(['storeId', 'productId']),
    );
  });

  it('U. rejects an invalid replacement URL', async () => {
    const dto = plainToInstance(UpdateProductMediaDto, { url: 'javascript:alert(1)' });
    expect(props(await validate(dto, OPTIONS))).toContain('url');
  });

  it('rejects a negative sortOrder', async () => {
    const dto = plainToInstance(UpdateProductMediaDto, { sortOrder: -2 });
    expect(props(await validate(dto, OPTIONS))).toContain('sortOrder');
  });
});
