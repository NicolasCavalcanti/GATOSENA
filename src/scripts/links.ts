/** Credenciais de gestão ficam só neste navegador e nunca entram em endereços ou métricas. */
export interface SavedLink { publicId: string; token: string; expiresAt: string }
const KEY = 'gatosena_links';
export function savedLinks(): SavedLink[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as SavedLink[]).filter((l) => +new Date(l.expiresAt) > Date.now()); } catch { return []; }
}
const store = (l: SavedLink[]) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* armazenamento bloqueado */ } };
export const saveLink = (l: SavedLink) => store([...savedLinks().filter((x) => x.publicId !== l.publicId), l]);
export const forgetLink = (id: string) => store(savedLinks().filter((x) => x.publicId !== id));
export async function removeLink(id: string): Promise<boolean> {
  const l = savedLinks().find((x) => x.publicId === id);
  if (!l) return false;
  const r = await fetch(`/api/v1/shares/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${l.token}` }, redirect: 'error' }).catch(() => null);
  if (r?.status === 204 || r?.status === 410) { forgetLink(id); return true; }
  return false;
}
export async function copyText(v: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(v); return true; } catch { /* tenta a alternativa */ }
  const t = document.createElement('textarea');
  t.value = v; t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.append(t); t.select();
  const ok = document.execCommand('copy'); t.remove();
  return ok;
}
