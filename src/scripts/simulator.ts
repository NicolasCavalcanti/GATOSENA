import { measure } from './consent';
import { copyText, removeLink, saveLink } from './links';

interface Draw { id: string; number: number; date: string; supportedNumberCounts: number[] }
interface History {
  status: 'available' | 'unavailable'; notice: string;
  numberCount?: number; sampleSize?: number; periodStart?: string; periodEnd?: string; updatedAt?: string;
  exactMatches?: Record<Tier, number>; numbers?: ({ number: number } & Record<Tier, number>)[]; draws?: { number: number; date: string; hits: number[] }[];
}
type Tier = 'four' | 'five' | 'six';
/** Mesma ordem nos contadores de cada dezena, nos totais e nas listas de concursos. */
const TIERS: { key: Tier; name: string; size: number }[] = [{ key: 'four', name: 'Quadra', size: 4 }, { key: 'five', name: 'Quina', size: 5 }, { key: 'six', name: 'Sena', size: 6 }];
interface Ready { id: string; status: 'ready'; draw: { number: number; date: string }; numbers: number[]; numberCount: number; expiresAt: string; history: History }
interface Failure { code: string; message: string; fields?: Record<string, string>; retryAfter: number }

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('form'), date = $<HTMLSelectElement>('data'), count = $<HTMLSelectElement>('quantidade');
const button = $<HTMLButtonElement>('gerar'), label = $('gerar-texto'), dateHelp = $('data-ajuda'), countHelp = $('quantidade-ajuda');
const fail = $('falha'), failText = fail.querySelector('p')!, retry = $('tentar');
const result = $('resultado'), history = $('historico'), panel = $('opcoes'), opener = $('abrir-opcoes'), status = $('estado');
const pad = (n: number) => String(n).padStart(2, '0');
const br = (d: string) => d.slice(0, 10).split('-').reverse().join('/');
const fmt = (n: number) => n.toLocaleString('pt-BR');
const el = (tag: string, cls: string, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const wait = (ms: number, s: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); s.addEventListener('abort', () => { clearTimeout(t); no(s.reason); }, { once: true }); });

let draws: Draw[] = [];
let current: Ready | null = null;
let link: { url: string; publicId: string } | null = null;
let linkKey = '';
let action = 0; // cada geração tem um número; respostas de ações antigas são descartadas
let abort: AbortController | null = null;
let onRetry: () => void = () => {};
const referred = new URLSearchParams(location.search).get('de') === 'link';
if (referred) window.history.replaceState(null, '', location.pathname + location.hash);
form.reset(); // há navegador que repete a última escolha ao recarregar; a página abre sempre com 6 dezenas

async function call<T>(url: string, init: RequestInit = {}): Promise<{ status: number; body: T; retryAfter: number }> {
  let r: Response;
  try { r = await fetch(url, { redirect: 'error', ...init }); } catch (e) {
    if (init.signal?.aborted) throw e;
    throw { code: 'NETWORK', message: 'Não conseguimos gerar agora. Tente novamente.', retryAfter: 0 } satisfies Failure;
  }
  const retryAfter = Number(r.headers.get('retry-after') ?? 0);
  const body = await r.json().catch(() => null);
  if (!r.ok) throw { code: body?.error?.code ?? 'SERVICE_UNAVAILABLE', message: body?.error?.message ?? 'Não conseguimos gerar agora. Tente novamente.', fields: body?.error?.fields, retryAfter } satisfies Failure;
  return { status: r.status, body, retryAfter };
}
const post = (body: unknown, key: string, signal?: AbortSignal): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body), signal });

function showFail(message: string, again: (() => void) | null) {
  failText.textContent = message; fail.hidden = false; retry.hidden = !again; onRetry = again ?? (() => {});
}
const clearErrors = () => { fail.hidden = true; countHelp.hidden = true; count.removeAttribute('aria-invalid'); date.removeAttribute('aria-invalid'); dateHelp.classList.remove('erro'); syncHelp(); };
const syncHelp = () => { const d = draws.find((x) => x.id === date.value); if (d) dateHelp.textContent = `Concurso ${d.number}`; const box = document.getElementById('premio'); if (box) box.hidden = !!date.value && box.dataset.draw !== date.value; };
let doneTimer = 0;
/** Completa a barra do botão sem segurar o resultado, que aparece na hora. */
function done() { button.classList.add('concluido'); clearTimeout(doneTimer); doneTimer = window.setTimeout(() => button.classList.remove('concluido'), 600); }
function busy(on: boolean) { if (on) button.classList.remove('concluido'); button.disabled = on; label.textContent = on ? 'Gerando sua combinação…' : 'Gerar minha combinação'; form.setAttribute('aria-busy', String(on)); }

function syncCounts() {
  const ok = draws.find((x) => x.id === date.value)?.supportedNumberCounts ?? [];
  for (const o of count.options) { const on = ok.includes(+o.value); o.disabled = !on; o.textContent = `${o.value} dezenas${on ? '' : ' (indisponível)'}`; }
  if (count.selectedOptions[0]?.disabled) { const first = [...count.options].find((o) => !o.disabled); if (first) count.value = first.value; }
}
async function loadDraws(message?: string) {
  date.disabled = count.disabled = button.disabled = true;
  try {
    const { body } = await call<{ draws: Draw[] }>('/api/v1/draws/upcoming');
    draws = body.draws;
    const keep = message ? '' : date.value;
    date.replaceChildren(...draws.map((d) => new Option(br(d.date), d.id)));
    if (draws.some((d) => d.id === keep)) date.value = keep;
    date.disabled = count.disabled = button.disabled = false;
    fail.hidden = true; syncCounts(); syncHelp();
    if (message) { dateHelp.textContent = `${message} Concurso ${draws[0]!.number}.`; dateHelp.classList.add('erro'); date.setAttribute('aria-invalid', 'true'); date.focus(); }
  } catch (e) {
    const f = e as Failure;
    showFail(f.code === 'NETWORK' ? 'Sem conexão no momento. Tente novamente.' : f.message, () => void loadDraws());
    if (!draws.length && !date.value) date.replaceChildren(new Option('Data indisponível', ''));
  }
}
function clearResult() {
  current = null; link = null; linkKey = ''; result.hidden = history.hidden = panel.hidden = true; opener.setAttribute('aria-expanded', 'false');
  status.textContent = ''; $('link-area').hidden = $('card-pronto').hidden = true;
}
function selectionChanged() { action++; abort?.abort(); abort = null; if (draws.length) busy(false); clearErrors(); clearResult(); }

async function generate() {
  if (!date.value || button.disabled) return;
  const mine = ++action, key = crypto.randomUUID();
  abort?.abort(); const ctl = (abort = new AbortController());
  const payload = { drawId: date.value, numberCount: +count.value };
  clearErrors(); clearResult(); busy(true);
  const limit = Date.now() + 32_000;
  const create = async () => {
    // Uma queda de rede repete a mesma ação com a mesma chave, então nada é duplicado.
    for (let i = 0; ; i++) {
      try { return await call<any>('/api/v1/simulations', post(payload, key, ctl.signal)); } catch (e) {
        if ((e as Failure).code !== 'NETWORK' || i >= 2) throw e;
        await wait(800 * (i + 1), ctl.signal);
      }
    }
  };
  try {
    let r = await create();
    while (r.body.status === 'pending') {
      if (Date.now() > limit) throw { code: 'GENERATION_TIMEOUT', message: 'Não conseguimos gerar agora. Tente novamente.', retryAfter: 0 } satisfies Failure;
      await wait(Math.max(2, r.retryAfter) * 1000, ctl.signal);
      r = await call<any>(`/api/v1/simulations/${r.body.id}`, { signal: ctl.signal });
    }
    if (mine !== action) return;
    if (r.body.status === 'failed') throw { ...r.body.error, retryAfter: 0 };
    busy(false); done(); render(r.body as Ready);
  } catch (e) {
    if (mine !== action) return;
    const f = e as Failure;
    busy(false);
    if (f.code === 'DRAW_CLOSED' || f.code === 'DRAW_CHANGED') return void loadDraws(f.message);
    if (f.code === 'NOT_FOUND') { await loadDraws(); return showFail('Sua sessão foi renovada. Toque em gerar novamente.', null); }
    if (f.fields?.numberCount) { countHelp.textContent = f.fields.numberCount; countHelp.hidden = false; count.setAttribute('aria-invalid', 'true'); count.focus(); return; }
    if (f.code === 'RATE_LIMITED') {
      button.disabled = true; showFail(f.message, null);
      setTimeout(() => { if (mine === action) { button.disabled = false; fail.hidden = true; } }, Math.max(1, f.retryAfter) * 1000);
      return;
    }
    showFail(f.message, () => void generate());
  }
}

function render(r: Ready) {
  current = r;
  $('resultado-contexto').textContent = `Concurso ${r.draw.number}, ${br(r.draw.date)}, ${r.numberCount} dezenas`;
  const list = $('dezenas');
  list.style.setProperty('--largo', r.numberCount <= 9 ? String(r.numberCount) : r.numberCount <= 12 ? '6' : r.numberCount <= 16 ? '8' : '10');
  const h = r.history;
  list.replaceChildren(...r.numbers.map((n) => {
    const li = document.createElement('li'), c = h.numbers?.find((x) => x.number === n);
    li.append(el('span', 'bola', pad(n)));
    // O check só aparece quando houve ao menos uma ocorrência.
    if (c) for (const { key, name } of TIERS) {
      const times = c[key], line = el('span', times ? 'vez' : 'vez zero'), mark = el('span', 'marca', times ? '✓' : '–');
      mark.setAttribute('aria-hidden', 'true');
      line.append(mark, el('span', 'so-leitor', 'Presente em '), el('span', '', name), el('strong', '', String(times)), el('span', 'so-leitor', times === 1 ? 'vez' : 'vezes'));
      li.append(line);
    }
    return li;
  }));
  const note = $('contagem-nota'); note.hidden = !h.numbers;
  if (h.numbers) note.textContent = `Conferimos esta combinação com os ${fmt(h.sampleSize!)} concursos já realizados. Abaixo de cada número está em quantos deles ele ajudou a formar quadra, quina ou sena. O quadro abaixo mostra os totais e os concursos.`;
  renderHistory(r.history);
  result.hidden = history.hidden = false;
  $('resultado-titulo').focus({ preventScroll: true });
  result.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  measure('simulation_succeeded', '', r.id);
  if (referred) measure('referred_simulation_completed', '', r.id);
}
/** Totais e concursos da mesma combinação e da mesma base dos contadores mostrados abaixo das dezenas. */
function renderHistory(h: History) {
  const body = $('historico-corpo');
  if (h.status !== 'available') return body.replaceChildren(el('p', '', h.notice));
  const dl = document.createElement('dl');
  const tile = (t: string, v: number) => { const d = document.createElement('div'); d.append(el('dt', '', t), el('dd', '', fmt(v))); dl.append(d); };
  tile('Concursos conferidos', h.sampleSize!);
  for (const t of TIERS) tile(`Com ${t.name.toLowerCase()} (${t.size}\u00a0números)`, h.exactMatches![t.key]);
  body.replaceChildren(
    el('p', '', `Comparamos as ${h.numberCount} dezenas acima com os ${fmt(h.sampleSize!)} concursos realizados de ${br(h.periodStart!)} a ${br(h.periodEnd!)}. Cada concurso conta uma vez só, pela quantidade de números que coincidiram.`), dl,
    ...TIERS.filter((t) => h.exactMatches![t.key]).map((t) => tierList(t, h.draws!.filter((d) => d.hits.length === t.size))),
    el('p', '', h.notice), el('p', '', `Atualizado em ${br(h.updatedAt!)}.`));
}
/** Lista dos concursos de uma faixa, com os números acertados em cada um. */
function tierList({ name, size }: (typeof TIERS)[number], draws: NonNullable<History['draws']>) {
  const box = document.createElement('details'), list = el('ul', draws.length > 8 ? 'concursos rolar-lista' : 'concursos'), n = draws.length;
  box.open = n <= 8;
  if (n > 8) { list.tabIndex = 0; list.setAttribute('aria-label', `Concursos com ${name.toLowerCase()}`); }
  list.append(...draws.map((d) => {
    const li = document.createElement('li'), hits = el('span', 'acertos');
    d.hits.forEach((x) => hits.append(el('span', '', pad(x)), ' '));
    li.append(el('span', '', `Concurso ${d.number}, ${br(d.date)}: `), hits);
    return li;
  }));
  box.append(el('summary', '', `${name}: ${fmt(n)} ${n === 1 ? 'concurso' : 'concursos'}`),
    el('p', '', `${fmt(n)} ${n === 1 ? 'concurso' : 'concursos'} × ${size} números = ${fmt(n * size)}, a mesma soma das ${name.toLowerCase()}s abaixo das dezenas.`), list);
  return box;
}

const message = (r: Ready, url: string) => `Minha combinação no GatoSena para a Mega-Sena de ${br(r.draw.date)}: ${r.numbers.map(pad).join(', ')}. Vai que é o meu dia!${url ? ` ${url}` : ''}`;
async function ensureLink(): Promise<string | null> {
  const r = current; if (!r) return null;
  if (link) return link.url;
  linkKey ||= crypto.randomUUID();
  status.textContent = 'Criando o link…';
  try {
    const { body } = await call<{ publicId: string; url: string; expiresAt: string; managementToken?: string }>('/api/v1/shares', post({ simulationId: r.id }, linkKey));
    if (body.managementToken) saveLink({ publicId: body.publicId, token: body.managementToken, expiresAt: body.expiresAt });
    if (current !== r) return null;
    link = body; status.textContent = '';
    $<HTMLInputElement>('link').value = body.url; $('link-area').hidden = false; $('remover').hidden = !body.managementToken;
    return body.url;
  } catch (e) { if (current === r) explain(e as Failure); return null; }
}
function explain(f: Failure) {
  if (f.code === 'EXPIRED_OR_REVOKED' || f.code === 'NOT_FOUND') { clearResult(); showFail('Esta combinação expirou. Gere novamente.', null); fail.scrollIntoView({ block: 'center' }); return; }
  status.textContent = f.code === 'RATE_LIMITED' ? `Aguarde ${f.retryAfter || 60} segundos e tente de novo.` : 'Não foi possível concluir agora. Tente novamente.';
}

date.addEventListener('change', () => { selectionChanged(); syncCounts(); });
count.addEventListener('change', selectionChanged);
form.addEventListener('submit', (e) => { e.preventDefault(); void generate(); });
retry.addEventListener('click', () => onRetry());
$('copiar').addEventListener('click', async () => {
  const r = current; if (!r) return;
  const ok = await copyText(r.numbers.map(pad).join(' '));
  status.textContent = ok ? 'Números copiados.' : 'Não foi possível copiar. Selecione os números na tela.';
  if (ok) measure('copy_numbers_succeeded', '', r.id);
});
opener.addEventListener('click', () => {
  panel.hidden = !panel.hidden; opener.setAttribute('aria-expanded', String(!panel.hidden));
  if (!panel.hidden && current) measure('share_options_opened', '', current.id);
});
$('copiar-link').addEventListener('click', async () => {
  const url = await ensureLink(); if (!url) return;
  const ok = await copyText(url);
  status.textContent = ok ? 'Link copiado.' : 'Link criado. Copie pelo campo acima.';
  if (!ok) $<HTMLInputElement>('link').select();
});
$('zap').addEventListener('click', async () => {
  const r = current; if (!r) return;
  // A janela abre no próprio toque; navegadores bloqueiam janelas abertas depois de uma espera.
  const w = link ? null : window.open('', '_blank');
  const url = await ensureLink();
  if (!url) return w?.close();
  const target = `https://wa.me/?text=${encodeURIComponent(message(r, url))}`;
  measure('whatsapp_open_requested', '', r.id);
  if (w) { w.opener = null; w.location.href = target; } else if (!window.open(target, '_blank', 'noopener') && !link) location.href = target;
});
const native = $('nativo');
if ('share' in navigator) native.hidden = false;
native.addEventListener('click', async () => {
  const r = current; if (!r) return;
  const url = await ensureLink(); if (!url) return;
  try { await navigator.share({ title: 'Minha combinação para a Mega-Sena | GatoSena', text: message(r, ''), url }); measure('share_handoff', 'link', r.id); } catch (e) {
    if ((e as Error).name === 'NotAllowedError') status.textContent = 'Link pronto. Toque de novo em “Compartilhar pelo dispositivo”.';
  }
});
$('remover').addEventListener('click', async () => {
  if (!link) return;
  const ok = await removeLink(link.publicId);
  if (ok) { link = null; linkKey = ''; $('link-area').hidden = true; opener.focus(); }
  status.textContent = ok ? 'Link removido.' : 'Não foi possível remover o link agora. Tente novamente.';
});
let file: File | null = null;
document.querySelectorAll<HTMLButtonElement>('[data-card]').forEach((b) => b.addEventListener('click', async () => {
  const r = current; if (!r) return;
  const format = b.dataset.card!; b.disabled = true; status.textContent = 'Preparando a imagem…'; $('card-pronto').hidden = true;
  try {
    const res = await fetch(`/api/v1/simulations/${r.id}/card?format=${format}`);
    if (!res.ok) { const j = await res.json().catch(() => null); throw { code: j?.error?.code ?? 'SERVICE_UNAVAILABLE', message: '', retryAfter: Number(res.headers.get('retry-after') ?? 0) } satisfies Failure; }
    const blob = await res.blob();
    if (current !== r) return;
    file = new File([blob], `gatosena-concurso-${r.draw.number}-${format}.png`, { type: 'image/png' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    status.textContent = 'Download iniciado.';
    measure('card_download_initiated', format, r.id);
    $('card-pronto').hidden = !navigator.canShare?.({ files: [file] });
  } catch (e) { if (current === r) explain((e as Failure).code ? (e as Failure) : { code: 'NETWORK', message: '', retryAfter: 0 }); } finally { b.disabled = false; }
}));
$('compartilhar-card').addEventListener('click', async () => {
  if (!file || !current) return;
  const id = current.id;
  try { await navigator.share({ files: [file], text: 'Minha combinação GatoSena. Vai que é o meu dia.' }); measure('share_handoff', 'nativo', id); } catch { /* seletor cancelado: continua no resultado */ }
});
void loadDraws();
