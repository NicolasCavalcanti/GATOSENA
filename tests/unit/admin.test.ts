import { Secret, TOTP } from 'otpauth';
import { beforeEach, expect, test, vi } from 'vitest';
import { login } from '../../src/lib/admin';
import { sha256 } from '../../src/lib/crypto';
import type { Db } from '../../src/lib/db';
import { resolveDraw, upcomingDraws } from '../../src/lib/draws';
import { acceptInvite, readInvite } from '../../src/lib/invites';
import { freshDb, Jar, seedDraw } from './helpers';

let d: Db;
beforeEach(async () => { d = await freshDb(); });
const invite = (t: string, hours = 1) => d.query(`insert into gs.admin_invites (token_hash, email, expires_at) values ($1, 'pessoa@exemplo.test', now() + make_interval(hours => $2))`, [sha256(t), hours]);

test('convite cria um acesso uma única vez e exige senha longa e autenticador', async () => {
  await invite('abc');
  const i = (await readInvite('abc'))!, code = () => new TOTP({ secret: Secret.fromBase32(i.secret) }).generate();
  expect((await readInvite('abc'))!.secret).toBe(i.secret);
  await expect(acceptInvite('1.1.1.1', 'abc', 'curta', code())).rejects.toThrow('14 ou mais');
  await expect(acceptInvite('1.1.1.1', 'abc', 'uma senha bem longa', '12345')).rejects.toThrow('não confere');
  await acceptInvite('1.1.1.1', 'abc', 'uma senha bem longa', code());
  expect(await readInvite('abc')).toBeNull();
  await expect(acceptInvite('1.1.1.1', 'abc', 'uma senha bem longa', code())).rejects.toThrow('não vale mais');
  expect(await login(new Jar() as any, '1.1.1.1', 'pessoa@exemplo.test', 'uma senha bem longa', code())).toBe(true);
  await invite('outro');
  const o = (await readInvite('outro'))!;
  await expect(acceptInvite('1.1.1.1', 'outro', 'outra senha bem longa', new TOTP({ secret: Secret.fromBase32(o.secret) }).generate())).rejects.toThrow('Já existe');
});
test('convite vencido ou desconhecido não abre', async () => {
  await invite('velho', -1);
  expect(await readInvite('velho')).toBeNull(); expect(await readInvite('nenhum')).toBeNull();
});
test('confirmação manual só vale até o sorteio com a chave ligada', async () => {
  vi.stubEnv('SOURCE_MODE', 'manual');
  const { id } = await seedDraw(d);
  await d.query(`update gs.draws set confirmed_at = now() - interval '3 hours'`);
  expect(await upcomingDraws()).toHaveLength(0);
  await expect(resolveDraw(id)).rejects.toThrow();
  await d.query(`update gs.settings set value = 'true' where key = 'manual_confirmation_long'`);
  expect(await upcomingDraws()).toHaveLength(1); expect((await resolveDraw(id)).number).toBe(3000);
  await d.query(`update gs.draws set scheduled_at = now() - interval '1 minute'`);
  await expect(resolveDraw(id)).rejects.toThrow();
});
