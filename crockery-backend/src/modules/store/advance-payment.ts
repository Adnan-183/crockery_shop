import { AdvancePaymentMethod, Prisma } from '@prisma/client';

/** One account customers can transfer an advance (deposit) to. */
export interface AdvancePaymentAccount {
  method: AdvancePaymentMethod;
  accountTitle: string;
  accountNumber: string;
  bankName: string | null;
}

const METHODS = new Set<string>(Object.values(AdvancePaymentMethod));

/** Reads the stored JSON defensively: malformed entries are dropped, never trusted. */
export function parseAdvanceAccounts(raw: Prisma.JsonValue | null | undefined): AdvancePaymentAccount[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return [];
    const { method, accountTitle, accountNumber, bankName } = entry as Record<string, unknown>;
    if (typeof method !== 'string' || !METHODS.has(method)) return [];
    if (typeof accountTitle !== 'string' || typeof accountNumber !== 'string') return [];
    if (!accountTitle.trim() || !accountNumber.trim()) return [];
    return [
      {
        method: method as AdvancePaymentMethod,
        accountTitle: accountTitle.trim(),
        accountNumber: accountNumber.trim(),
        bankName: typeof bankName === 'string' && bankName.trim() ? bankName.trim() : null,
      },
    ];
  });
}

/**
 * The store's advance-payment requirement, or null when it takes none. A percent
 * without at least one usable account is treated as off, so checkout never asks
 * for a transfer the customer has nowhere to send.
 */
export function activeAdvancePayment(
  settings: { advancePaymentPercent: number | null; advancePaymentAccounts: Prisma.JsonValue | null } | null | undefined,
): { percent: number; accounts: AdvancePaymentAccount[] } | null {
  const percent = settings?.advancePaymentPercent ?? null;
  if (percent === null || !Number.isInteger(percent) || percent < 1 || percent > 100) return null;
  const accounts = parseAdvanceAccounts(settings?.advancePaymentAccounts);
  return accounts.length > 0 ? { percent, accounts } : null;
}

/** percent of total, rounded half-up to 2 dp (the same rounding as every other checkout amount). */
export function advanceAmount(total: Prisma.Decimal, percent: number): Prisma.Decimal {
  return total.mul(percent).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
