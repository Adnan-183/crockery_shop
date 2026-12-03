import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { StoreOrderService } from './store-order.service';

const make = (found: { advancePaymentStatus: string | null } | null, updated = 1) => {
  const prisma = {
    order: {
      findFirst: jest.fn().mockResolvedValue(found),
      updateMany: jest.fn().mockResolvedValue({ count: updated }),
    },
  };
  const service = new StoreOrderService(prisma as any, {} as any);
  jest.spyOn(service as any, 'loadDetail').mockResolvedValue({ id: 'o1' });
  return { prisma, service };
};

describe('StoreOrderService.reviewAdvancePayment', () => {
  it('verifies a submitted advance, conditional on it still being SUBMITTED in this store', async () => {
    const { prisma, service } = make({ advancePaymentStatus: 'SUBMITTED' });
    const res = await service.reviewAdvancePayment('store-a', 'o1', { decision: 'VERIFIED' });
    expect(prisma.order.findFirst).toHaveBeenCalledWith({ where: { id: 'o1', storeId: 'store-a' }, select: { advancePaymentStatus: true } });
    const call = prisma.order.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'o1', storeId: 'store-a', advancePaymentStatus: 'SUBMITTED' });
    expect(call.data).toMatchObject({ advancePaymentStatus: 'VERIFIED', advancePaymentReviewNote: null });
    expect(call.data.advancePaymentReviewedAt).toBeInstanceOf(Date);
    expect(res.message).toBe('Advance payment verified');
  });

  it('records the note when rejecting', async () => {
    const { prisma, service } = make({ advancePaymentStatus: 'SUBMITTED' });
    await service.reviewAdvancePayment('store-a', 'o1', { decision: 'REJECTED', note: 'No such transaction' });
    expect(prisma.order.updateMany.mock.calls[0][0].data).toMatchObject({ advancePaymentStatus: 'REJECTED', advancePaymentReviewNote: 'No such transaction' });
  });

  it('404s for another store, 400s without an advance, 409s once already reviewed or raced', async () => {
    await expect(make(null).service.reviewAdvancePayment('store-a', 'o1', { decision: 'VERIFIED' })).rejects.toThrow(NotFoundException);
    await expect(make({ advancePaymentStatus: null }).service.reviewAdvancePayment('store-a', 'o1', { decision: 'VERIFIED' })).rejects.toThrow(BadRequestException);
    await expect(make({ advancePaymentStatus: 'VERIFIED' }).service.reviewAdvancePayment('store-a', 'o1', { decision: 'REJECTED' })).rejects.toThrow(ConflictException);
    await expect(make({ advancePaymentStatus: 'SUBMITTED' }, 0).service.reviewAdvancePayment('store-a', 'o1', { decision: 'VERIFIED' })).rejects.toThrow('reviewed by another request');
  });
});
