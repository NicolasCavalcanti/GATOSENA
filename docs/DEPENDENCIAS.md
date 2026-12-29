# Dependências diretas e licenças

| Pacote | Versão | Licença | Uso |
|---|---|---|---|
| @astrojs/netlify | 8.3.1 | MIT | Produção |
| @astrojs/node | 11.2.3 | MIT | Produção |
| @resvg/resvg-js | 2.6.2 | MPL-2.0 | Produção |
| astro | 7.5.4 | MIT | Produção |
| isbot | 5.2.10 | Unlicense | Produção |
| jose | 6.3.1 | MIT | Produção |
| opentype.js | 2.0.2 | MIT | Produção |
| otpauth | 9.6.0 | MIT | Produção |
| pg | 8.23.1 | MIT | Produção |
| @astrojs/check | 0.9.12 | MIT | Desenvolvimento |
| @axe-core/playwright | 4.14.1 | MPL-2.0 | Desenvolvimento |
| @electric-sql/pglite | 0.6.4 | Apache-2.0 | Desenvolvimento |
| @fontsource/inter | 6.0.1 | OFL-1.1 | Desenvolvimento |
| @fontsource/sora | 6.0.1 | OFL-1.1 | Desenvolvimento |
| @playwright/test | 1.63.0 | Apache-2.0 | Desenvolvimento |
| @types/node | 26.6.12 | MIT | Desenvolvimento |
| @types/pg | 8.23.1 | MIT | Desenvolvimento |
| ajv | 8.21.0 | MIT | Desenvolvimento |
| ajv-formats | 3.0.1 | MIT | Desenvolvimento |
| sharp | 0.35.6 | Apache-2.0 | Desenvolvimento |
| svgo | 4.1.0 | MIT | Desenvolvimento |
| typescript | 6.0.3 | Apache-2.0 | Desenvolvimento |
| vitest | 5.1.2 | MIT | Desenvolvimento |
| yaml | 2.9.1 | ISC | Desenvolvimento |

Fontes Inter e Sora: SIL Open Font License 1.1, com os avisos em `licenses/`.

## Alertas conhecidos

Em 29/12/2026, `npm audit --omit=dev` lista 16 alertas (13 moderados e 3 altos) em dependências indiretas do Astro e do adaptador do Netlify, como `tar`, `domutils` e `minimatch`. Elas são usadas para gerar o site e não entram na função publicada (conferido no build para Netlify), e o npm só oferece correção trocando versões principais. Atualize o Astro e o adaptador quando publicarem a correção.
