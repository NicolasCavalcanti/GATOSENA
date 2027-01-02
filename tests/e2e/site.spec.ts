import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { officialDraws } from './setup';

const ready = async (p: Page) => { await p.goto('/'); await expect(p.locator('#gerar')).toBeEnabled(); };
const reject = (p: Page) => p.getByRole('button', { name: 'Rejeitar não necessários' }).click();
const generate = async (p: Page, n = 6) => { await p.selectOption('#quantidade', String(n)); await p.click('#gerar'); await expect(p.locator('#resultado')).toBeVisible(); };
const numbers = (p: Page) => p.locator('#dezenas .bola').allTextContents();
const err = (code: string, message: string, status: number, headers = {}) => ({ status, headers, json: { error: { code, message, requestId: 'x', ...(code === 'UNSUPPORTED_NUMBER_COUNT' ? { fields: { numberCount: message } } : {}) } } });

test('formulário tem só data e quantidade, e gera uma combinação', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#form select, #form input, #form textarea')).toHaveCount(2);
  await expect(page.locator('#quantidade option')).toHaveCount(15); await expect(page.locator('#quantidade')).toHaveValue('6');
  for (const t of ['Próximo sorteio: concurso', 'Prêmio estimado da sena', 'Quina, estimativa', 'Quadra, estimativa', 'por aposta premiada', 'Prêmio da sena: CAIXA, dados de']) await expect(page.locator('#premio')).toContainText(t);
  await expect(page.locator('#premio')).not.toContainText(/acumulado|total/i);
  await generate(page);
  const n = await numbers(page); expect(n).toHaveLength(6); expect(n.every((x) => /^\d{2}$/.test(x))).toBe(true); expect(n).toEqual([...new Set(n)].sort());
  await expect(page.locator('#resultado-titulo')).toBeFocused(); await expect(page.locator('#historico')).toContainText('Comparamos as 6 dezenas acima com os 3.099 concursos realizados de 11/03/1996 a 15/12/2026.');
});
test('página abre sempre com 6 dezenas', async ({ page }) => {
  await ready(page); await page.selectOption('#quantidade', '10'); await page.reload(); await expect(page.locator('#gerar')).toBeEnabled(); await expect(page.locator('#quantidade')).toHaveValue('6');
  // Imita o navegador que devolve a última escolha antes de o script da página rodar.
  await page.addInitScript(() => document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive') { const s = document.querySelector<HTMLSelectElement>('#quantidade'); if (s) { s.value = '10'; document.documentElement.dataset.antes = s.value; } } }));
  await ready(page); await expect(page.locator('html')).toHaveAttribute('data-antes', '10'); await expect(page.locator('#quantidade')).toHaveValue('6');
});

for (const width of [360, 390, 768, 1440]) test(`20 dezenas cabem em ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 }); await ready(page); await reject(page); await generate(page, 20); await page.click('#abrir-opcoes');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(page.locator('#dezenas li')).toHaveCount(20);
  const boxes = await page.locator('#dezenas li').evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.right, r.width]; }));
  for (const [l, r, w] of boxes) { expect(l).toBeGreaterThanOrEqual(0); expect(r).toBeLessThanOrEqual(width); expect(w).toBeGreaterThan(40); }
});

test('contadores das dezenas, totais e lista de concursos falam da mesma combinação', async ({ page }) => {
  const all = officialDraws(); await ready(page); await reject(page);
  for (const n of [6, 7, 8, 9, 12, 15, 18, 20]) {
    await generate(page, n);
    const seen = await page.evaluate(() => ({
      numbers: [...document.querySelectorAll('#dezenas li')].map((l) => ({ n: Number(l.querySelector('.bola')!.textContent), times: [...l.querySelectorAll('.vez')].map((v) => ({ v: Number(v.querySelector('strong')!.textContent), check: v.querySelector('.marca')!.textContent === '✓' })) })),
      totals: [...document.querySelectorAll('#historico dd')].map((x) => Number(x.textContent!.replace('.', ''))),
      groups: [...document.querySelectorAll('#historico details')].map((g) => ({ title: g.querySelector('summary')!.textContent!, sum: g.querySelector('p')!.textContent!, rows: [...g.querySelectorAll('li')].map((l) => ({ draw: Number(l.textContent!.match(/Concurso (\d+)/)![1]), hits: [...l.querySelectorAll('.acertos span')].map((x) => Number(x.textContent)) })) })),
    }));
    const mine = seen.numbers.map((x) => x.n), real = all.map((d) => ({ draw: d.number, hits: d.numbers.filter((x) => mine.includes(x)) }));
    expect(mine).toHaveLength(n); expect(seen.totals[0]).toBe(all.length);
    [4, 5, 6].forEach((size, i) => {
      const name = ['Quadra', 'Quina', 'Sena'][i]!, total = seen.totals[i + 1]!, marks = seen.numbers.map((x) => x.times[i]!), rows = seen.groups.find((g) => g.title.startsWith(`${name}:`))?.rows ?? [];
      expect(marks.reduce((t, x) => t + x.v, 0)).toBe(total * size);
      expect(marks.every((x) => x.check === x.v > 0)).toBe(true); if (total) expect(marks.filter((x) => x.check).length).toBeGreaterThanOrEqual(size);
      expect(rows).toEqual(real.filter((d) => d.hits.length === size).reverse()); expect(rows).toHaveLength(total);
      expect(marks.map((x) => x.v)).toEqual(mine.map((x) => rows.filter((r) => r.hits.includes(x)).length));
      const g = seen.groups.find((x) => x.title.startsWith(`${name}:`)); if (g) expect(g.sum.replaceAll('.', '')).toContain(`× ${size} números = ${total * size},`);
    });
  }
});

test('sem histórico, nenhum contador aparece', async ({ page }) => {
  await ready(page);
  await page.route('**/api/v1/simulations', async (r) => { const a = await r.fetch(), b = await a.json(); b.history = { status: 'unavailable', notice: 'Histórico ainda indisponível para esta quantidade de dezenas.' }; await r.fulfill({ status: a.status(), json: b }); });
  await generate(page); await expect(page.locator('#dezenas .vez')).toHaveCount(0); await expect(page.locator('#contagem-nota')).toBeHidden();
  await expect(page.locator('#historico-corpo')).toHaveText('Histórico ainda indisponível para esta quantidade de dezenas.');
});

test('mudar a seleção remove o resultado e descarta resposta atrasada', async ({ page }) => {
  await ready(page); await generate(page); await page.selectOption('#quantidade', '7'); await expect(page.locator('#resultado')).toBeHidden();
  await page.route('**/api/v1/simulations', async (r) => { const n = r.request().postDataJSON().numberCount; if (n === 7) await new Promise((x) => setTimeout(x, 900)); await r.continue().catch(() => {}); });
  await page.click('#gerar'); await page.selectOption('#quantidade', '8'); await page.click('#gerar');
  await expect(page.locator('#dezenas li')).toHaveCount(8); await page.waitForTimeout(1200); await expect(page.locator('#dezenas li')).toHaveCount(8);
});

test('execução pendente é acompanhada até ficar pronta', async ({ page }) => {
  await ready(page); let real: any;
  await page.route('**/api/v1/simulations', async (r) => { const a = await r.fetch(); real = await a.json(); await r.fulfill({ status: 202, headers: { 'retry-after': '2' }, json: { id: real.id, status: 'pending', expiresAt: real.expiresAt } }); });
  await page.click('#gerar'); await expect(page.locator('#gerar')).toContainText('Gerando sua combinação…'); await expect(page.locator('#gerar')).toBeDisabled();
  await expect(page.locator('#form')).toContainText('processo estatístico avançado');
  const largura = () => page.locator('.avanco').evaluate((e) => e.getBoundingClientRect().width / e.parentElement!.clientWidth);
  await expect.poll(largura).toBeGreaterThan(0.1); expect(await largura()).toBeLessThan(0.96);
  await expect(page.locator('#resultado')).toBeVisible(); await expect(page.locator('#gerar')).not.toHaveClass(/concluido/); await expect(page.locator('.avanco')).toHaveCSS('opacity', '0'); expect((await numbers(page)).map(Number)).toEqual(real.numbers);
});

test('falhas mostram a mensagem certa e preservam a escolha', async ({ page }) => {
  await ready(page); await page.selectOption('#quantidade', '9'); let reply: any;
  await page.route('**/api/v1/simulations', (r) => r.fulfill(reply));
  reply = err('ENGINE_UNAVAILABLE', 'Não conseguimos gerar agora. Tente novamente.', 503); await page.click('#gerar');
  await expect(page.locator('#falha')).toContainText('Não conseguimos gerar agora'); await expect(page.locator('#tentar')).toBeVisible(); await expect(page.locator('#quantidade')).toHaveValue('9');
  reply = err('UNSUPPORTED_NUMBER_COUNT', 'Esta quantidade de dezenas ainda não está disponível.', 422); await page.click('#gerar'); await expect(page.locator('#quantidade-ajuda')).toContainText('ainda não está disponível');
  reply = err('DRAW_CLOSED', 'Este concurso já foi encerrado. Confirme a nova data.', 409); await page.click('#gerar'); await expect(page.locator('#data-ajuda')).toContainText('já foi encerrado'); await expect(page.locator('#data')).toBeFocused();
  reply = err('RATE_LIMITED', 'Aguarde um instante para simular novamente.', 429, { 'retry-after': '1' }); await page.click('#gerar'); await expect(page.locator('#falha')).toContainText('Aguarde um instante'); await expect(page.locator('#gerar')).toBeDisabled(); await expect(page.locator('#gerar')).toBeEnabled({ timeout: 4000 });
  await expect(page.locator('#quantidade')).toHaveValue('9'); await expect(page.locator('#resultado')).toBeHidden();
});

test('fonte indisponível não inventa data e permite recarregar', async ({ page }) => {
  let down = true;
  await page.route('**/api/v1/draws/upcoming', (r) => (down ? r.fulfill(err('SOURCE_UNAVAILABLE', 'Não foi possível confirmar o próximo concurso. Tente novamente mais tarde.', 503)) : r.continue()));
  await page.goto('/'); await expect(page.locator('#falha')).toContainText('Não foi possível confirmar'); await expect(page.locator('#gerar')).toBeDisabled();
  down = false; await page.click('#tentar'); await expect(page.locator('#gerar')).toBeEnabled(); await expect(page.locator('#falha')).toBeHidden();
});

test('copiar, baixar e compartilhar usam a mesma combinação', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); await ready(page); await reject(page); await generate(page, 15);
  const n = await numbers(page), clip = () => page.evaluate(() => navigator.clipboard.readText()); let shares = 0;
  page.on('request', (r) => { if (r.url().endsWith('/api/v1/shares')) shares++; });
  await page.click('#copiar'); await expect(page.locator('#estado')).toHaveText('Números copiados.'); expect(await clip()).toBe(n.join(' '));
  await page.click('#abrir-opcoes'); await expect(page.locator('#aviso-link')).toContainText('Quem tiver o link poderá vê-los');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-card=story]')]); expect(dl.suggestedFilename()).toMatch(/^gatosena-concurso-\d+-story\.png$/); expect(shares).toBe(0);
  await context.route('https://wa.me/**', (r) => r.fulfill({ body: 'ok' }));
  const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#zap')]); await pop.waitForURL('https://wa.me/**');
  const text = new URL(pop.url()).searchParams.get('text')!; expect(text).toContain(n.join(', ')); expect(text).toMatch(/\/s\/[\w-]{22}$/); await pop.close();
  await page.click('#copiar-link'); await expect(page.locator('#estado')).toHaveText('Link copiado.'); expect(shares).toBe(1);
  const url = await clip(); expect(text.endsWith(url)).toBe(true);
  const other = await (await context.browser()!.newContext()).newPage(); const res = await other.goto(url); expect(res!.headers()['x-robots-tag']).toContain('noindex');
  expect(await other.locator('.dezenas li').allTextContents()).toEqual(n); await expect(other.getByRole('button', { name: 'Remover link compartilhado' })).toBeHidden();
  const meta = (p: string) => other.locator(`meta[property="og:${p}"]`).getAttribute('content');
  expect(await meta('title')).toBe('Minha combinação para a Mega-Sena | GatoSena'); expect(await meta('url')).toBe(url); expect((await other.request.get((await meta('image'))!)).headers()['content-type']).toBe('image/png');
  await other.getByRole('link', { name: 'Simular a minha' }).click(); await expect(other.locator('#gerar')).toBeEnabled(); expect(new URL(other.url()).search).toBe('');
  await page.click('#remover'); await expect(page.locator('#estado')).toHaveText('Link removido.'); expect((await other.goto(url))!.status()).toBe(410); await expect(other.locator('h1')).toContainText('não está mais disponível');
});

/** Troca o Google por um script local que grava os cookies dele. A política de segurança do site continua valendo. */
const fakeGoogle = async (page: Page) => {
  const loads: string[] = []; page.on('request', (r) => { if (!r.url().startsWith('http://localhost:4401/') && r.url().startsWith('http')) loads.push(r.url()); });
  await page.route((u) => u.host !== 'localhost:4401', (r) => r.fulfill({ contentType: 'text/javascript', body: "document.cookie='_ga=GA1.1.1; path=/'; document.cookie='_ga_ABC123=GS2.1; path=/';" }));
  return loads;
};
const commands = (page: Page) => page.evaluate(() => ((window as any).dataLayer ?? []).map((x: any) => JSON.parse(JSON.stringify([...x]))) as any[][]);
const names = async (page: Page) => (await page.context().cookies()).map((c) => c.name);

test('métricas e Google Analytics só começam depois do aceite, sem anúncios', async ({ page }) => {
  const sent: string[] = []; page.on('request', (r) => { if (r.url().includes('/api/events')) sent.push(r.postDataJSON().event); });
  const google = await fakeGoogle(page);
  await ready(page); await generate(page); await reject(page); await page.selectOption('#quantidade', '7'); await generate(page, 7);
  expect(sent).toEqual([]); expect(google).toEqual([]); expect(await commands(page)).toEqual([]);
  await page.locator('footer [data-consent-open]').click(); await page.locator('[data-metrics]').check(); await page.click('[data-save]');
  await expect.poll(() => names(page)).toContain('_ga_ABC123'); expect(google).toEqual(['https://www.googletagmanager.com/gtm.js?id=GTM-TESTE']);
  expect((await commands(page)).slice(0, 4)).toEqual([
    ['consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }], ['consent', 'update', { analytics_storage: 'granted' }],
    ['set', { page_location: 'http://localhost:4401/', page_referrer: '' }], ['js', expect.any(String)]]);
  await page.selectOption('#quantidade', '8'); await generate(page, 8); await expect.poll(() => sent).toEqual(['simulation_succeeded']); expect((await commands(page)).at(-1)).toEqual(['event', 'simulation_succeeded', {}]);
  await page.locator('footer [data-consent-open]').click(); await page.locator('[data-metrics]').uncheck(); await page.click('[data-save]');
  expect((await commands(page)).at(-1)).toEqual(['consent', 'update', { analytics_storage: 'denied' }]); expect((await names(page)).filter((n) => n.startsWith('_ga'))).toEqual([]);
  expect(await page.evaluate(() => (window as any)['ga-disable-G-ABC123'])).toBe(true);
  await page.selectOption('#quantidade', '9'); await generate(page, 9); await page.goto('/sobre'); await page.waitForLoadState('networkidle'); expect(sent).toHaveLength(1); expect(google).toHaveLength(1);
});

test('escolha anterior ao Google Analytics é pedida de novo, e a recusa é respeitada', async ({ page, context }) => {
  const google = await fakeGoogle(page), choice = (value: string) => context.addCookies([{ name: 'gatosena_consent', value, url: 'http://localhost:4401' }]), box = page.locator('#consent');
  await choice('metricas'); await page.goto('/sobre'); await expect(box).toBeVisible(); await choice('necessarios'); await page.reload(); await expect(box).toBeHidden(); expect(google).toEqual([]);
  await choice('analytics'); await page.goto('/s/codigo-do-link?utm_source=x'); await expect(box).toBeHidden(); await expect.poll(() => google).toHaveLength(1);
  expect((await commands(page))[2]![1].page_location).toBe('http://localhost:4401/s/?utm_source=x');
});

test('só as páginas públicas liberam o Google', async ({ request }) => {
  const h = async (p: string) => (await request.get(p)).headers(), site = await h('/'), admin = await h('/admin/entrar');
  expect(site['content-security-policy']).toContain("script-src 'self' https://www.googletagmanager.com;"); expect(site['cross-origin-opener-policy']).toBeUndefined();
  expect(admin['content-security-policy']).not.toContain('google'); expect(admin['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
});

test('jornada completa pelo teclado', async ({ page }) => {
  await ready(page); await reject(page); await page.locator('#data').focus(); await page.keyboard.press('Tab'); await expect(page.locator('#quantidade')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#gerar')).toBeFocused(); await page.keyboard.press('Enter'); await expect(page.locator('#resultado-titulo')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#copiar')).toBeFocused();
});

for (const path of ['/', '/mega-da-virada', '/numeros-mais-sorteados', '/sobre', '/contato', '/termos', '/privacidade', '/cookies', '/apoio', '/admin/entrar', '/nao-existe']) test(`acessibilidade e SEO: ${path}`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); const res = await page.goto(path); expect(res!.status()).toBe(path === '/nao-existe' ? 404 : 200);
  if (path === '/') { await expect(page.locator('#gerar')).toBeEnabled(); await generate(page, 20); await page.click('#abrir-opcoes'); }
  const r = await new AxeBuilder({ page: page as any }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
  await expect(page.locator('h1')).toHaveCount(1); expect((await page.title()).length).toBeLessThanOrEqual(60); await expect(page).toHaveTitle(/GatoSena/);
});

test('conteúdo essencial está no HTML, sem JavaScript', async ({ request }) => {
  const html = await (await request.get('/')).text();
  for (const t of ['<title>Gerador de números da Mega-Sena | GatoSena</title>', 'Simule seu próximo jogo da Mega-Sena</h1>', 'Preciso pagar?', 'lang="pt-BR"', '1 em 50.063.860', 'Quantos números posso marcar', '232.560', 'Próximo concurso da Mega-Sena']) expect(html).toContain(t);
  expect(html.match(/rel="canonical" href="([^"]+)"/)![1]).toBe('http://localhost:4401/');
  const ld = JSON.parse(html.match(/application\/ld\+json">(.+?)<\/script>/s)![1]!); expect(ld['@graph'].map((x: any) => x['@type'])).toEqual(['Organization', 'WebSite', 'WebApplication', 'FAQPage']);
  expect(html).toContain('<meta name="google-adsense-account" content="ca-pub-3627969882208320">'); expect(html).not.toContain('googlesyndication');
  expect(await (await request.get('/admin/entrar')).text()).not.toContain('google-adsense-account');
  expect(await (await request.get('/ads.txt')).text()).toBe('google.com, pub-3627969882208320, DIRECT, f08c47fec0942fa0\n');
  const r = await request.get('/sobre/', { maxRedirects: 0 }); expect(r.status()).toBe(301); expect(r.headers().location).toBe('/sobre');
});

test('páginas de histórico usam os concursos oficiais', async ({ request }) => {
  const top = await (await request.get('/numeros-mais-sorteados')).text(); for (const t of ['3.099 concursos', '365 vezes', '250 vezes']) expect(top).toContain(t);
  const virada = await (await request.get('/mega-da-virada')).text(); for (const t of ['10 e 33, em 5 das 17 edições', '09 13 21 32 33 59', '10 27 40 46 49 58']) expect(virada).toContain(t);
});
