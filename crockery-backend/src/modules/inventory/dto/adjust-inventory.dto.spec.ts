import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AdjustInventoryDto } from './adjust-inventory.dto';

const OPTIONS = { whitelist: true, forbidNonWhitelisted: true };

describe('AdjustInventoryDto', () => {
  it('accepts positive and negative integer deltas', async () => {
    for (const quantity of [10, -5]) {
      const dto = plainToInstance(AdjustInventoryDto, { quantity, reason: 'ok' });
      expect(await validate(dto, OPTIONS)).toHaveLength(0);
    }
  });

  it('rejects a zero delta', async () => {
    const dto = plainToInstance(AdjustInventoryDto, { quantity: 0 });
    const errors = await validate(dto, OPTIONS);
    expect(errors.some((e) => e.property === 'quantity')).toBe(true);
  });

  it('rejects fractional quantities', async () => {
    const dto = plainToInstance(AdjustInventoryDto, { quantity: 1.5 });
    const errors = await validate(dto, OPTIONS);
    expect(errors.some((e) => e.property === 'quantity')).toBe(true);
  });

  it('rejects a spoofed storeId or absolute final quantity in the body', async () => {
    const dto = plainToInstance(AdjustInventoryDto, {
      quantity: 5,
      storeId: 'store-b',
      newQuantity: 999,
    });
    const errors = await validate(dto, OPTIONS);
    expect(errors.some((e) => e.property === 'storeId')).toBe(true);
    expect(errors.some((e) => e.property === 'newQuantity')).toBe(true);
  });
});
