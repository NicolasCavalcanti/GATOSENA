import type { APIRoute } from 'astro';
import { currentAdmin, login, logout } from '../../../lib/admin';
import { ACTIONS } from '../../../lib/admin-actions';
import { ApiError } from '../../../lib/errors';
import { clientIp, requireOrigin } from '../../../lib/http';
import { acceptInvite } from '../../../lib/invites';

const back = (to: string, k?: string, msg?: string) =>
  new Response(null, { status: 303, headers: { location: k ? `${to}?${k}=${encodeURIComponent(msg!)}` : to, 'cache-control': 'private, no-store' } });

export const POST: APIRoute = async (c) => {
  try { requireOrigin(c.request); } catch { return new Response('Origem não permitida.', { status: 403 }); }
  const form = await c.request.formData().catch(() => new FormData());
  const f = (n: string) => { const v = form.get(n); return typeof v === 'string' ? v : ''; };
  const action = f('acao');
  if (action === 'entrar') {
    try { if (await login(c.cookies, clientIp(c), f('email'), f('senha'), f('codigo').replace(/\s/g, ''))) return back('/admin'); } catch { return back('/admin/entrar', 'erro', 'Muitas tentativas. Aguarde alguns minutos.'); }
    return back('/admin/entrar', 'erro', 'Dados de acesso inválidos.');
  }
  if (action === 'aceitar_convite') {
    const t = f('convite');
    try { await acceptInvite(clientIp(c), t, f('senha'), f('codigo').replace(/\s/g, '')); } catch (e) {
      const msg = e instanceof ApiError ? 'Muitas tentativas. Aguarde alguns minutos.' : (e as Error).message.slice(0, 200);
      return new Response(null, { status: 303, headers: { location: `/admin/convite?t=${encodeURIComponent(t)}&erro=${encodeURIComponent(msg)}`, 'cache-control': 'private, no-store' } });
    }
    return back('/admin/entrar', 'ok', 'Acesso criado. Entre com o e-mail do convite, a senha e o código atual do autenticador.');
  }
  const admin = await currentAdmin(c.cookies);
  if (!admin) return back('/admin/entrar');
  if (action === 'sair') { await logout(c.cookies); return back('/admin/entrar'); }
  const run = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
  if (!run) return back('/admin', 'erro', 'Ação desconhecida.');
  try { return back('/admin', 'ok', await run(f, admin.email)); } catch (e) { return back('/admin', 'erro', (e as Error).message.slice(0, 300)); }
};
