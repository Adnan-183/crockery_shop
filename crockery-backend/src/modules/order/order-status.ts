import { OrderStatus } from '@prisma/client';

/**
 * Merchant-driven Order lifecycle.
 *
 *   PENDING -> CONFIRMED -> PROCESSING -> PACKED -> SHIPPED -> DELIVERED
 *
 * Cancellation is allowed only before the goods leave the store
 * (PENDING, CONFIRMED, PROCESSING, PACKED) and always restores inventory.
 *
 * PAID is a legacy online-payment status (Stripe flow). A PAID Order can move
 * into fulfilment, but cannot be cancelled here because that needs a refund.
 *
 * DELIVERED and CANCELLED are terminal. Nothing moves backwards. Returns are
 * not modelled yet (no RETURNED status).
 */
export const ORDER_STATUS_TRANSITIONS: Readonly<
  Record<OrderStatus, readonly OrderStatus[]>
> = {
  [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.PAID]: [OrderStatus.PROCESSING],
  [OrderStatus.CONFIRMED]: [OrderStatus.PROCESSING, OrderStatus.CANCELLED],
  [OrderStatus.PROCESSING]: [OrderStatus.PACKED, OrderStatus.CANCELLED],
  [OrderStatus.PACKED]: [OrderStatus.SHIPPED, OrderStatus.CANCELLED],
  [OrderStatus.SHIPPED]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [],
  [OrderStatus.CANCELLED]: [],
};

/** Statuses a merchant may set through PATCH .../status (cancel has its own route). */
export const MERCHANT_STATUS_TARGETS = [
  OrderStatus.CONFIRMED,
  OrderStatus.PROCESSING,
  OrderStatus.PACKED,
  OrderStatus.SHIPPED,
  OrderStatus.DELIVERED,
] as const;

export type MerchantStatusTarget = (typeof MERCHANT_STATUS_TARGETS)[number];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_STATUS_TRANSITIONS[from].includes(to);
}

export function isCancellable(status: OrderStatus): boolean {
  return canTransition(status, OrderStatus.CANCELLED);
}
