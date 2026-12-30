import { randomUUID } from 'node:crypto';
import { connectEmbedded, connectPg, setDb, type Db } from '../../src/lib/db';
import { COUNTS } from '../../src/lib/numbers';
import { addDays, spDate, spInstant } from '../../src/lib/time';

export const ORIGIN = 'https://gatosena.test';
let template: { clone(): Promise<Db> } | undefined, admin: Db | undefined, last: Db | undefined;
/**
 * Entrega um banco novo a cada teste. Com TEST_DATABASE_URL, cria bancos em um Postgres real
 * a partir do modelo daquele endereço, que já deve ter as migrações aplicadas.
 */
export async function freshDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (url) {
    const at = (name: string) => Object.assign(new URL(url), { pathname: `/${name}` }).toString();
    admin ??= await connectPg(at('postgres'));
    await last?.close();
    const name = `gs_teste_${randomUUID().slice(0, 8)}`;
    await admin.query(`create database ${name} template ${new URL(url).pathname.slice(1)}`);
    last = await connectPg(at(name));
  } else {
    template ??= (await connectEmbedded()) as any;
    last = await template!.clone();
  }
  setDb(last);
  return last;
}

export async function seedDraw(d: Db, number = 3000, days = 2) {
  const date = addDays(spDate(), days);
  await d.query(`insert into gs.draws (number, date, scheduled_at, status, source, confirmed_at, time_confirmed_by) values ($1,$2,$3,'upcoming','admin',now(),'teste')`, [number, date, spInstant(date, '20:00')]);
  return { number, date, id: `${number}-${date.replaceAll('-', '')}` };
}
export async function seedEngine(d: Db, params: object = {}, version = `v-${randomUUID()}`, supported = COUNTS) {
  const id = randomUUID();
  await d.query('update gs.engine_configs set published = false');
  await d.query(`insert into gs.engine_configs (id, version, adapter, params, supported, verified_at, published) values ($1,$2,'process',$3,$4,now(),true)`, [id, version, JSON.stringify(params), supported]);
  return { id, version };
}

export class Jar {
  store = new Map<string, string>();
  get(k: string) { const v = this.store.get(k); return v === undefined ? undefined : { value: v }; }
  set(k: string, v: string) { this.store.set(k, v); }
  delete(k: string) { this.store.delete(k); }
}
let ip = 0;
/** Chama uma rota da API como o Astro faria. */
export async function hit(route: any, o: { method?: string; path?: string; params?: Record<string, string>; jar?: Jar; body?: unknown; raw?: string; headers?: Record<string, string>; origin?: string | null; ip?: string; locals?: object } = {}) {
  const method = o.method ?? 'GET', headers = new Headers(o.headers);
  if (method !== 'GET' && o.origin !== null) headers.set('origin', o.origin ?? ORIGIN);
  const body = o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body));
  if (body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const url = new URL(o.path ?? '/', ORIGIN);
  const res: Response = await route({ request: new Request(url, { method, headers, body }), url, params: o.params ?? {}, cookies: o.jar ?? new Jar(), locals: o.locals ?? {}, clientAddress: o.ip ?? `10.0.0.${ip++ % 250}` });
  const json = res.headers.get('content-type')?.includes('json') ? await res.clone().json() : null;
  return { res, status: res.status, json };
}
