const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

export function formatIst(date: Date, unavailable = 'Not available'): string {
  if (!Number.isFinite(date.getTime())) return unavailable;
  return `${dateFormat.format(date)}, ${timeFormat.format(date).toUpperCase()} IST`;
}
