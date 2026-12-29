export const TZ = 'America/Sao_Paulo';
const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const wall = (d: Date) => Object.fromEntries(parts.formatToParts(d).map((p) => [p.type, p.value]));

/** Data local de São Paulo em AAAA-MM-DD. */
export const spDate = (d = new Date()) => { const w = wall(d); return `${w.year}-${w.month}-${w.day}`; };
export const spTime = (d: Date) => { const w = wall(d); return `${w.hour}:${w.minute}`; };

/** Converte data e hora de São Paulo para um instante. */
export function spInstant(date: string, time = '00:00'): Date {
  const guess = new Date(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  if (Number.isNaN(+guess)) throw new RangeError('data inválida');
  const offset = (at: Date) => { const w = wall(at); return +new Date(`${w.year}-${w.month}-${w.day}T${w.hour}:${w.minute}:${w.second}Z`) - Math.floor(+at / 1000) * 1000; };
  const first = new Date(+guess - offset(guess));
  return new Date(+guess - offset(first));
}
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const isIsoDate = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(+new Date(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
export const brDate = (iso: string) => iso.split('-').reverse().join('/');
