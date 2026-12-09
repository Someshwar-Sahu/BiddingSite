export const MAX_PAISE = Number.MAX_SAFE_INTEGER;

const indianInteger = new Intl.NumberFormat('en-IN');

export function requirePaise(value: unknown, { positive = false }: { positive?: boolean } = {}): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < (positive ? 1 : 0)) {
    throw new RangeError(positive ? 'Enter a positive amount in whole paise.' : 'Enter a nonnegative amount in whole paise.');
  }
  return value === 0 ? 0 : value;
}

/** Accept an ungrouped decimal rupee string with at most two decimal places. */
export function parseRupees(value: unknown, options?: { positive?: boolean }): number {
  if (typeof value !== 'string') throw new TypeError('Enter the rupee amount as text.');
  const match = /^(\d{1,14})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new RangeError('Enter a rupee amount with at most two decimal places.');

  const [, whole, fraction = ''] = match;
  const paise = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (paise > BigInt(MAX_PAISE)) throw new RangeError('The amount exceeds the supported paise range.');
  return requirePaise(Number(paise), options);
}

export function formatPaise(value: unknown): string {
  const paise = BigInt(requirePaise(value));
  return `₹${indianInteger.format(paise / 100n)}.${String(paise % 100n).padStart(2, '0')}`;
}
