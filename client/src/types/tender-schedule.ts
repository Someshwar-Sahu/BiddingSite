const indiaOffset = 330 * 60_000;
const indiaDate = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const indiaTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

function storedTime(value?: string | null) {
  if (!value) return NaN;
  const normalized = value.replace(' ', 'T');
  // SQLite CURRENT_TIMESTAMP and legacy auction schedule strings are stored in UTC.
  return Date.parse(/[Zz]$|[+-]\d{2}:\d{2}$/.test(normalized) ? normalized : normalized + 'Z');
}

export function tenderStartInput(value?: string | null) {
  const instant = storedTime(value);
  return Number.isFinite(instant) ? new Date(instant + indiaOffset).toISOString().slice(0, -1) : '';
}

export function tenderStartIso(input: string) {
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2})(\.\d{1,3})?)?$/.exec(input);
  if (!parts) return undefined;
  const [, day, time, seconds = '00', fraction = ''] = parts;
  const wall = Date.parse(`${day}T${time}:${seconds}${fraction}Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 19) !== `${day}T${time}:${seconds}`) return undefined;
  return new Date(wall - indiaOffset).toISOString();
}

export function tenderDateLabel(value?: string | null) {
  const instant = storedTime(value);
  return Number.isFinite(instant) ? indiaDate.format(instant) : 'Date unavailable';
}

export function tenderTimeLabel(value?: string | null) {
  const instant = storedTime(value);
  return Number.isFinite(instant) ? `${indiaDate.format(instant)}, ${indiaTime.format(instant).toUpperCase()} IST` : 'Schedule unavailable';
}
