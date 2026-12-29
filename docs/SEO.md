# SEO e crescimento

## O que já está no site

- HTML completo no servidor: título, H1, instruções, tabela e perguntas aparecem sem JavaScript.
- Um endereço por página: domínio canônico, sem barra final, com redirecionamento 301.
- `sitemap.xml` só com as seis páginas indexáveis e `robots.txt` que libera as prévias de links.
- Dados estruturados `Organization`, `WebSite`, `WebApplication`, `FAQPage` e `BreadcrumbList`, sem avaliações ou números inventados. O Google encerrou o destaque visual de perguntas frequentes em 2026, então `FAQPage` serve só para descrever o conteúdo.
- Conteúdo próprio na página inicial sobre como gerar números, próximo concurso e probabilidades de 6 a 20 dezenas.
- Links compartilhados com imagem, título e texto próprios, em `noindex`, para gerar visitas sem criar milhares de páginas parecidas.
- Fontes reduzidas e locais, CSS embutido e cerca de 12 KB de JavaScript próprio antes da compressão.

## Fazer no lançamento

1. Definir `SITE_URL=https://www.gatosena.com.br` e `APP_ENV=production`.
2. Criar a propriedade no Google Search Console e no Bing Webmaster Tools. Os códigos entram em `GOOGLE_SITE_VERIFICATION` e `BING_SITE_VERIFICATION`.
3. Enviar `https://www.gatosena.com.br/sitemap.xml`.
4. Conferir a prévia de um link real no WhatsApp e no Facebook.
5. Usar o mesmo nome, imagem e endereço nos perfis sociais.

## Acompanhar

No Search Console, observe as consultas com “gerador de números da mega-sena” e “simulador da mega-sena”, a taxa de cliques e os Core Web Vitals. Em `/admin`, observe a intenção de compartilhar e a conversão de quem recebe um link. Atualize `CONTENT_UPDATED` em `src/lib/seo.ts` quando o texto mudar de verdade.

Não há promessa de posição. Novas páginas de conteúdo ficam fora do escopo atual e dependem de decisão do responsável.
