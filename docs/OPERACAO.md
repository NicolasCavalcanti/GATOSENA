# Publicação e operação

## Publicar

1. Registre `gatosena.com.br` e aponte para a hospedagem tanto `www.gatosena.com.br`, o endereço oficial do site, quanto `gatosena.com.br`, que redireciona para ele.
2. Crie um Postgres. Todas as tabelas ficam no esquema `gs`, fora do `public`. Em provedores com API automática, não exponha esse esquema.
3. Defina as variáveis de [`.env.example`](../.env.example) no painel da hospedagem, com `APP_ENV=production`, `SITE_URL=https://www.gatosena.com.br` e `CONTACT_EMAIL=gatosenasite@gmail.com`. No Netlify, elas precisam do escopo Functions.
4. Rode `npm run migrate`.
5. Rode `npm run admin:create -- seu@email` com `ADMIN_PASSWORD` no ambiente. O painel pede só e-mail e senha: o código do autenticador foi retirado em 29/12/2026 por decisão do titular do projeto, diferente da “autenticação forte” do requisito. Use uma senha exclusiva. Outra opção é gravar um convite em `gs.admin_invites`: a pessoa cria a própria senha em `/admin/convite?t=...`.
6. Publique. `netlify.toml` já traz o build e a rotina de 5 minutos. Em outro servidor Node, use `npm run build` e `npm start` atrás de um proxy com HTTPS e compressão, e chame `POST /api/internal/cron` a cada 5 minutos com `Authorization: Bearer CRON_SECRET`.
7. Em `/admin`, resolva a lista “Pendências para publicar”.

Ambientes que não são de produção ficam bloqueados para buscadores.

**Créditos da Netlify.** Cada publicação em produção gasta 15 créditos. O plano grátis tem 300 por mês, sem recarga, e o Personal, em uso desde 30/12/2026, tem 1.000. Junte as mudanças em uma publicação só e teste antes em ambiente local. Quando os créditos terminam, a Netlify recusa a publicação com “Skipped due to account credit usage exceeded” e, pela [regra dela](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/), tira o site do ar até o ciclo seguinte ou a troca de plano. Publique a partir de uma cópia limpa do commit (`git archive <commit> | tar -x -C <pasta>`): o arquivo `.git` de um `git worktree` faz a montagem falhar.

## Google Analytics

Pedido do dono do projeto em 30/12/2026. O contêiner `GTM-NDC3T4Z9` do Tag Manager carrega a propriedade `G-RTJ7WQ3PDG`. O código fica em `src/scripts/consent.ts`, e o contêiner, em `src/lib/env.ts`. Fora de produção, só carrega com a variável `GTM_ID`.

- **Só depois do “Aceitar”.** Antes da escolha, nada do Google é carregado (seção 18.1 e CA31 do requisito). Por isso, o Analytics mostra menos visitas do que o site recebe. O uso para anúncios fica sempre negado. Quem retira o aceite para de ser medido e fica sem os cookies `_ga`.
- **O que é enviado.** Páginas vistas, rolagem e cliques para fora, que o Analytics coleta sozinho, e os eventos de `CLIENT_EVENTS` (`src/lib/metrics.ts`), como `simulation_succeeded` e `copy_numbers_succeeded`. Os números da combinação e o código dos links compartilhados não são enviados.
- **Como conferir.** Abra o site, clique em “Aceitar” e veja Relatórios > Tempo real no Analytics. No [Tag Assistant](https://tagassistant.google.com), conecte o endereço do site e clique em “Aceitar” na janela que abrir. O “Testar instalação” do Analytics só tem como achar a tag em um navegador que já aceitou os cookies do site. Se ele não achar, vale o Tempo real.
- **No ar desde 30/12/2026, 17:42 UTC.** Conferido em www.gatosena.com.br: nenhum pedido ao Google sem escolha ou com recusa; com o aceite, a tag carrega e envia `page_view` e `simulation_succeeded` para `G-RTJ7WQ3PDG`, com os usos para anúncios negados.
- **Outras tags no Tag Manager.** A política de segurança em `src/middleware.ts` libera só o Google Analytics. HTML personalizado e outros fornecedores são bloqueados. Para incluir um, libere o endereço, atualize Privacidade e Cookies e peça a escolha de novo.

## Rotina dos concursos

A resposta da CAIXA usada aqui traz a data do próximo concurso, mas não o horário do sorteio. O horário mudou mais de uma vez em 2026, então o site não o presume: **um administrador confirma o horário de cada concurso** em `/admin`. Até lá, o concurso não aparece.

**A fonte recusa a hospedagem.** Em 29/12/2026, `servicebus2.caixa.gov.br` respondeu 403 às consultas do ambiente de desenvolvimento e também às da Netlify, os dois nos Estados Unidos. O leitor foi testado com uma resposta oficial arquivada no pacote do motor. Enquanto a recusa continuar, use “Atualizar com a resposta oficial da CAIXA” em `/admin` depois de cada sorteio: abra o link oficial no seu navegador, copie tudo e cole. Isso grava o resultado, o rateio, o próximo concurso, a estimativa e o acumulado. A rotina automática continua tentando a cada poucos minutos e volta a funcionar sozinha se a CAIXA aceitar.

### Tarefa agendada

Uma tarefa no Claude roda depois dos sorteios (terça e quinta às 23h17, domingo às 13h17, horário de Brasília). Ela **não lê a CAIXA**, que recusa consultas automáticas, e não deve buscar outro caminho até ela.

1. Veja em `gs.draws` o concurso `upcoming` mais antigo. Se o sorteio ainda não passou, confira só o passo 5 e termine.
2. Procure o resultado em **dois veículos independentes** que publiquem os números da CAIXA. Dezenas, data, ganhadores e valores de quina e quadra, e data e horário do próximo concurso precisam ser iguais nos dois. Estimativa e acumulado podem faltar, mas não divergir. Na dúvida, não grave. Se um veículo não trouxer tudo, junte outro e liste todos em `links`.
3. Grave com `select gs.registrar_resultado('{...}'::jsonb)`: `numero`, `data`, `dezenas`, `via` (nomes dos veículos, mostrados no site), `links`, `arrecadacao`, `rateio` (`quina_ganhadores`, `quina_valor`, `quadra_ganhadores`, `quadra_valor`), `proxima_data`, `proxima_hora`, `estimativa`, `acumulado`. A função recusa concurso fora de ordem, data diferente da cadastrada e resultado diferente do gravado.
4. Datas e horários mudam em feriados: use os publicados, nunca o calendário padrão.
5. Rode `motor/calcular.py` com `MOTOR_SITE_URL`, `MOTOR_TOKEN` e `MKL_CBWR=COMPATIBLE`, a menos que o GitHub Actions já tenha calculado. Sem o token no ambiente, crie uma credencial temporária, sem publicar o site: gere 32 bytes aleatórios, use o valor em `MOTOR_TOKEN` e grave só o SHA-256 dele em `gs.settings`, com a chave `motor_token` e o valor `{"sha256": "...", "expiresAt": "..."}`, com validade de um dia. Se a conexão cair no meio, rode de novo: o que já foi gravado não é refeito.
6. Confira a página inicial e uma geração. Se algo falhar depois das novas tentativas, peça a Nico para colar a resposta oficial no painel.

A tarefa grava no banco e usa a API do site, então não precisa de publicação. Se a Netlify pausar o site, o resultado é gravado, mas o cálculo do concurso seguinte espera o site voltar.

Entre o sorteio e a gravação, o site não gera combinações, porque ainda não há previsão para o concurso seguinte.

### Prêmio, quina e quadra na página inicial

- **Prêmio estimado da sena** é o valor da CAIXA (`valorEstimadoProximoConcurso`), com a data em que foi gravado. Sem ele para o concurso, o quadro não aparece.
- **Quina e quadra** são estimativas do GatoSena por aposta premiada, para uma aposta de 6 dezenas, porque a CAIXA não as divulga antes do sorteio. A conta é preço da aposta × parte da arrecadação paga à faixa × 1/chance (1 em 154.518 e 1 em 2.332). Como o total da faixa e o número esperado de ganhadores crescem juntos, a arrecadação sai da conta. O valor real varia com os números sorteados.
- **Mega da Virada.** Do rateio da arrecadação do concurso, 90% vão para a sena, 5% para a quina e 5% para a quadra (regra dada pelo titular em 30/12/2026, a mesma da [Band](https://www.band.com.br/economia/loterias/como-a-caixa-divide-o-premio-da-mega-da-virada-entre-sena-quina-e-quadra)). A quina paga 30% de imposto de renda, e a quadra é isenta ([IstoÉ Dinheiro](https://istoedinheiro.com.br/mega-sena-quadras-quinas-entenda-premio)). No concurso 3100:
  - quina: R$ 6,00 × 41,68% × 5% × 70% × 154.518 = R$ 13.525;
  - quadra: R$ 6,00 × 41,68% × 5% × 2.332 = R$ 292.
- **Conferência com 2025** (concurso 2955, [R$ 3.052.431.720,00 arrecadados](https://bnldata.com.br/mega-da-virada-2025-premia-6-apostas-com-r-181-892-88109-milhoes-para-cada-uma/), 43,79% para prêmios): a regra dá R$ 46.783.095 para toda a quina e R$ 66.832.993 para toda a quadra. A CAIXA pagou R$ 46.783.098 e R$ 66.830.359. Por aposta, saiu menos que a média (R$ 11.931,42 e R$ 216,76), porque houve mais ganhadores que o esperado.
- **Parte da arrecadação que vira prêmio.** A MP 1.407/2026 baixou de 43,79% para 41,68% ([Migalhas](https://www.migalhas.com.br/quentes/471234/entenda-como-mp-pode-reduzir-premio-da-mega-da-virada-em-r-40-milhoes)), e o rateio oficial do concurso 3099 já segue o número novo. A Mega da Virada de 2026 (concurso 3100) ainda foi paga com 43,79%: sobre R$ 2.559.723.666,00 arrecadados, a regra dá R$ 129.299.651,00 por sena, R$ 20.358,90 por quina e R$ 408,79 por quadra, e a CAIXA pagou os mesmos valores, com um centavo a menos na quadra. Antes da próxima Mega da Virada, confira qual percentual vale e ajuste `VIRADA.gross`.
- **Concursos comuns** usam a parte paga no último concurso comum, calculada do rateio e da arrecadação oficiais. A Mega da Virada não serve de base, porque divide o rateio de outro jeito.
- O valor acumulado e o total da quina e da quadra saíram do quadro em 30/12/2026, por pedido do titular. O acumulado continua gravado em `gs.draw_money`, mas não entra na conta.
- O preço, os percentuais e o imposto ficam em `src/lib/prizes.ts`. Revise quando a regra mudar.

A chave “Confirmação manual vale até o sorteio”, em `/admin`, evita repetir a confirmação a cada 30 minutos. Ela muda a regra da seção 15.6 do requisito e foi aprovada em 30/12/2026 pelo titular do projeto. Está ligada no banco atual; em um banco novo começa desligada e precisa ser ligada.

- A data é conferida a cada 30 minutos, ou a cada 5 minutos entre duas horas antes e duas horas depois do sorteio.
- Se a confirmação vencer e a fonte falhar, novas gerações param. O que já foi emitido continua no ar.
- Se a data mudar, o horário precisa ser confirmado de novo.
- Se um resultado recebido divergir do gravado, a atualização é recusada e registrada na auditoria.
- Com a fonte fora do ar, a confirmação manual vale pelos mesmos 30 ou 5 minutos.

Antes de depender da fonte, confira as condições de uso e se a hospedagem consegue acessá-la.

## Problemas comuns

| Sinal | O que fazer |
|---|---|
| Geração incorreta | Desative “Geração” em `/admin`, retire a versão e publique a anterior |
| Links com problema | Desative “Compartilhamento” ou invalide o resultado |
| Fonte falhando | Veja o erro em `/admin`, confirme o concurso à mão e importe resultados em JSON |
| Suspeita de vazamento | Troque `APP_SECRET`, `CRON_SECRET` e `ENGINE_TOKEN`. Trocar `APP_SECRET` exige recriar os administradores |

## Cópias de segurança

Faça cópia diária do banco com retenção de até 30 dias e guarde fora do servidor principal. Para restaurar:

1. Restaure em um banco novo.
2. Reaplique as remoções de links posteriores à cópia. Exporte antes: `select public_id, revoked_at from gs.shares where revoked_at is not null`.
3. Rode `npm run migrate` e chame a rotina para aplicar a retenção.
4. Troque `DATABASE_URL`.

A restauração ainda precisa ser ensaiada no provedor escolhido.

## Registros técnicos

O servidor escreve JSON sem IP, sessão, credencial ou números. Configure 30 dias de retenção na hospedagem. Verifique com apoio jurídico se o operador precisa guardar registros de acesso por seis meses (Marco Civil, art. 15).

## Apoio e anúncios

As duas chaves começam desligadas, e o painel recusa ligá-las sem fornecedor. Para o apoio, implemente `SupportProvider` em `src/lib/support.ts` com o prestador escolhido: criação da cobrança, verificação do aviso e a escolha do valor em `/apoio`. O registro único por aviso e o tratamento de estorno já existem.

Os anúncios serão do Google AdSense. A propriedade do site é comprovada pela metatag `google-adsense-account` em `src/layouts/Base.astro` e por `public/ads.txt`, que não carregam nada do Google no navegador. No AdSense, escolha o método "Metatag" ou "Snippet do ads.txt", não "Snippet de código". Depois da aprovação, falta criar o bloco de anúncios na conta, criar o espaço na página inicial, incluir a categoria no consentimento e liberar os domínios na política de conteúdo em `src/middleware.ts`.
