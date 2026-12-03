import { OrderStatus } from '@prisma/client';
import {
  MERCHANT_STATUS_TARGETS,
  ORDER_STATUS_TRANSITIONS,
  canTransition,
  isCancellable,
} from './order-status';

const ALLOWED: Array<[OrderStatus, OrderStatus]> = [
  ['PENDING', 'CONFIRMED'],
  ['PENDING', 'CANCELLED'],
  ['PAID', 'PROCESSING'],
  ['CONFIRMED', 'PROCESSING'],
  ['CONFIRMED', 'CANCELLED'],
  ['PROCESSING', 'PACKED'],
  ['PROCESSING', 'CANCELLED'],
  ['PACKED', 'SHIPPED'],
  ['PACKED', 'CANCELLED'],
  ['SHIPPED', 'DELIVERED'],
];

describe('Order status lifecycle', () => {
  it('covers every OrderStatus enum value', () => {
    expect(Object.keys(ORDER_STATUS_TRANSITIONS).sort()).toEqual(
      Object.values(OrderStatus).sort(),
    );
  });

  it('allows exactly the documented transitions and nothing else', () => {
    const all = Object.values(OrderStatus);
    for (const from of all) {
      for (const to of all) {
        const expected = ALLOWED.some(([f, t]) => f === from && t === to);
        expect([from, to, canTransition(from, to)]).toEqual([from, to, expected]);
      }
    }
  });

  it.each([
    ['SHIPPED', 'PENDING'],
    ['DELIVERED', 'PROCESSING'],
    ['CANCELLED', 'CONFIRMED'],
    ['SHIPPED', 'CANCELLED'],
    ['DELIVERED', 'CANCELLED'],
    ['CONFIRMED', 'PENDING'],
    ['PENDING', 'SHIPPED'],
    ['PENDING', 'PAID'],
  ] as Array<[OrderStatus, OrderStatus]>)('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('AT. DELIVERED and CANCELLED are terminal', () => {
    expect(ORDER_STATUS_TRANSITIONS.DELIVERED).toEqual([]);
    expect(ORDER_STATUS_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it('never allows a same-status "transition" (handled as an explicit no-op)', () => {
    for (const status of Object.values(OrderStatus)) {
      expect(canTransition(status, status)).toBe(false);
    }
  });

  it('cancellation is pre-shipment only; a paid online order needs a refund first', () => {
    expect(Object.values(OrderStatus).filter(isCancellable).sort()).toEqual(
      ['CONFIRMED', 'PACKED', 'PENDING', 'PROCESSING'].sort(),
    );
  });

  it('merchants can never target PAID, PENDING or CANCELLED through the status endpoint', () => {
    expect(MERCHANT_STATUS_TARGETS).not.toContain('PAID');
    expect(MERCHANT_STATUS_TARGETS).not.toContain('PENDING');
    expect(MERCHANT_STATUS_TARGETS).not.toContain('CANCELLED');
  });
});
