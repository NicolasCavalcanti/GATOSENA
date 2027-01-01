# Relatório de homologação

Data: 29/12/2026. Responsável pela execução: Claude Code. Ambiente: servidor local, Chromium e Postgres.

**O site ainda não está homologado para produção.** O motor foi recebido e integrado em 29/12/2026. Faltam o operador, os testes em aparelhos reais e a operação com a fonte oficial.

## Evidências

- Motor: 40 testes do pacote, verificação completa (2.480 seleções do backtest reproduzidas) e 5 testes de aceite pelo caminho usado no site. Exige `MKL_CBWR=COMPATIBLE`, como explica [MOTOR.md](MOTOR.md).
- 50 testes de API, contrato e regras, executados no banco embutido e em um Postgres real.
- 44 execuções no navegador, em celular e computador, com verificação automática de acessibilidade em nove páginas.
- Lighthouse em perfil de celular, no servidor local em modo de produção: desempenho 100, acessibilidade 100, SEO 100 e boas práticas 96. LCP 0,8 s, CLS 0,045 e bloqueio 0 ms. A perda em boas práticas vem do aviso de fonte indisponível, esperado sem concurso confirmado. São medidas de laboratório; os dados de campo só existem com visitas reais.
- Build para Netlify gerado e função executada localmente.

## Critérios de aceite

| ID | Situação | Evidência ou limite |
|---|---|---|
| CA01 | Atendido | Títulos, telas, metadados e cards conferidos |
| CA02 | Atendido | Mascote e logos em `brand/` |
| CA03 | Atendido | 30 versões em SVG e PNG, ícones e `favicon.ico` |
| CA04 | Atendido | Teste no navegador conta exatamente dois campos |
| CA05 | Atendido | Testes de data vencida, encerrada e alterada. Falta operar com a fonte real |
| CA06 | Atendido | Motor PayDay 1.0.0 integrado. Os 15 tamanhos do Ridge foram homologados em ambiente local. Desde 30/12/2026, o público recebe a seleção do site (docs/MOTOR.md) |
| CA07 | Atendido | Teste dos 15 tamanhos, com o motor real e com o programa de teste |
| CA08 | Atendido | Teste compara tela, cópia, mensagem e página. A imagem usa o mesmo registro |
| CA09 | Atendido | Testes de 409 e 503 |
| CA10 | Atendido | Teste com resposta atrasada no navegador |
| CA11 | Atendido | Quatro pedidos simultâneos executam o motor uma vez |
| CA12 | Atendido | Teste com nova versão e nova base. O banco recusa reescrita |
| CA13 | Atendido | Teste das respostas. Nada interno é importado pelo código do navegador |
| CA14 | Substituído | Desde 30/12/2026, o quadro mostra a combinação exibida contra todos os concursos realizados, por requisito do dono do projeto ([MOTOR.md](MOTOR.md)). Testes de 6 a 20 dezenas com os 3.099 concursos, no servidor e no navegador |
| CA15 | Atendido | Restrição no banco e teste com zeros |
| CA16 | Atendido | Teste de histórico ausente |
| CA17 | Atendido | 6, 9, 15 e 20 vistos nos três formatos. Teste geométrico de 6 a 20 |
| CA18 | Atendido | O domínio só aparece no card em produção |
| CA19 | Atendido | Teste no navegador e na API |
| CA20 | Atendido | Aviso ao lado dos botões que criam o link |
| CA21 | Atendido | Página e imagem leem o registro gravado |
| CA22 | Atendido | Teste com duas sessões e números iguais |
| CA23 | Atendido | Teste de leitura, card e link com outra sessão |
| CA24 | Atendido | Teste de resposta pública e endereço. No banco fica só o hash e uma cópia cifrada por 24 horas |
| CA25 | Atendido | Teste de página, API e imagem após remover e expirar |
| CA26 | Atendido | Teste de encerrado e remarcado |
| CA27 | Atendido | Teste do endereço `wa.me`, sem envio |
| CA28 | Parcial | Alternativas e cancelamento no código. Falta testar o seletor em aparelhos reais |
| CA29 | Atendido | Download e compartilhador, sem promessa de postagem |
| CA30 | Atendido | Testes feitos recusando opcionais |
| CA31 | Atendido | Teste confere que nada sai antes da escolha, nem para o Google Analytics, e que retirar o aceite apaga os cookies dele |
| CA32 | Atendido | Começam desligadas, e o painel recusa ligar sem fornecedor |
| CA33 | Não se aplica ainda | Nenhum anúncio existe. O espaço será criado com o fornecedor |
| CA34 | Parcial | Registro único e estorno testados. Falta o prestador |
| CA35 | Atendido | Teste com 20 dezenas em 360, 390, 768 e 1440 px |
| CA36 | Parcial | Verificação automática sem falhas, teclado e movimento reduzido. Falta ouvir com leitor de tela |
| CA37 | **Pendente** | Testado só em Chromium. Falta Safari no iPhone, Chrome em Android real e Firefox |
| CA38 | Atendido | Testes de 409, 410, 429, 503 e prazo esgotado |
| CA39 | Atendido | Eventos separados. Os do navegador dependem de consentimento |
| CA40 | Atendido | Teste com robôs do WhatsApp e do Facebook |
| CA41 | Atendido | Testes de sitemap, robots, canonical e noindex |
| CA42 | Parcial | Atualização com falha testada, volta de versão disponível. Falta ensaiar a restauração do banco |
| CA43 | **Pendente** | Páginas prontas. O responsável decidiu publicar sem nome nem documento. O requisito (24.2) e a LGPD pedem um controlador identificado. Falta revisão jurídica |
| CA44 | Atendido | Lista abaixo e “Pendências para publicar” em `/admin` |
| CA45 | Atendido | Respostas validadas contra o contrato OpenAPI |
| CA46 | Atendido | Lista de concursos com as dezenas que coincidiram, no próprio quadro. A avaliação interna guarda a base por concurso dos 620 concursos do backtest |

## Dependências abertas

| Dependência | Responsável | Efeito |
|---|---|---|
| Variável `MOTOR_SITE_URL` e segredo `MOTOR_TOKEN` no GitHub | Nico | Sem eles, o motor não calcula os próximos concursos |
| DNS de gatosena.com.br, já registrado | Nico | Impede a publicação definitiva |
| Nome do responsável | Nico | Decidiu lançar sem nome. Contraria o requisito e a LGPD |
| Hospedagem e banco | Netlify e Supabase autorizados por Nico | Impede a publicação |
| Condições de uso da fonte oficial | Dev verifica, Nico valida | Sem fonte, a confirmação é manual |
| Prestador de apoio e conta de anúncios | Nico | Bloqueiam só a monetização |
