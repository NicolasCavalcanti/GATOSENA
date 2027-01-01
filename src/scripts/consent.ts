const NAME = 'gatosena_consent', box = document.getElementById('consent'), container = box?.dataset.gtm;
const read = () => document.cookie.match(/(?:^|; )gatosena_consent=(\w+)/)?.[1];
export const metricsAllowed = () => read() === 'analytics';

const w = window as unknown as Record<string, unknown> & { dataLayer?: IArguments[] };
/** Fila de comandos do Google, que só aceita o próprio objeto `arguments`. */
function gtag(..._: unknown[]) { (w.dataLayer ??= []).push(arguments); }
let started = false;
/** Google Analytics pelo Tag Manager. Nada do Google carrega antes do "Aceitar", e o uso para anúncios fica sempre negado. */
function startAnalytics() {
  if (!container || started || !metricsAllowed()) return;
  started = true;
  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  gtag('consent', 'update', { analytics_storage: 'granted' });
  const hide = (url: string) => url.replace(/(\/s\/)[^/?#]+/, '$1'); // o código de um link compartilhado não vai para o Google
  gtag('set', { page_location: hide(location.href), page_referrer: hide(document.referrer) });
  gtag('js', new Date());
  document.head.append(Object.assign(document.createElement('script'), { async: true, src: `https://www.googletagmanager.com/gtm.js?id=${container}` }));
}
/** Quem recusa depois de aceitar para de ser medido na hora e fica sem os cookies do Google Analytics. */
function stopAnalytics() {
  if (started) gtag('consent', 'update', { analytics_storage: 'denied' });
  for (const [, name, id] of document.cookie.matchAll(/(?:^|; )(_ga(?:_(\w+))?)=/g)) {
    if (id) w[`ga-disable-G-${id}`] = true;
    for (const domain of ['', `; domain=${location.hostname.replace(/^www\./, '')}`]) document.cookie = `${name}=; path=/; max-age=0${domain}`;
  }
}

/** Só envia depois do consentimento. A contagem própria não usa identificador. */
export function measure(event: string, dim = '', simulationId = '') {
  if (!metricsAllowed()) return;
  if (started) gtag('event', event, dim ? { formato: dim } : {});
  fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event, dim, simulationId }), keepalive: true }).catch(() => {});
}

if (box) {
  const $ = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!;
  const options = $('[data-options]'), save = $('[data-save]'), config = $('[data-config]'), check = $<HTMLInputElement>('[data-metrics]');
  let opener: HTMLElement | null = null;
  const pad = () => { document.body.style.paddingBottom = box.hidden ? '' : `${box.offsetHeight}px`; };
  const expand = (on: boolean) => { options.hidden = save.hidden = !on; config.hidden = on; config.setAttribute('aria-expanded', String(on)); pad(); };
  const choose = (metrics: boolean) => {
    document.cookie = `${NAME}=${metrics ? 'analytics' : 'necessarios'}; path=/; max-age=${180 * 86400}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
    if (metrics) startAnalytics(); else stopAnalytics();
    box.hidden = true; pad(); opener?.focus(); opener = null;
    document.dispatchEvent(new CustomEvent('consent'));
  };
  $('[data-accept]').addEventListener('click', () => choose(true));
  $('[data-reject]').addEventListener('click', () => choose(false));
  save.addEventListener('click', () => choose(check.checked));
  config.addEventListener('click', () => { expand(true); check.focus(); });
  document.querySelectorAll<HTMLElement>('[data-consent-open]').forEach((b) => b.addEventListener('click', () => {
    opener = b; check.checked = metricsAllowed(); box.hidden = false; expand(true); check.focus();
  }));
  // "metricas" era a escolha de antes do Google Analytics. Como não vale para ele, o aviso pergunta de novo.
  if (!['analytics', 'necessarios'].includes(read() ?? '')) { box.hidden = false; pad(); }
  startAnalytics();
}
