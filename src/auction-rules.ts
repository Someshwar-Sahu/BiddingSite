export type AuctionType = 'reverse' | 'forward';

export function auctionLabel(type:AuctionType) {
  return auctionRules(type).rankPrefix==='H'?'Sale':'Purchase';
}

export function auctionRules(type: AuctionType) {
  if (type !== 'reverse' && type !== 'forward') throw new Error('Unknown auction type');
  const purchase = type === 'reverse';
  // A negative comparison always puts the better offer first.
  const compare = (a: number, b: number) => purchase ? a - b : b - a;
  return {
    compare,
    meetsLimit: (amount: number, limit: number) => compare(amount, limit) <= 0,
    rankPrefix: purchase ? 'L' : 'H',
    bound: purchase ? 'maximum' : 'minimum',
    nextLimit: (best: number, step: number) => decimalSum(best, purchase ? -step : step),
  } as const;
}

// Align the inputs' decimal digits before adding. For example 0.3 - 0.1
// must allow 0.2 without rounding all prices to a fixed currency precision.
function decimalParts(value: number) {
  const [digits, exp = '0'] = value.toString().split('e');
  const [whole, fraction = ''] = digits.split('.');
  return {integer: BigInt(whole + fraction), power: Number(exp) - fraction.length};
}

export function decimalSum(a: number, b: number): number {
  if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) return a + b;
  const x = decimalParts(a), y = decimalParts(b);
  const power = Math.min(x.power, y.power);
  const align = (n: typeof x) => n.integer * 10n ** BigInt(n.power - power);
  return Number(`${align(x) + align(y)}e${power}`);
}

export function decimalProduct(a: number, b: number): number {
  if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) return a * b;
  const x = decimalParts(a), y = decimalParts(b);
  return Number(`${x.integer * y.integer}e${x.power + y.power}`);
}
