import type { ComponentProps } from 'react';
import { normalizeNumberOnBlur } from '../types/procurement-numbers';

type Props = Omit<ComponentProps<'input'>, 'type' | 'onChange' | 'onBlur'> & {
  onValueChange: (value: string) => void;
};

export function ProcurementNumberInput({ onValueChange, ...props }: Props) {
  return <input {...props} type="number"
    onChange={event => onValueChange(event.currentTarget.value)}
    onBlur={event => {
      const value = event.currentTarget.value;
      const normalized = normalizeNumberOnBlur(value);
      if (normalized !== value) onValueChange(normalized);
    }}
  />;
};
