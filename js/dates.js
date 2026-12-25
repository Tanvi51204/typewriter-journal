// Days are "YYYY-MM-DD" strings in the writer's own time zone.

const pad = (n) => String(n).padStart(2, '0');

export function dayOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toDate(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isDay(value) {
  return typeof value === 'string'
    && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)
    && dayOf(toDate(value)) === value;
}

const format = (options) => (day) => new Intl.DateTimeFormat(undefined, options).format(toDate(day));

export const longDate = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const shortDate = format({ weekday: 'short', day: 'numeric', month: 'short' });
export const monthName = format({ month: 'long', year: 'numeric' });
