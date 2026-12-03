import { readFileSync } from 'fs';
import { join } from 'path';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCategoryDto } from '../../modules/category/dto';
import { CreateProductMediaDto, MEDIA_URL_OPTIONS } from '../../modules/product-media/dto';
import { HTTP_URL_OPTIONS, MAX_PAGE_SIZE, POSTGRES_INT_MAX } from '.';

describe('shared validation constants', () => {
  it('POSTGRES_INT_MAX is exactly the int4 maximum', () => {
    expect(POSTGRES_INT_MAX).toBe(2 ** 31 - 1);
  });

  it('the Category sortOrder column really is a 32-bit Int (bound must change with the column)', () => {
    const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    const category = schema.match(/model Category \{[\s\S]*?\n\}/)![0];
    expect(category).toMatch(/sortOrder\s+Int\b/);
    expect(category).not.toMatch(/sortOrder\s+BigInt/);
  });

  it('page size cap is 100', () => {
    expect(MAX_PAGE_SIZE).toBe(100);
  });

  it('ProductMedia and Category share one URL rule set', () => {
    expect(MEDIA_URL_OPTIONS).toBe(HTTP_URL_OPTIONS);
    expect(HTTP_URL_OPTIONS).toEqual({ protocols: ['http', 'https'], require_protocol: true, disallow_auth: true });
  });

  it('Category imageUrl and ProductMedia url accept/reject exactly the same URLs', async () => {
    const urls = [
      'http://cdn.example.com/a.png',
      'https://cdn.example.com/a.png',
      'https://cdn.example.com:8443/a?b=1',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'file:///etc/passwd',
      'ftp://example.com/a.png',
      'https://user:pw@example.com/a.png',
      'not a url',
      'cdn.example.com/a.png',
      'https://example.com/' + 'a'.repeat(2100),
    ];
    const opts = { whitelist: true, forbidNonWhitelisted: true };

    for (const url of urls) {
      const category = await validate(plainToInstance(CreateCategoryDto, { name: 'n', slug: 's', imageUrl: url }), opts);
      const media = await validate(plainToInstance(CreateProductMediaDto, { url }), opts);
      expect([url, category.length === 0]).toEqual([url, media.length === 0]);
    }
  });
});
