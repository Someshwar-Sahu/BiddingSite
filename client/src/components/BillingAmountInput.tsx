import type {ComponentProps} from 'react';

export function BillingAmountInput({onValueChange,...props}:Omit<ComponentProps<'input'>,'type'|'onChange'|'onBlur'> & {
  onValueChange:(value:string)=>void;
}) {
  return <input {...props} type="text" inputMode="decimal" maxLength={17}
    onChange={event=>onValueChange(event.currentTarget.value)}
    onBlur={event=>{
      const value=event.currentTarget.value;
      const normalized=value.replace(/^0+(?=\d)/,'');
      if (normalized!==value) onValueChange(normalized);
    }}/>;
}
