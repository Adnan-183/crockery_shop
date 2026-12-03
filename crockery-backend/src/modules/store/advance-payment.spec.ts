import { Prisma } from '@prisma/client';
import { activeAdvancePayment, advanceAmount, parseAdvanceAccounts } from './advance-payment';

const bank = { method: 'BANK_TRANSFER', accountTitle: ' Basant Kites ', accountNumber: ' PK36SCBL0000001123456702 ', bankName: 'Meezan' };

describe('advance payment helpers', () => {
  it('parses accounts defensively, dropping malformed entries', () => {
    expect(parseAdvanceAccounts([bank, { method: 'PAYPAL', accountTitle: 'x', accountNumber: 'y' }, { method: 'JAZZCASH', accountTitle: '', accountNumber: '0300' }, 'junk', null])).toEqual([
      { method: 'BANK_TRANSFER', accountTitle: 'Basant Kites', accountNumber: 'PK36SCBL0000001123456702', bankName: 'Meezan' },
    ]);
    expect(parseAdvanceAccounts(null)).toEqual([]);
    expect(parseAdvanceAccounts({ method: 'BANK_TRANSFER' } as any)).toEqual([]);
  });

  it('is active only with a valid percent and at least one usable account', () => {
    expect(activeAdvancePayment({ advancePaymentPercent: 20, advancePaymentAccounts: [bank] })?.percent).toBe(20);
    expect(activeAdvancePayment({ advancePaymentPercent: 20, advancePaymentAccounts: [] })).toBeNull();
    expect(activeAdvancePayment({ advancePaymentPercent: null, advancePaymentAccounts: [bank] })).toBeNull();
    expect(activeAdvancePayment({ advancePaymentPercent: 0, advancePaymentAccounts: [bank] })).toBeNull();
    expect(activeAdvancePayment({ advancePaymentPercent: 101, advancePaymentAccounts: [bank] })).toBeNull();
    expect(activeAdvancePayment(null)).toBeNull();
  });

  it('rounds the advance half-up to 2 dp', () => {
    expect(advanceAmount(new Prisma.Decimal('3825.00'), 20).toFixed(2)).toBe('765.00');
    expect(advanceAmount(new Prisma.Decimal('99.99'), 15).toFixed(2)).toBe('15.00');
    expect(advanceAmount(new Prisma.Decimal('10.05'), 50).toFixed(2)).toBe('5.03');
  });
});
