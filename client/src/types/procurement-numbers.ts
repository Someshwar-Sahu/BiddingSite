import type { Lot } from './procurement';

export type NumericDraft = number | string;
type NumericLotFields = 'quantity' | 'reserve_price' | 'start_price' | 'bid_decrement';
export type LotDraft = Omit<Lot, NumericLotFields> & {
  quantity: NumericDraft;
  reserve_price: NumericDraft;
  start_price?: NumericDraft;
  bid_decrement?: NumericDraft;
};

export function procurementNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string' || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return NaN;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

export function normalizeNumberOnBlur(value: string): string {
  if (!Number.isFinite(procurementNumber(value))) return value;
  return value.replace(/^(-?)0+(?=\d)/, '$1');
}

export function lotInputError(lot: LotDraft, index: number, requireCeiling = false): string | undefined {
  const field = (label: string) => `Lot ${index + 1}: enter a positive ${label}.`;
  if (!(procurementNumber(lot.quantity) > 0)) return field('quantity');
  if (!(procurementNumber(lot.reserve_price) > 0)) return field('reserve price');
  if (lot.start_price !== undefined && lot.start_price !== '' || requireCeiling) {
    const ceiling = procurementNumber(lot.start_price);
    if (!(ceiling > 0)) return field('starting ceiling');
    if (ceiling < procurementNumber(lot.reserve_price)) return `Lot ${index + 1}: starting ceiling cannot be lower than reserve price.`;
  }
  if (!(procurementNumber(lot.bid_decrement) > 0)) return field('bid decrement');
  return undefined;
}

export function lotPayload(lot: LotDraft): Lot {
  return {
    ...lot,
    quantity: procurementNumber(lot.quantity),
    reserve_price: procurementNumber(lot.reserve_price),
    start_price: lot.start_price === '' || lot.start_price === undefined ? undefined : procurementNumber(lot.start_price),
    bid_decrement: procurementNumber(lot.bid_decrement),
  };
}
