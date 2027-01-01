import { addDays, spDate, spInstant } from '../time';
import type { SourceAdapter } from './types';
/** Calendário fictício para desenvolvimento. env.ts impede o uso em produção. */
export const demo: SourceAdapter = {
  origin: 'demo',
  async fetch() {
    const today = spDate();
    const number = 900_000 + Math.floor(+new Date(`${today}T00:00:00Z`) / 86_400_000) % 90_000;
    const date = addDays(today, 1);
    return { results: [], next: { number: number + 1, date, scheduledAt: spInstant(date, '20:00') },
      money: [{ number, collected: 36_000_000, quinaWinners: 18, quinaValue: 58_000, quadraWinners: 1_900, quadraValue: 790 }, { number: number + 1, estimated: 45_000_000, accumulated: 38_500_000.5 }] };
  },
};
