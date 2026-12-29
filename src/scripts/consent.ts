const NAME = 'gatosena_consent';
const read = () => document.cookie.match(/(?:^|; )gatosena_consent=(\w+)/)?.[1];
export const metricsAllowed = () => read() === 'metricas';

/** Só envia depois do consentimento. Não usa identificador próprio. */
export function measure(event: string, dim = '', simulationId = '') {
  if (!metricsAllowed()) return;
  fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event, dim, simulationId }), keepalive: true }).catch(() => {});
}

const box = document.getElementById('consent');
if (box) {
  const $ = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!;
  const options = $('[data-options]'), save = $('[data-save]'), config = $('[data-config]'), check = $<HTMLInputElement>('[data-metrics]');
  let opener: HTMLElement | null = null;
  const pad = () => { document.body.style.paddingBottom = box.hidden ? '' : `${box.offsetHeight}px`; };
  const expand = (on: boolean) => { options.hidden = save.hidden = !on; config.hidden = on; config.setAttribute('aria-expanded', String(on)); pad(); };
  const choose = (metrics: boolean) => {
    document.cookie = `${NAME}=${metrics ? 'metricas' : 'necessarios'}; path=/; max-age=${180 * 86400}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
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
  if (!read()) { box.hidden = false; pad(); }
}
