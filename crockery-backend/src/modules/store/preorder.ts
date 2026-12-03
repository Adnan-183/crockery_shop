/**
 * A store takes pre-bookings while its `preorderShipsFrom` date is still in the
 * future: orders are accepted now and delivered (and paid, COD) from that date.
 * Once the date passes the store sells normally, with nothing to switch off.
 */
export function activePreorderDate(
  settings: { preorderShipsFrom: Date | null } | null | undefined,
  now: Date = new Date(),
): Date | null {
  const date = settings?.preorderShipsFrom ?? null;
  return date && date.getTime() > now.getTime() ? date : null;
}
