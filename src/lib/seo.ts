import { env } from './env';
export const BRAND = 'GatoSena';
export const DESCRIPTOR = 'Simulador da Mega-Sena';
export const TAGLINE = 'Vai que é o seu dia.';
export const HOME_TITLE = 'Gerador de números da Mega-Sena | GatoSena';
export const HOME_DESCRIPTION = 'Escolha a data do sorteio e a quantidade de dezenas. Gere sua combinação para a Mega-Sena, copie os números e compartilhe gratuitamente.';

/** Páginas públicas indexáveis. É a única lista usada pelo sitemap. */
export const INDEXABLE = [
  { path: '/', file: 'index' }, { path: '/mega-da-virada', file: 'mega-da-virada' }, { path: '/numeros-mais-sorteados', file: 'numeros-mais-sorteados' },
  { path: '/sobre', file: 'sobre' }, { path: '/contato', file: 'contato' },
  { path: '/termos', file: 'termos' }, { path: '/privacidade', file: 'privacidade' }, { path: '/cookies', file: 'cookies' },
] as const;
/** Conta do AdSense, pública por natureza. A mesma de public/ads.txt. */
export const ADSENSE_ACCOUNT = 'ca-pub-3627969882208320';
/** Data da última mudança relevante de conteúdo. Atualize ao editar os textos. */
export const CONTENT_UPDATED = '2026-12-30';

const id = (x: string) => `${env.siteUrl}/#${x}`;
export const organization = () => ({
  '@type': 'Organization', '@id': id('organizacao'), name: BRAND, url: `${env.siteUrl}/`, slogan: TAGLINE,
  logo: { '@type': 'ImageObject', url: `${env.siteUrl}/icon-512.png`, width: 512, height: 512 },
  ...(env.operator.email ? { contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', email: env.operator.email, availableLanguage: 'pt-BR' } } : {}),
});
export const website = () => ({
  '@type': 'WebSite', '@id': id('site'), name: BRAND, alternateName: 'Gato Sena', url: `${env.siteUrl}/`,
  inLanguage: 'pt-BR', publisher: { '@id': id('organizacao') },
});
export const webApp = () => ({
  '@type': 'WebApplication', '@id': id('simulador'), name: BRAND, description: HOME_DESCRIPTION, url: `${env.siteUrl}/`, inLanguage: 'pt-BR',
  applicationCategory: 'UtilitiesApplication', operatingSystem: 'Qualquer navegador atual', isAccessibleForFree: true,
  offers: { '@type': 'Offer', price: 0, priceCurrency: 'BRL' }, image: `${env.siteUrl}/og-gatosena.png`, publisher: { '@id': id('organizacao') },
  featureList: ['Escolha do próximo concurso confirmado', 'Combinações de 6 a 20 dezenas', 'Cópia dos números', 'Imagem para Stories', 'Link para compartilhar'],
});
export const faqPage = (items: { q: string; a: string }[]) => ({
  '@type': 'FAQPage', '@id': id('perguntas'), inLanguage: 'pt-BR',
  mainEntity: items.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })),
});
export const breadcrumb = (name: string, path: string) => ({
  '@type': 'BreadcrumbList',
  itemListElement: [{ '@type': 'ListItem', position: 1, name: BRAND, item: `${env.siteUrl}/` }, { '@type': 'ListItem', position: 2, name, item: env.siteUrl + path }],
});

/** Preço oficial da aposta simples, em reais. Confira na CAIXA e atualize a data quando mudar. */
export const BET_PRICE = { brl: 6, checked: '2026-12-30' };
/** O concurso de 31/12 ou 01/01 é a Mega da Virada: não há concurso regular nessas datas. */
export const isVirada = (date: string) => /-(12-31|01-01)$/.test(date);

export const FAQ = [
  { q: 'Como usar o GatoSena?', a: 'Escolha a data do sorteio e a quantidade de dezenas. Toque em “Gerar minha combinação” para ver e copiar os números.' },
  { q: 'O GatoSena registra uma aposta?', a: 'Não. O site gera uma simulação. A combinação exibida não é um bilhete nem um comprovante de aposta.' },
  { q: 'O gerador aumenta a chance de ganhar na Mega-Sena?', a: 'Não. Toda combinação de seis dezenas tem a mesma chance: 1 em 50.063.860. O GatoSena ajuda você a montar o jogo, sem mudar a probabilidade.' },
  { q: 'Quantos números posso marcar na Mega-Sena?', a: 'De 6 a 20 números, entre 1 e 60. Quanto mais números, mais caro fica o jogo na lotérica, porque ele reúne mais grupos de seis dezenas.' },
  { q: 'Posso usar o GatoSena para a Mega da Virada?', a: 'Sim, quando o concurso aparecer na lista de datas. A Mega da Virada também sorteia 6 números entre 60 e aceita de 6 a 20 dezenas.' },
  { q: 'O que mostram os resultados históricos?', a: 'Mostram em quantos concursos já realizados a combinação exibida coincidiu com quatro, cinco ou seis números sorteados, e quais números acertaram em cada um. Não são uma previsão do próximo resultado.' },
  { q: 'Como o GatoSena escolhe os números?', a: 'Modelos estatísticos geram cerca de 3 mil combinações candidatas. Entre elas, o site escolhe a que mais acertou em sorteios anteriores: primeiro conta a sena, depois a quina e depois a quadra. Isso não aumenta a chance no próximo sorteio, que é igual para qualquer combinação do mesmo tamanho.' },
  { q: 'Por que o histórico pode estar indisponível?', a: 'O resumo só aparece quando há resultados oficiais gravados e quando os totais conferem com a contagem de cada número.' },
  { q: 'Por que posso receber os mesmos números ao repetir?', a: 'A mesma configuração preserva a combinação calculada. Copiar, baixar ou compartilhar também mantém os números que você viu.' },
  { q: 'Como compartilhar?', a: 'Use as opções abaixo da combinação para copiar um link, abrir o WhatsApp, compartilhar pelo dispositivo ou baixar uma imagem.' },
  { q: 'Preciso pagar?', a: 'A simulação é gratuita. Um eventual apoio ao projeto é voluntário e não muda o resultado.' },
];

const choose6 = (n: number) => { let r = 1; for (let i = 0; i < 6; i++) r = (r * (n - i)) / (i + 1); return Math.round(r); };
export const TOTAL = choose6(60);
/** Contagem exata: combinações simples de 6 dezenas contidas em cada quantidade. */
export const ODDS = Array.from({ length: 15 }, (_, i) => { const n = i + 6, games = choose6(n); return { n, games, oneIn: Math.round(TOTAL / games) }; });
