# GatoSena

Simulador gratuito da Mega-Sena. A pessoa escolhe a data do sorteio e de 6 a 20 dezenas, recebe uma combinação e pode copiar, baixar uma imagem ou compartilhar um link.

O requisito completo está em [`docs/`](docs/GatoSena_Requisito_Final_Desenvolvimento_v4_20261229.md).

## Rodar no computador

Precisa de Node 22.12 ou mais novo. Não precisa instalar banco: sem `DATABASE_URL`, o projeto usa um Postgres embutido em `.data/`.

```bash
npm install
cp .env.example .env
npm run dev
```

O exemplo de ambiente liga um calendário e números **fictícios**, com aviso em todas as páginas e nos cards. Em produção (`APP_ENV=production`) esses dois recursos são recusados pelo código.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run build` e `npm start` | Gera e inicia a versão final (as variáveis precisam estar no ambiente) |
| `npm run check` | Confere os tipos |
| `npm test` | Testes de API, contrato, regras e segurança |
| `npm run test:e2e` | Testes no navegador e de acessibilidade, depois do build |
| `npm run migrate` | Aplica as migrações em `DATABASE_URL` |
| `npm run admin:create -- email` | Cria um administrador com senha e autenticador |
| `npm run brand:build` | Recria todas as versões da marca |

Para testar com um Postgres real, aplique as migrações em um banco descartável e use `TEST_DATABASE_URL=... npx vitest run --no-file-parallelism`. Cada teste cria um banco `gs_teste_*` nesse servidor.

## Como está organizado

| Pasta | Conteúdo |
|---|---|
| `src/pages` | Páginas e rotas da API em `/api/v1` |
| `src/lib` | Regras: concursos, simulação, histórico, links, cards, sessão, administração |
| `src/lib/engine` | Adaptadores do motor e registro das previsões |
| `src/lib/source` | Adaptador da fonte oficial |
| `src/scripts` | JavaScript do navegador, sem framework |
| `motor` | Motor PayDay em Python (`motor/pacote`, sem alteração) e o processo que calcula e registra as previsões |
| `db/migrations` | Estrutura do banco |
| `brand` | Marca em SVG e PNG |

## Documentação

- [Motor e histórico](docs/MOTOR.md)
- [Publicação e operação](docs/OPERACAO.md)
- [SEO e crescimento](docs/SEO.md)
- [Guia da marca](docs/MARCA.md)
- [Relatório de homologação](docs/HOMOLOGACAO.md)
- [Dependências e licenças](docs/DEPENDENCIAS.md)
