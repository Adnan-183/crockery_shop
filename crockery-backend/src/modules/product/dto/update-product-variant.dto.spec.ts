import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateProductVariantDto } from './update-product-varient.dto';

describe('UpdateProductVariantDto - stock is no longer directly editable', () => {
  it('rejects a stock field, matching the global whitelist/forbidNonWhitelisted config', async () => {
    const dto = plainToInstance(UpdateProductVariantDto, { name: 'X', stock: 9999 });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.some((e) => e.property === 'stock')).toBe(true);
  });
});
