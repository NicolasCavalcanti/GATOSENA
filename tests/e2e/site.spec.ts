import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const ready = async (p: Page) => { await p.goto('/'); await expect(p.locator('#gerar')).toBeEnabled(); };
const reject = (p: Page) => p.getByRole('button', { name: 'Rejeitar não necessários' }).click();
const generate = async (p: Page, n = 6) => { await p.selectOption('#quantidade', String(n)); await p.click('#gerar'); await expect(p.locator('#resultado')).toBeVisible(); };
const numbers = (p: Page) => p.locator('#dezenas .bola').allTextContents();
const err = (code: string, message: string, status: number, headers = {}) => ({ status, headers, json: { error: { code, message, requestId: 'x', ...(code === 'UNSUPPORTED_NUMBER_COUNT' ? { fields: { numberCount: message } } : {}) } } });

test('formulário tem só data e quantidade, e gera uma combinação', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#form select, #form input, #form textarea')).toHaveCount(2);
  await expect(page.locator('#quantidade option')).toHaveCount(15); await expect(page.locator('#quantidade')).toHaveValue('6');
  await ready(page); // no primeiro acesso de um banco vazio, o concurso ainda não estava gravado
  for (const t of ['Próximo sorteio: concurso', 'Prêmio estimado da sena', 'Valor acumulado', 'Quina, estimativa', 'Quadra, estimativa', 'Prêmio e acumulado: CAIXA, dados de']) await expect(page.locator('#premio')).toContainText(t);
  await generate(page);
  const n = await numbers(page); expect(n).toHaveLength(6); expect(n.every((x) => /^\d{2}$/.test(x))).toBe(true); expect(n).toEqual([...new Set(n)].sort());
  await expect(page.locator('#resultado-titulo')).toBeFocused(); await expect(page.locator('#historico')).toContainText('Histórico ainda indisponível');
});

for (const width of [360, 390, 768, 1440]) test(`20 dezenas cabem em ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 }); await ready(page); await reject(page); await generate(page, 20); await page.click('#abrir-opcoes');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(page.locator('#dezenas li')).toHaveCount(20);
  const boxes = await page.locator('#dezenas li').evaluateAll((l) => l.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.right, r.width]; }));
  for (const [l, r, w] of boxes) { expect(l).toBeGreaterThanOrEqual(0); expect(r).toBeLessThanOrEqual(width); expect(w).toBeGreaterThan(40); }
});

test('as contagens dos números e o quadro vêm do mesmo estudo', async ({ page }) => {
  await ready(page);
  await page.route('**/api/v1/simulations', async (r) => {
    const a = await r.fetch(), b = await a.json(), [x, y] = b.numbers;
    b.history = { status: 'available', numberCount: 6, unit: 'draws', sampleSize: 620, periodStart: '2022-05-10', periodEnd: '2026-12-26', updatedAt: '2026-12-30T12:00:00Z', evaluationType: 'exploratory', notice: 'Estudo exploratório.',
      exactMatches: { four: 3, five: 1, six: 0 }, numbers: b.numbers.map((n: number) => ({ number: n, four: n === x ? 2 : 0, five: n === y ? 1 : 0, six: 0 })), bestDraws: [{ number: 2725, date: '2024-05-16', hits: [2, 10, 32, 33, 38] }] };
    await r.fulfill({ status: a.status(), json: b });
  });
  await generate(page);
  await expect(page.locator('#dezenas li').nth(0)).toContainText('Quadra2'); await expect(page.locator('#dezenas li').nth(1)).toContainText('Quina1');
  await expect(page.locator('#contagem-nota')).toContainText('620 concursos passados'); await expect(page.locator('#historico dd')).toHaveText(['620', '3', '1', '0']);
  await page.locator('#historico summary').click(); await expect(page.locator('#historico details li')).toHaveText('Concurso 2725, 16/05/2024, quina: 02, 10, 32, 33, 38');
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

test('métricas só saem depois do consentimento', async ({ page }) => {
  const sent: string[] = []; page.on('request', (r) => { if (r.url().includes('/api/events')) sent.push(r.postDataJSON().event); });
  const hosts = new Set<string>(); page.on('request', (r) => { if (r.url().startsWith('http')) hosts.add(new URL(r.url()).host); });
  await ready(page); await generate(page); expect(sent).toEqual([]);
  await reject(page); await page.selectOption('#quantidade', '7'); await generate(page, 7); expect(sent).toEqual([]);
  await page.locator('footer [data-consent-open]').click(); await page.locator('[data-metrics]').check(); await page.click('[data-save]');
  await page.selectOption('#quantidade', '8'); await generate(page, 8); await expect.poll(() => sent).toEqual(['simulation_succeeded']); expect([...hosts]).toEqual(['localhost:4401']);
});

test('jornada completa pelo teclado', async ({ page }) => {
  await ready(page); await reject(page); await page.locator('#data').focus(); await page.keyboard.press('Tab'); await expect(page.locator('#quantidade')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#gerar')).toBeFocused(); await page.keyboard.press('Enter'); await expect(page.locator('#resultado-titulo')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(page.locator('#copiar')).toBeFocused();
});

for (const path of ['/', '/sobre', '/contato', '/termos', '/privacidade', '/cookies', '/apoio', '/admin/entrar', '/nao-existe']) test(`acessibilidade e SEO: ${path}`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); const res = await page.goto(path); expect(res!.status()).toBe(path === '/nao-existe' ? 404 : 200);
  if (path === '/') { await expect(page.locator('#gerar')).toBeEnabled(); await generate(page, 20); await page.click('#abrir-opcoes'); }
  const r = await new AxeBuilder({ page: page as any }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
  await expect(page.locator('h1')).toHaveCount(1); expect((await page.title()).length).toBeLessThanOrEqual(60); await expect(page).toHaveTitle(/GatoSena/);
});

test('conteúdo essencial está no HTML, sem JavaScript', async ({ request }) => {
  const html = await (await request.get('/')).text();
  for (const t of ['<title>Gerador de números da Mega-Sena | GatoSena</title>', 'Simule seu próximo jogo da Mega-Sena</h1>', 'Preciso pagar?', 'lang="pt-BR"', '1 em 50.063.860', 'Próximo concurso da Mega-Sena']) expect(html).toContain(t);
  expect(html.match(/rel="canonical" href="([^"]+)"/)![1]).toBe('http://localhost:4401/');
  const ld = JSON.parse(html.match(/application\/ld\+json">(.+?)<\/script>/s)![1]!); expect(ld['@graph'].map((x: any) => x['@type'])).toEqual(['Organization', 'WebSite', 'WebApplication', 'FAQPage']);
  expect(html).toContain('<meta name="google-adsense-account" content="ca-pub-3627969882208320">'); expect(html).not.toContain('googlesyndication');
  expect(await (await request.get('/admin/entrar')).text()).not.toContain('google-adsense-account');
  expect(await (await request.get('/ads.txt')).text()).toBe('google.com, pub-3627969882208320, DIRECT, f08c47fec0942fa0\n');
  const r = await request.get('/sobre/', { maxRedirects: 0 }); expect(r.status()).toBe(301); expect(r.headers().location).toBe('/sobre');
});
