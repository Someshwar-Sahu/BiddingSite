const indiaOffset=330*60000;
const display=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'medium'});

function storedTime(value?:string|null) {
  if (!value) return NaN;
  const normalized=value.includes(' ')?value.replace(' ','T'):value;
  return Date.parse(/[Zz]$|[+-]\d{2}:\d{2}$/.test(normalized)?normalized:normalized+'Z');
}

export function tenderStartInput(value?:string|null) {
  const instant=storedTime(value);
  return Number.isFinite(instant)?new Date(instant+indiaOffset).toISOString().slice(0,-1):'';
}

export function tenderTimeLabel(value?:string|null) {
  const instant=storedTime(value);
  return Number.isFinite(instant)?display.format(instant)+' IST':'Schedule unavailable';
}

export function tenderStartIso(input:string) {
  return input?input+'+05:30':undefined;
}
