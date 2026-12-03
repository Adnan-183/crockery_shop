import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateProductDto } from './create-product.dto';

const VALIDATOR_OPTIONS = { whitelist: true, forbidNonWhitelisted: true };

describe('CreateProductDto - tenant spoofing', () => {
  it('rejects a storeId supplied in the request body, matching the global ValidationPipe config', async () => {
    const dto = plainToInstance(CreateProductDto, {
      title: 'iPhone 13',
      categoryId: 'cat-1',
      storeId: 'store-attacker-controls',
      productVariants: [
        { name: 'Red', price: 100, sku: 'SKU-1', size: 'M', stock: 5 },
      ],
    });

    const errors = await validate(dto, VALIDATOR_OPTIONS);
    expect(errors.some((e) => e.property === 'storeId')).toBe(true);
  });

  it('rejects createdAt/updatedAt supplied in the request body', async () => {
    const dto = plainToInstance(CreateProductDto, {
      title: 'iPhone 13',
      categoryId: 'cat-1',
      createdAt: '2020-01-01',
      updatedAt: '2020-01-01',
      productVariants: [
        { name: 'Red', price: 100, sku: 'SKU-1', size: 'M', stock: 5 },
      ],
    });

    const errors = await validate(dto, VALIDATOR_OPTIONS);
    expect(errors.some((e) => e.property === 'createdAt')).toBe(true);
    expect(errors.some((e) => e.property === 'updatedAt')).toBe(true);
  });
});
