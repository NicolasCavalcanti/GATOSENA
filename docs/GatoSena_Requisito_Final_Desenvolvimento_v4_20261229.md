# GatoSena — Requisito final para desenvolvimento

**Versão:** 4.0 — 29/12/2026  
**Responsável pelo produto:** Nico  
**Marca definida pelo responsável:** GatoSena  
**Direção visual obrigatória:** gato verde e dourado, com trevo de quatro folhas como elemento complementar.  
**Status:** especificação final do escopo para implementação e homologação.  
**Regra central:** somente data do sorteio e quantidade de dezenas no formulário público.

Este documento consolida as decisões do produto e substitui as versões anteriores. O pacote inclui a referência visual, o contrato OpenAPI e os tokens de design. A implementação deverá atender aos critérios de aceite da seção 22. A imagem é uma referência de direção visual; as regras e os textos deste documento prevalecem sobre detalhes ilustrativos.

As decisões de interface, segurança, retenção e operação descritas como obrigatórias formam o escopo. Metas de desempenho e crescimento precisam ser medidas. Registro do domínio, fornecimento do motor existente, configuração financeira e aprovação da rede de anúncios são dependências operacionais, listadas na seção 24; não são funcionalidades já entregues.

## 1. Visão do produto

Construir o GatoSena como um site gratuito, simples e adaptado ao celular para gerar uma combinação para o próximo concurso escolhido da Mega-Sena. A pessoa confirma a data do sorteio, escolhe a quantidade de dezenas e toca em “Gerar minha combinação”. O sistema apresenta um único conjunto de números, que pode ser copiado, baixado como imagem ou compartilhado.

A metodologia é executada no servidor e permanece interna. A interface não apresenta modelos, fórmulas, pesos, parâmetros ou uma escolha de estratégias. O resultado é acompanhado por um resumo histórico passivo, quando existir avaliação compatível e validada.

A marca será reconhecida pelo gato verde e dourado, acompanhado de um trevo. A assinatura é “Vai que é o seu dia.”. O caráter visual de sorte não constitui afirmação de previsão ou vantagem estatística.

O serviço não recebe apostas, não registra bilhetes, não organiza bolões e não paga prêmios. A monetização prevista é apoio voluntário e publicidade elegível, com ativações independentes da jornada de simulação.

## 2. Escopo consolidado e decisões obrigatórias

| Tema | Definição final |
|---|---|
| Marca | GatoSena, sempre escrita em uma palavra |
| Descritor | Simulador da Mega-Sena |
| Assinatura | Vai que é o seu dia. |
| Identidade | Gato verde-esmeralda e dourado; trevo complementar |
| Domínio pretendido | gatosena.com.br; registro e configuração ainda precisam ser efetivados |
| Público | Adultos, inicialmente no Brasil; comunicação e mídia destinadas a maiores de 18 anos |
| Idioma e fuso do produto | Português brasileiro; America/Sao_Paulo |
| Modalidade | Mega-Sena |
| Entradas do formulário | Data do sorteio e quantidade de dezenas |
| Quantidades exigidas | Todos os inteiros de 6 a 20 no lançamento completo |
| Saída | Uma combinação por execução |
| Geração | Uma combinação preservada por concurso, quantidade, versão do motor e snapshot dos dados |
| Metodologia | Interna, executada no servidor |
| Histórico | Resumo passivo da avaliação compatível, abaixo do resultado |
| Acesso | Sem cadastro obrigatório e sem cobrança pela simulação |
| Compartilhamento | Opcional, por ação explícita após o resultado |
| Receita | Apoio voluntário avulso e anúncios elegíveis, inicialmente desativados |
| Documento técnico complementar | GatoSena_Contrato_API_v1.yaml |

Não fazem parte deste lançamento: outros jogos, escolha manual de dezenas, quantidade de jogos, filtros históricos, seleção de metodologia, tela técnica pública, planos pagos, compra de apostas, conta pessoal, ranking, desafios com prêmio, feed social ou notificações. Qualquer inclusão exige uma alteração de escopo.

A seleção de uma data identifica um concurso oficial. O número do concurso poderá aparecer como informação de apoio, mas não será um terceiro campo. Não confundir a data do sorteio com data de nascimento ou outra data pessoal.

## 3. Objetivos e hipóteses do negócio

O produto deverá entregar uma combinação de maneira rápida, compreensível e visualmente agradável. A marca deve ser reconhecida em um compartilhamento fora do site, e o destinatário deve conseguir chegar à sua própria simulação com pouco esforço.

São hipóteses a validar, e não resultados comprovados:

- A identidade com o gato verde e dourado e o trevo aumenta a identificação do público com o produto.
- Um card com números legíveis e marca reconhecível aumenta a intenção de compartilhar.
- Links que preservam a combinação aumentam a confiança no conteúdo recebido.
- Uma jornada curta favorece a conclusão da simulação.
- O valor percebido e a recorrência podem sustentar contribuições e publicidade.

Não estabelecer previsão de receita ou promessa de crescimento viral sem dados de utilização. Medir resultado exibido, intenção de compartilhar, visitas atribuídas e novas simulações, conforme a seção de mensuração.

## 4. Branding final: gato verde e dourado

### 4.1 Conceito e personalidade

**GatoSena — Vai que é o seu dia.**

O personagem principal é um gato da sorte original, de expressão simpática e confiante. O corpo será predominantemente verde-esmeralda, com áreas douradas visíveis no focinho, peito, parte interna das orelhas, patas ou ponta da cauda. O dourado deve integrar o personagem, e não aparecer apenas em uma moldura externa.

Usar um trevo de quatro folhas no colar ou em uma aplicação secundária. O gato protagoniza a marca; o trevo reforça a identidade de sorte. O mascote poderá ter uma pata levantada e deve funcionar em uma versão reduzida somente com o rosto.

A comunicação é leve e dirigida a adultos. Não usar estética de brinquedo, atividades para crianças, moedas caindo, caça-níqueis, roletas, placares de ganhos ou animação que sugira um prêmio recebido. Não apresentar o personagem como vidente ou como responsável por aumentar a chance de acerto.

### 4.2 Logo e aplicações obrigatórias

**Grafia oficial:** GatoSena. Preservar a mesma escrita no site, cartões, metadados, documentos e perfis. O lettering deve ser robusto, arredondado e legível. As formas finais do símbolo e do lettering precisam ser vetoriais.

O designer/dev deverá entregar:

- Logo horizontal com rosto do gato e nome.
- Composição com mascote completo e nome, para áreas amplas.
- Ícone com rosto do gato para avatar e favicon.
- Versões clara, escura e monocromática.
- Versões com e sem descritor e com e sem assinatura.
- SVGs de produção, PNGs transparentes em tamanhos adequados e favicon multirresolução.
- Aplicações em 16, 32, 48 e 180 px, usando uma versão simplificada quando necessário.
- Manual curto de área de proteção, tamanho mínimo, cores e usos incorretos.

Usar área de proteção inicial de metade da altura do rosto do gato. Validar o ícone simplificado a 16/32 px e o logo horizontal a 120 px. Nesses tamanhos, bigodes, olhos e trevo poderão ser simplificados de maneira consistente; nenhum detalhe poderá comprometer a leitura do nome.

GatoSena é a marca escolhida pelo responsável. A consulta de 29/12/2026 indicou disponibilidade dos domínios gatosena.com.br e gatosena.com. Isso não representa registro concluído ou pesquisa marcária definitiva. Confirmar posse do domínio e realizar a verificação de marca e perfis antes de lançar a identidade comercial.

### 4.3 Referência visual incluída

![Referência visual GatoSena com gato verde e dourado](GatoSena_Branding_Referencia.png)

Esta prancha orienta o estilo do mascote, a composição e a paleta. É uma imagem raster conceitual, não um logo vetorial de produção nem um site implementado. Traços no lugar dos números são placeholders. Cards reais serão renderizados a partir dos dados emitidos pelo sistema.

### 4.4 Paleta e contraste

| Token | Cor | HEX | Uso |
|---|---|---|---|
| brand-primary | Verde-esmeralda | #0B5D3B | Gato, marca, CTA principal e fundos |
| brand-leaf | Verde folha | #169B62 | Detalhes do gato e do trevo |
| brand-gold | Dourado | #D7A83D | Áreas douradas do gato, contornos e detalhes |
| surface | Creme | #FFF8E5 | Fundo principal e círculos das dezenas |
| text-primary | Verde profundo | #123528 | Texto, números e linhas essenciais |
| white | Branco | #FFFFFF | Superfícies auxiliares |

Para cores sólidas, as combinações de referência calculadas são: creme sobre esmeralda, aproximadamente 7,50:1; verde profundo sobre creme, 12,65:1; verde profundo sobre dourado, 6,10:1. Verificar novamente os componentes reais.

Dourado sobre creme tem aproximadamente 2,07:1: usar apenas em decoração, não em texto essencial. Creme sobre verde folha tem aproximadamente 3,36:1: não usar em texto normal pequeno. Gradientes e sombras do mascote são permitidos na ilustração; os componentes interativos devem preservar contraste verificável em todos os estados.

### 4.5 Tipografia e componentes

- **Logo:** lettering original, conforme a referência.
- **Títulos:** Sora 600/700.
- **Interface:** Inter 400/500/600.
- **Dezenas:** Inter 700, com números tabulares e dois dígitos.
- **Fallback:** fonte sem serifa do sistema.

As licenças oficiais consultadas de Sora e Inter são SIL Open Font License 1.1; distribuir os avisos de licença e somente os arquivos necessários. [S16][S17]

Texto de interface a partir de 16 px; campos e CTA principal com altura mínima de 48 px; alvo de toque de 44 px para ações secundárias; espaçamento baseado em múltiplos de 4/8 px. Adotar raio de 12 px em campos, 16 px em botões e 24 px em cartões, ajustando quando a legibilidade exigir.

O CTA usa fundo esmeralda e texto creme. A patinha pode acompanhar o rótulo, sem substituí-lo. Números ficam em círculos ou cápsulas uniformes. A pata, o gato e o trevo nunca ocupam a posição de uma dezena.

### 4.6 Movimento e limites da identidade

Permitir microinterações de 150–250 ms, respeitando movimento reduzido. O gato pode aparecer em um estado de espera real e no resultado, sem atrasar artificialmente a resposta. Não usar contagem regressiva falsa, recompensa por retornar ou mensagens que estimulem recuperar perdas.

Nunca posicionar o mascote apontando para publicidade. Não reproduzir logotipos oficiais da CAIXA ou identidade de outro produto para sugerir vínculo. A assinatura visual deve continuar reconhecível em captura de tela e em miniatura.

## 5. Identidade verbal e textos da interface

Tom próximo, simples e levemente bem-humorado, com o repertório da sorte. Não usar linguagem técnica na jornada pública.

| Local ou estado | Texto padrão |
|---|---|
| Descritor | Simulador da Mega-Sena |
| Assinatura | Vai que é o seu dia. |
| Título principal | Simule seu próximo jogo da Mega-Sena. |
| Apoio ao formulário | Escolha a data e a quantidade de dezenas. |
| Campo 1 | Data do sorteio |
| Campo 2 | Quantidade de dezenas |
| Botão principal | Gerar minha combinação |
| Processamento | Gerando sua combinação… |
| Resultado | Sua combinação está pronta. |
| Copiar | Copiar números |
| Confirmação de cópia | Números copiados. |
| Compartilhar | Compartilhar combinação |
| Convite discreto | Vai mandar a sua para alguém? |
| Download vertical | Baixar card para Stories |
| Download de imagem | Baixar imagem |
| Abrir WhatsApp | Enviar pelo WhatsApp |
| Link | Copiar link |
| Chegada por compartilhamento | Essa é a combinação que compartilharam com você. |
| Ação do destinatário | Simular a minha |
| Resumo histórico | Resultados históricos do estudo |
| Histórico ausente | Histórico ainda indisponível para esta quantidade de dezenas. |
| Falha de geração | Não conseguimos gerar agora. Tente novamente. |
| Fonte indisponível | Não foi possível confirmar o próximo concurso. Tente novamente mais tarde. |
| Limite temporário | Aguarde um instante para simular novamente. |
| Apoio | Apoiar o GatoSena |
| Nota do resultado | Combinação gerada por simulação. Não há garantia de acerto. |

Usar “meus números da sorte” em campanhas ou títulos sociais, sempre acompanhado da identificação de simulação. Usar “Minha combinação” como título padrão do card para manter leitura curta.

Não usar “aposta confirmada”, “bilhete registrado”, “números vencedores”, “lucro garantido” ou indicadores fictícios de confiança. Um clique para compartilhar não deverá produzir mensagem de “envio confirmado” quando o sistema não tiver essa informação.

## 6. Jornada, estados e validação da seleção

1. A pessoa acessa diretamente a página do simulador.
2. O sistema carrega concursos oficiais e preenche a próxima data válida.
3. A pessoa confirma a data ou escolhe outro concurso futuro confirmado.
4. Seleciona de 6 a 20 dezenas; o valor inicial é 6.
5. Aciona “Gerar minha combinação”.
6. Recebe um conjunto de dezenas, data, concurso, aviso curto e ações de copiar/compartilhar.
7. Opcionalmente, consulta o resumo histórico, baixa o cartão, cria um link ou apoia o projeto.

Não exigir cadastro, pagamento, visualização de anúncio ou compartilhamento para concluir a simulação ou copiar os números.

### 6.1 Data e concurso

O campo é um seletor de datas de concursos oficiais confirmados, e não um calendário livre. Se houver uma única data confirmada, apresentar essa única opção. Mostrar a data em dd/mm/aaaa e, como apoio, o número do concurso. O valor enviado à API é o identificador associado à opção.

Adotar **America/Sao_Paulo** para as regras do produto; armazenar instantes em UTC e preservar o deslocamento necessário para apresentação. Não depender do fuso do dispositivo. Não fixar dias da semana, horários comerciais ou concursos futuros por extrapolação.

A geração será permitida até o início oficial confirmado do sorteio, com corte armazenado por concurso. Esse corte não é o prazo de venda de apostas. Se o horário específico não puder ser obtido de forma confiável, o concurso não será servido como disponível até a confirmação por fonte ou administrador autorizado.

Validar o concurso de novo no servidor a cada criação. Se a data tiver mudado ou o concurso tiver encerrado, retornar conflito, atualizar a lista e pedir nova confirmação no próprio campo. Não transferir silenciosamente a solicitação para outro concurso.

### 6.2 Quantidade de dezenas

A faixa exigida no lançamento completo é **6 a 20 dezenas distintas entre 01 e 60**, conforme a modalidade oficial. [S1] O motor deve ser homologado para os quinze tamanhos antes do aceite integral.

Se a integração ainda não suportar um tamanho, o ambiente de homologação deve identificá-lo como indisponível e registrar a dependência. Não preencher dezenas faltantes aleatoriamente. A entrega parcial não equivale ao aceite do lançamento completo.

Usar um seletor com todos os valores, sem destacar uma quantidade maior como recomendação. A resposta contém exatamente a quantidade escolhida, sem repetição, apresentada em ordem crescente e com dois dígitos.

### 6.3 Repetição e idempotência

Para o MVP, concurso + quantidade + versão do motor + snapshot dos dados identificam um resultado numérico preservado. Repetir essa mesma configuração devolve os mesmos números. Se o motor usar aleatoriedade interna, executar uma vez para essa chave e preservar saída e semente internamente; não gerar uma nova tentativa a cada clique.

A reexecução poderá criar uma nova exposição anônima ao resultado, mas não duplicará um processamento já em andamento. Retries da mesma ação usam a mesma chave de idempotência durante 24 horas; um clique intencional posterior usa uma nova chave. Não prometer exclusividade por pessoa.

Alterar somente a versão ativa ou a base não reescreve um resultado já emitido. Copiar, baixar e compartilhar sempre usam a execução que produziu o resultado visível.

### 6.4 Estados obrigatórios

| Estado | Comportamento |
|---|---|
| Carregando concursos | Campos em carregamento; geração desabilitada |
| Pronto | Próxima data válida e quantidade inicial preenchidas |
| Gerando | Evitar duplo envio; exibir mensagem real de processamento |
| Resultado pronto | Mostrar números, contexto, aviso, ações e histórico compatível |
| Seleção alterada | Remover o resultado da área ativa até nova geração |
| Erro recuperável | Preservar a seleção e oferecer nova tentativa |
| Concurso alterado/encerrado | Atualizar opções e solicitar confirmação da nova seleção |
| Fonte indisponível | Não inventar data; explicar indisponibilidade e permitir recarregar |
| Limite temporário | Respeitar Retry-After e manter a seleção |
| Resultado expirado | Informar expiração e voltar ao formulário válido |

Se a pessoa alterar os campos durante uma requisição, uma resposta atrasada nunca poderá substituir o resultado da seleção mais recente. Cancelar a espera quando possível e descartar respostas cujo identificador não corresponda à ação atual. Mudanças de estado devem ser acessíveis a leitores de tela.

## 7. Organização da página

| Ordem | Bloco | Conteúdo |
|---|---|---|
| 1 | Cabeçalho | Logo com gato verde/dourado e descritor |
| 2 | Introdução curta | Título e instrução de uma linha |
| 3 | Formulário | Somente data e quantidade de dezenas |
| 4 | Resultado | Concurso, data, números e ações de copiar/compartilhar |
| 5 | Histórico | Amostra, período e coincidências exatas compatíveis |
| 6 | Apoio e publicidade | Elementos auxiliares identificados |
| 7 | Rodapé | Sobre, contato, termos, privacidade e cookies |

No celular, manter uma coluna e priorizar o formulário na primeira área útil. O resultado deve entrar no fluxo da página, com foco acessível e sem modal obrigatório.

Exibir números em uma grade que acomode até 20 dezenas. Se necessário, usar cinco colunas e quatro linhas; para seis dezenas, três colunas e duas linhas. Adaptações por largura são permitidas, mantendo ordem e legibilidade.

Não colocar anúncios entre o botão principal e a combinação, nem entre os números e a ação de copiar. Não usar uma página intermediária publicitária para revelar o resultado.

## 8. Histórico passivo e integridade dos indicadores

O resumo atende ao pedido de visualizar resultados anteriores do estudo sem abrir uma jornada técnica. Ele aparece automaticamente abaixo da combinação, sem filtros, seleção de metodologia ou campo de período.

### 8.1 Conteúdo público

- Quantidade de dezenas correspondente à seleção.
- Período efetivamente avaliado.
- Número de concursos avaliados.
- Concursos com exatamente quatro coincidências.
- Concursos com exatamente cinco coincidências.
- Concursos com exatamente seis coincidências.
- Data de atualização do resumo e nota adequada ao tipo de avaliação.

**Unidade obrigatória no MVP: uma seleção avaliada por concurso.** Se o legado contiver várias seleções por concurso, produzir uma avaliação compatível com essa unidade antes de publicar. Não somar seleções como se fossem concursos.

Usar o título “Resultados históricos do estudo”. Os indicadores pertencem à avaliação compatível e não afirmam que a combinação que acabou de ser gerada já obteve esses resultados. Não chamar essas contagens de prêmios recebidos.

### 8.2 Regras internas de conferência

Guardar, por concurso avaliado, a seleção utilizada, o resultado oficial, a quantidade de coincidências entre os conjuntos, a data de corte dos dados e a configuração aplicada. Contar cada concurso uma única vez, em uma faixa exata de 0 a 6. A soma das sete faixas deve coincidir com a amostra; a soma das faixas 4, 5 e 6 deve ser menor ou igual a ela.

Publicar somente histórico que corresponda à quantidade, à versão do motor e ao protocolo de avaliação utilizados. Vincular um snapshot imutável desse resumo a cada resultado emitido. Atualização posterior não pode melhorar retroativamente a apresentação de um registro antigo sem correção identificada.

Preservar zeros. Período vazio, amostra zero, conflito de configuração ou dados não validados resultam em “Histórico ainda indisponível para esta quantidade de dezenas.”. Não usar números demonstrativos em produção.

### 8.3 Tipo de avaliação e nota obrigatória

| Tipo interno | Texto público mínimo |
|---|---|
| pre_draw | Avaliação histórica com dados disponíveis antes de cada sorteio. Resultados passados não garantem acertos futuros. |
| retrospective | Estudo retrospectivo. Os resultados não equivalem a uma previsão realizada antes dos sorteios. |
| exploratory | Estudo exploratório com dados históricos, sem validação independente de previsão. |

“pre_draw” só é permitido quando os registros comprovam os cortes de informação anteriores aos alvos. Avaliações ajustadas ou selecionadas com os mesmos resultados usados para medir desempenho devem ter a limitação correspondente. A nota explica o limite da evidência sem expor a metodologia.

Não publicar comparações com um método aleatório, ranking de desempenho, percentual de confiança ou promessa de superioridade sem uma decisão separada e evidência adequada. O comparador e a auditoria do estudo permanecem internos neste escopo.

Não incluir o resumo agregado no cartão social nem na página pública da combinação compartilhada. A avaliação completa permanece na execução privada que exibiu o resultado.

## 9. Compartilhamento: conceito e conteúdo

### 9.1 Intenção

Transformar o resultado em uma peça que o visitante queira guardar e mostrar. A motivação será a identificação com a sorte, a apresentação dos números e um convite natural à conversa.

O card não será um comprovante de aposta. Ele terá identidade própria GatoSena e identificação de simulação.

### 9.2 Card padrão

Elementos obrigatórios:

1. Logo GatoSena com gato verde e dourado.
2. Título “Minha combinação”.
3. Identificação “Simulação da Mega-Sena”.
4. Data e concurso.
5. Todas as dezenas geradas.
6. Quantidade de dezenas.
7. Assinatura “Vai que é o seu dia.”
8. Domínio gatosena.com.br, após registro e configuração efetivos.
9. Nota legível: “Simulação. Não registra aposta nem garante acerto.”

**Composição padrão:** fundo esmeralda ou verde profundo, números em círculos creme, gato verde/dourado em um canto, trevo complementar e detalhes dourados e bastante espaço ao redor das dezenas.

O card deve continuar reconhecível em uma captura de tela. Não exigir marcação do perfil, hashtag ou compartilhamento para remover marca d’água.

### 9.3 Formatos

As dimensões abaixo são decisões do projeto, não afirmações de limites universais das plataformas.

| Formato | Dimensões definidas | Uso |
|---|---:|---|
| Vertical | 1080 × 1920 px | Stories e status |
| Retrato | 1080 × 1350 px | Feed e envio como imagem |
| Horizontal | 1200 × 630 px | Prévia de link |
| Quadrado opcional | 1080 × 1080 px | Aplicações que exijam adaptação |

No formato vertical, iniciar o layout com margem interna de aproximadamente 80 px nas laterais e áreas livres maiores no topo e no rodapé. Ajustar com visualização real nos aplicativos, pois seus controles podem cobrir partes da imagem.

Os templates precisam acomodar de 6 a 20 dezenas. Não cortar números, omitir zeros iniciais ou reduzir o texto essencial até ficar ilegível.

Gerar cards de produção a partir dos dados estruturados do resultado. Não usar geração de imagem por IA para desenhar dezenas, datas ou concursos reais: a fidelidade deve ser determinística.

Baixar um card não deve criar automaticamente uma página pública. Permitir renderização a partir do resultado com autorização temporária da sessão. O card baixado poderá conter o domínio geral do site; um link para a combinação só será incorporado quando o visitante decidir criar esse compartilhamento.

### 9.4 Mensagem sugerida

> Minha combinação no GatoSena para a Mega-Sena de {data}: {dezenas}. Vai que é o meu dia! {link}

A mensagem é uma sugestão editável no aplicativo de destino. O GatoSena não deve enviar mensagens, selecionar contatos ou publicar automaticamente.

Uma alternativa curta para Stories:

> Minha combinação GatoSena. Vai que é o meu dia.

A imagem manterá a identificação de simulação mesmo quando o usuário alterar a legenda.

## 10. Ações de compartilhamento

A área do resultado terá inicialmente “Copiar números” e “Compartilhar combinação”. O segundo botão abre opções adequadas ao dispositivo.

| Ação | Comportamento |
|---|---|
| Compartilhar pelo dispositivo | Abre o seletor nativo quando disponível |
| Enviar pelo WhatsApp | Abre texto e link preenchidos; o usuário escolhe destinatário e envia |
| Copiar link | Copia a URL da combinação preservada |
| Baixar card para Stories | Inicia o download da imagem vertical |
| Baixar imagem | Inicia o download da imagem em retrato |

A Web Share API exige ação do usuário e suporte do navegador. Verificar compatibilidade para arquivos; oferecer cópia e download como alternativas. O retorno da API não comprova publicação ou envio efetivo. [S18]

O link do WhatsApp pode usar a forma oficial https://wa.me/?text= com mensagem codificada. Ele abre texto e URL, não anexa automaticamente o PNG. O contato é escolhido dentro do WhatsApp. [S19]

A integração “Sharing to Stories” documentada pela Meta se refere a aplicativos Android/iOS. Para este site, o requisito é baixar o card e usar o compartilhamento do dispositivo quando compatível, sem prometer postagem direta em Stories. [S20]

Se a preparação do arquivo exigir espera e consumir o gesto inicial necessário ao compartilhador, apresentar “Card pronto” com uma ação para compartilhar. Cancelar o seletor deve simplesmente devolver o usuário ao resultado.

## 11. Link recebido e integridade do registro

Criar um registro público compartilhável apenas quando o usuário acionar uma opção que precise dele. Abrir o menu de opções, por si só, não precisa publicar um link.

Antes da ação, informar de maneira curta:

> O link mostra seus números, a data e o concurso. Quem tiver o link poderá vê-los.

A URL usará um identificador opaco e não conterá nome, telefone, e-mail, endereço IP, dados de pagamento ou parâmetros da metodologia. Não prometer privacidade para conteúdo acessível a qualquer pessoa com o link.

A página recebida mostra exatamente a combinação preservada. Mudanças na metodologia, atualização dos dados ou chegada de um novo concurso não poderão alterá-la.

A página terá a ação “Simular a minha”. Ela abrirá o formulário de dois campos para o próximo concurso válido. Se o concurso original tiver encerrado, indicar esse estado e manter o registro original legível.

Se a data oficial do mesmo concurso mudar, preservar o registro de criação e acrescentar aviso com a nova informação confirmada. Não reescrever o card antigo silenciosamente.

Manter links compartilhados por 180 dias após a data do concurso congelada na criação, com expiresAt explícito e a política de remoção da seção 18. Disponibilizar procedimento de remoção por quem possui o controle de gestão local do link e um canal de atendimento. Não colocar credenciais de gestão na URL pública.

Marcar páginas compartilhadas para não indexação em mecanismos de busca. Essa medida é de organização e descoberta; não é controle de acesso.

## 12. Prévia social

Servir metadados Open Graph no HTML inicial da página compartilhada, incluindo título, tipo, imagem e URL, além de descrição e texto alternativo. A aparência final depende do aplicativo receptor. [S21]

Título padrão:

> Minha combinação para a Mega-Sena | GatoSena

Descrição padrão:

> Uma combinação gerada por simulação. Veja os números e simule a sua.

A imagem de prévia deverá ser gerada a partir do registro preservado. Não expor metodologia ou dados pessoais nos metadados.

Robôs de prévia podem buscar e armazenar conteúdo. Uma requisição desses robôs não corresponde a uma visita humana, a uma leitura ou a um envio confirmado. Filtrar esse tráfego nas métricas. [S22]

Não bloquear o acesso necessário à prévia por uma tela de login, nem tratar a geração da prévia como consentimento para rastrear o destinatário.

## 13. Requisitos funcionais consolidados

**P0:** necessário ao lançamento definido. **P0 condicionado:** preparado no produto e ativado após cumprir a dependência indicada.

| ID | Requisito | Prioridade |
|---|---|---|
| RF01 | Abrir diretamente o formulário da Mega-Sena | P0 |
| RF02 | Manter somente data e quantidade de dezenas como entradas da simulação | P0 |
| RF03 | Preencher o próximo concurso oficial e validar a seleção no servidor | P0 |
| RF04 | Impedir geração para concurso inválido ou encerrado | P0 |
| RF05 | Gerar uma combinação com tamanho correto, números distintos e ordenados | P0 |
| RF06 | Exibir data, concurso e resultado sem cadastro | P0 |
| RF07 | Copiar as dezenas exibidas, sem modificar a combinação | P0 |
| RF08 | Permitir alterar os dois campos e simular novamente | P0 |
| RF09 | Apresentar histórico compatível com período, amostra e unidade | P0 |
| RF10 | Preservar resultados iguais a zero e indicar ausência de dados | P0 |
| RF11 | Manter algoritmo, parâmetros e versões técnicas fora da interface e do navegador | P0 |
| RF12 | Registrar internamente a associação entre geração e avaliação histórica | P0 |
| RF13 | Aplicar logo e mascote GatoSena verde/dourado, paleta, tipografia e tom de voz desta especificação | P0 |
| RF14 | Abrir opções de compartilhamento após gerar o resultado | P0 |
| RF15 | Gerar cards nos três formatos principais, com todas as dezenas | P0 |
| RF16 | Oferecer compartilhamento nativo com alternativas compatíveis | P0 |
| RF17 | Abrir mensagem do WhatsApp sem envio ou escolha automática de contato | P0 |
| RF18 | Oferecer download de imagem para publicação manual | P0 |
| RF19 | Criar link que preserve a combinação exibida | P0 |
| RF20 | Mostrar a combinação recebida e a ação “Simular a minha” | P0 |
| RF21 | Preservar registros compartilhados após mudanças de concurso ou versão interna | P0 |
| RF22 | Definir retenção, remoção e tratamento de links expirados | P0 |
| RF23 | Servir prévia social com metadados e imagem corretos | P0 |
| RF24 | Disponibilizar apoio voluntário independente da simulação | P0 condicionado à definição financeira |
| RF25 | Preparar anúncios identificados, com controle de ativação | P0 condicionado à aprovação e elegibilidade |
| RF26 | Disponibilizar contato, termos, privacidade e preferências de cookies | P0 |
| RF27 | Administrar dados, histórico, geração e correções com acesso restrito | P0 |
| RF28 | Tratar falhas e limites sem substituir silenciosamente o método | P0 |
| RF29 | Registrar eventos de uso sem afirmar publicação social não confirmada | P0 |
| RF30 | Manter a jornada utilizável com cookies opcionais recusados | P0 |
| RF31 | Isolar execução privada, cache numérico e gestão de cada link | P0 |
| RF32 | Cumprir o contrato de API, incluindo idempotência e estados pendentes | P0 |
| RF33 | Descartar respostas atrasadas e tratar alteração de seleção | P0 |
| RF34 | Preservar snapshots de geração e histórico compatíveis | P0 |
| RF35 | Aplicar retenção, expiração e revogação também às imagens | P0 |
| RF36 | Publicar SEO e páginas institucionais coerentes com a marca | P0 |
| RF37 | Homologar os quinze tamanhos de 6 a 20 com o motor real | P0 |
| RF38 | Entregar assets vetoriais finais e documentação operacional | P0 |

O formato quadrado do card é opcional. Conta pessoal, favoritos, notificações, outras loterias, bolões, pagamento de apostas, ranking, feed social e análise pública de metodologia ficam fora deste lançamento.

## 14. Regras de negócio e qualidade do resultado

### 14.1 Geração

O motor receberá o concurso validado e a quantidade de dezenas. A data da interface deverá corresponder ao concurso, e todas as validações serão repetidas no servidor.

Usar somente informação disponível antes do alvo. Calendário, cortes de dados e regras de atualização devem ter registros internos. Uma mudança na lógica produz uma nova versão interna e não modifica resultados já emitidos.

Reproduzir os artefatos existentes antes de integrá-los. Não criar valores aleatórios apenas para ocupar a interface quando o motor pretendido falhar. Se uma quantidade ainda não estiver suportada, tratá-la como dependência em homologação; o lançamento completo exige todos os tamanhos de 6 a 20.

### 14.2 Histórico

Calcular e publicar resumos por configuração compatível. Guardar base detalhada e registros que permitam conferir os totais.

Distinguir conferência retrospectiva de avaliação feita com informação anterior ao sorteio. Identificar internamente reutilização de amostras e avaliações exploratórias. A conclusão mostrada ao público precisa ser compatível com a evidência, ainda que os detalhes técnicos não sejam divulgados.

Uma seleção de mais de seis dezenas cobre diversas combinações simples quando considerada aposta múltipla completa. Por isso, os indicadores de coincidências não devem ser confundidos com totais de prêmios. A tabela oficial da modalidade é uma referência de conferência. [S1]

### 14.3 Compartilhamento

Criar o compartilhamento a partir do resultado armazenado no servidor. Não aceitar números arbitrariamente editados no navegador como se fossem uma combinação emitida pelo GatoSena.

Garantir que card, mensagem, página e metadados usem o mesmo registro. Validar formatos e impedir que o endpoint de imagem seja usado para conteúdo arbitrário ou acesso a recursos internos.

Correções relevantes deverão ter rastreabilidade. Se um resultado incorreto precisar ser invalidado, a página informará isso e não o substituirá silenciosamente por outra combinação.

## 15. Arquitetura, contrato de API e dados

### 15.1 Estrutura de referência

Priorizar uma aplicação web com renderização de HTML no servidor e backend modular, acompanhada de banco relacional e armazenamento/cache de imagens conforme o volume exigir. Reutilizar o repositório e a infraestrutura existentes quando forem adequados. Não exigir um fornecedor, microsserviços ou IA paga por requisição.

| Componente | Responsabilidade |
|---|---|
| Interface pública | Dois campos, estados, resultado, histórico e ações |
| Adaptador de dados | Consultar fonte oficial e normalizar calendário/resultados |
| Adaptador do motor | Receber concurso/quantidade e chamar a lógica existente |
| Serviço de simulação | Validação, idempotência, cache e snapshot da execução |
| Base interna | Concursos, configurações, avaliações e registros preservados |
| Renderizador | Cards produzidos deterministicamente a partir da combinação |
| Serviço de compartilhamento | Publicação opcional, leitura, metadados e revogação |
| Administração | Dados, publicação de configurações, correções e operação |
| Integrações opcionais | Apoio financeiro, anúncios e analytics consentido |

O backend é a autoridade sobre concurso, números, histórico e permissões. O cliente não envia uma lista de dezenas para ser tratada como resultado oficial do GatoSena. A tecnologia do motor existente pode ser preservada atrás do adaptador.

### 15.2 API pública normativa

O arquivo **GatoSena_Contrato_API_v1.yaml** acompanha esta especificação em OpenAPI 3.1. As operações abaixo usam a base `/api/v1`; as páginas HTML usam as rotas indicadas na seção 20. Este é um contrato para implementação, não uma API já publicada.

| Método e rota | Entrada | Saída e proteção |
|---|---|---|
| GET /draws/upcoming | Nenhuma entrada pessoal | Datas/concursos, horário, quantidades e atualização; inicia sessão essencial quando necessário |
| POST /simulations | drawId e numberCount; Idempotency-Key | Execução pronta ou pendente vinculada à sessão anônima |
| GET /simulations/{id} | ID da execução | Estado e, se pronta, combinação/histórico; somente a sessão titular |
| GET /simulations/{id}/card | format=story ou portrait | PNG privado; não cria link público |
| POST /shares | simulationId; Idempotency-Key | Novo link público, validade e credencial de gestão privada |
| GET /shares/{publicId} | ID público | Somente números, concurso, data e estado do compartilhamento |
| GET /shares/{publicId}/card | format=preview, story ou portrait | Imagem pública do registro ativo |
| DELETE /shares/{publicId} | Credencial de gestão em Authorization | Revoga a página e imagens controladas pelo serviço |

O corpo de criação de simulação terá somente `drawId` e `numberCount`. Exigir número inteiro de 6 a 20. Proibir propriedades adicionais e validar a seleção contra a fonte vigente. Cabeçalhos, cookies e o ID derivado da data não são entradas adicionais no formulário.

A execução pronta expõe `id`, `status`, `draw`, `numberCount`, `numbers`, `generatedAt`, `expiresAt` e `history`. Os números são inteiros na API e formatados com zero à esquerda na interface. `history` é uma união entre resumo disponível e indisponível; não retornar contagens simuladas para preencher campos.

Os dados públicos não incluem código, nome do modelo, pesos, semente, versões do motor, identificadores de treinamento, caminhos internos, queries, stack traces ou credenciais. O fato de esconder esses campos não autoriza afirmações enganosas sobre desempenho.

### 15.3 Processamento, retorno e erros

Usar 201 para execução criada e já pronta, 200 para reprodução idempotente pronta e 202 quando o trabalho continuar pendente. A consulta da execução retorna 200 com estado `pending`, `ready` ou `failed`.

Se o resultado não estiver pronto imediatamente, o frontend consulta a execução a cada 2 segundos, respeitando `Retry-After`, até o limite de trabalho de 30 segundos. Ao exceder esse prazo, o backend encerra o trabalho como falho e informa indisponibilidade; não deixa um processamento sem limite. O processamento pesado e o histórico devem ser antecipados fora da visita quando possível.

| HTTP | Código de domínio exemplificativo | Tratamento |
|---|---|---|
| 400 | INVALID_REQUEST | Estrutura inválida ou cabeçalho obrigatório ausente |
| 403 | FORBIDDEN_ORIGIN | Rejeitar mutação originada fora da lista permitida |
| 415 | UNSUPPORTED_MEDIA_TYPE | Exigir JSON nos POSTs |
| 401 | INVALID_MANAGEMENT_TOKEN | Credencial de revogação ausente ou inválida |
| 404 | NOT_FOUND | Recurso inexistente ou execução que não pertence à sessão |
| 409 | DRAW_CLOSED, DRAW_CHANGED, IDEMPOTENCY_CONFLICT | Atualizar seleção ou corrigir reutilização da chave |
| 410 | EXPIRED_OR_REVOKED | Informar expiração ou indisponibilidade do registro |
| 422 | INVALID_NUMBER_COUNT, UNSUPPORTED_NUMBER_COUNT | Apontar o campo e não gerar uma saída substituta |
| 429 | RATE_LIMITED | Exibir espera e obedecer Retry-After |
| 503 | SOURCE_UNAVAILABLE, ENGINE_UNAVAILABLE | Preservar a escolha e oferecer tentativa posterior |

Padronizar o envelope de erro como `error`, contendo `code`, `message` e `requestId`, com `fields` opcionais para detalhes públicos de validação. Não devolver uma exceção técnica crua.

### 15.4 Sessão, autorização e idempotência

Criar sessão anônima essencial em cookie `gatosena_session`, com HttpOnly, Secure, SameSite=Lax e escopo de host adequado, validade de 30 dias. Ela não exige cadastro e não será usada para publicidade comportamental. Proteger mutações com verificação de origem e mecanismos estabelecidos contra requisições indevidas. Separar sessão de analytics e preferências opcionais.

Chaves de idempotência são vinculadas à sessão, rota e payload normalizado. Durante 24 horas, a mesma chave com o mesmo payload reproduz a mesma execução/resposta; a mesma chave com outro payload retorna 409. Uma chave de outra sessão não concede acesso. Repetir a criação de uma execução já falha retorna 503 sem repetir o motor; uma nova tentativa intencional requer nova chave. Evitar duplo processamento concorrente da mesma chave numérica.

Cada compartilhamento recebe uma credencial opaca de gestão separada do ID público. Armazenar apenas seu hash para verificação duradoura. A resposta sensível de criação pode ser mantida cifrada por 24 horas, com biblioteca ou serviço estabelecido, estritamente para reproduzir retries idempotentes; eliminar essa cópia após a janela.

Entregar a credencial somente à sessão criadora; nunca incluí-la no link público, Open Graph, logs ou eventos. O frontend pode conservar a credencial localmente e oferecer “Remover link compartilhado”. Informar que limpar o armazenamento pode remover esse controle local. A criação do link é idempotente dentro da mesma ação; links de pessoas diferentes têm autorização independente, mesmo quando os números são iguais.

Não criar criptografia ou autenticação próprias. Usar bibliotecas e recursos estabelecidos, validar autorização em cada endpoint e restringir scripts de terceiros nas superfícies de simulação/gestão.

### 15.5 Entidades e relações mínimas

| Entidade | Campos e vínculo internos |
|---|---|
| Draw | ID oficial, número, data/horário, estado, fonte e atualização |
| DataSnapshot | Identificador imutável da base, origem e corte temporal |
| EngineConfig | Versão, parâmetros internos, tamanhos homologados e estado de publicação |
| NumericalResult | Concurso, quantidade, configuração, snapshot, números e criação |
| SimulationExecution | ID próprio, titular anônimo, resultado numérico, histórico congelado, estado e expiração |
| HistorySnapshot | Configuração, quantidade, protocolo, período, amostra, faixas 0–6, evidências e nota |
| Share | ID público, snapshot público, titular/gestão, hash de credencial, validade e estado |
| AuditEvent | Ação administrativa, responsável, motivo e data |
| SupportPayment | Identificação do provedor e estado financeiro, isolados da simulação |

Uma combinação numérica pode atender várias execuções. Uma execução pode originar um compartilhamento, sem publicar automaticamente as demais. A retenção curta de uma execução não apaga o snapshot necessário a um compartilhamento ativo. Não permitir que uma pessoa revogue o link de outra porque receberam números iguais.

### 15.6 Fonte e atualização

Usar um adaptador de fonte oficial que valide esquema, concurso, seis números oficiais distintos, datas e coerência de estado. Não presumir SLA ou acesso ilimitado a endpoints não contratados. Respeitar condições de uso, manter atribuição e permitir importação administrativa validada de dados oficiais como contingência.

Política inicial configurável: atualizar calendário/resultados a cada 30 minutos; entre uma hora antes e duas horas depois do horário oficial, consultar no máximo a cada 5 minutos, respeitando limites da fonte e backoff de falhas. Esses intervalos são decisões operacionais do produto. Se a fonte indicar outra restrição, ajustar sem excedê-la.

Antes da geração, a confirmação do estado/data deve ter no máximo 30 minutos; nas duas horas anteriores ao sorteio, no máximo 5 minutos. Fonte sem confirmação válida dentro dessa janela bloqueia novas gerações. Resultados já emitidos continuam preservados. Atualização só é publicada após validação; falhas não apagam a última base íntegra.

### 15.7 Custos, cache e limites

Cachear a saída numérica por concurso, quantidade, versão do motor e snapshot dos dados. Cache público de assets não pode revelar respostas privadas. Respostas de execução e credenciais usam `Cache-Control: private, no-store`.

Renderizar cards a partir de formatos permitidos, sem URLs externas arbitrárias, HTML ou fontes fornecidas pelo visitante. Meta inicial: até 1 MB para a prévia e até 3 MB para PNGs de download, mantendo legibilidade. Persistir/cachear as imagens já geradas.

Limites iniciais ajustáveis: 10 criações de simulação por minuto por sessão, 5 compartilhamentos por minuto por sessão, 10 solicitações de card por minuto por sessão e uma geração ativa por chave numérica. Acrescentar limites agregados no servidor, monitorados para evitar bloqueio indevido de redes compartilhadas. Esses limites são proteção operacional, não mecânica de recompensa.

Prever flags `simulation_enabled`, `sharing_enabled`, `support_enabled` e `ads_enabled`. As duas últimas começam em false. Registrar consumo e definir alertas de custo após medir a carga, sem assumir contratação paga ou valor mensal que não tenha sido aprovado.

## 16. Requisitos de experiência, acessibilidade e desempenho

Adotar WCAG 2.2 nível AA como objetivo de implementação e verificar os componentes reais. O padrão contempla critérios testáveis de acessibilidade; a conformidade não será presumida apenas pela escolha da paleta. [S23]

Requisitos:

- Rótulos visíveis para os campos.
- Foco de teclado perceptível.
- Botões com área confortável de toque; adotar 44 px como meta de design.
- Ordem de leitura coerente.
- Mensagens de erro junto do campo correspondente.
- Resultado anunciado de forma acessível após a geração.
- Número e significado disponíveis em texto, além de cor.
- Texto alternativo para cards e ilustrações informativas.
- Redução de movimento respeitada.
- Sem dependência de áudio, animação ou precisão de ponteiro.

Como metas de experiência, utilizar LCP até 2,5 s, INP até 200 ms e CLS até 0,1, avaliados no percentil 75 e separados por contexto de uso. Esses valores seguem a orientação de Core Web Vitals; precisam ser medidos em campo quando houver tráfego. [S24]

Meta inicial de geração: resposta em até 3 s no percentil 95 das configurações servidas por cache. Para execução sem cache, usar o fluxo pendente e o limite máximo de 30 s da seção 15. Medir o motor; o prazo de trabalho é um limite operacional, não promessa de desempenho já observado.

As fontes, ilustrações e anúncios não devem atrasar a exibição dos campos. Reservar espaço publicitário quando necessário para evitar deslocamento do conteúdo.

## 17. Administração e operação

O ambiente administrativo deve permitir:

- Conferir último concurso e última atualização válida.
- Ver falhas da fonte e pendências de validação.
- Ativar somente configurações já verificadas.
- Vincular resumo histórico à configuração correta.
- Auditar totais, correções e resultados emitidos.
- Desativar geração ou compartilhamento com problema.
- Gerir retenção e remoção de links.
- Ativar ou desativar anúncios por área.
- Visualizar receita de apoio confirmada pelo provedor.
- Consultar métricas agregadas e falhas técnicas.

Usar autenticação e permissões restritas. Credenciais e lógica de geração permanecem no servidor. Aplicar validação de entradas, limitação de requisições, backups e registros adequados à operação.

Quando houver pagamento integrado, considerar confirmado apenas o evento verificado do prestador. O retorno do navegador à página de agradecimento não será confirmação de recebimento.

## 18. Privacidade, retenção e remoção

### 18.1 Minimização e consentimento

A utilização básica não exige nome, e-mail, CPF, telefone, foto, agenda ou login em rede social. Inventariar os dados efetivamente tratados, finalidade, base legal, fornecedor e retenção antes da publicação. A política deve descrever o produto real, conforme a LGPD. [S14]

Separar sessão essencial, preferências e métricas opcionais. Requisições de publicidade/analytics que dependem de consentimento começam bloqueadas, inclusive scripts de terceiros e recursos que já transmitam identificadores antes de clicar. Disponibilizar “Aceitar”, “Rejeitar não necessários” e “Configurar”, com possibilidade de rever a escolha. Recusar não impede gerar, copiar ou baixar. [S15]

Não usar fingerprinting, listas de contatos ou dados de contribuição para personalizar dezenas. Cookies essenciais não serão reaproveitados para marketing. Proteger a aplicação contra conteúdo injetado e restringir terceiros com uma política de conteúdo adequada.

### 18.2 Retenção operacional adotada

| Categoria | Prazo inicial | Tratamento ao término |
|---|---|---|
| Sessão essencial | 30 dias | Expirar cookie e autorização da sessão |
| Execução privada e card privado | 24 horas após emissão | Encerrar acesso e remover dados temporários sem outra finalidade legítima |
| Resposta sensível de idempotência | 24 horas | Eliminar a cópia cifrada; não registrar em logs |
| Link e snapshot públicos | 180 dias após a data do concurso congelada na criação | Encerrar acesso público e limpar imagens/cache controlados |
| Logs técnicos de aplicação | 30 dias | Exclusão ou agregação efetivamente anônima |
| Métricas agregadas sem identificação | Até 13 meses como decisão inicial | Revisar necessidade e excluir séries sem uso |
| Evidências de geração e avaliação | Enquanto sustentarem indicadores públicos e pelo prazo documentado de auditoria | Preservar evidência necessária com acesso restrito e revisar periodicamente |
| Documentos financeiros e registros legalmente exigidos | Conforme obrigação aplicável, definida antes da ativação | Aplicar política específica, separada da retenção técnica |

Os prazos operacionais não substituem obrigações legais de guarda. O art. 15 do Marco Civil prevê seis meses de registros de acesso para provedores de aplicações constituídos como pessoa jurídica que exerçam a atividade de forma organizada, profissional e com fins econômicos. Verificar a incidência no operador do GatoSena e configurar armazenamento separado e protegido quando aplicável. [S28]

O prazo do link é calculado a partir da data do concurso preservada na criação, em America/Sao_Paulo, e exposto como `expiresAt`. Um reagendamento não prolonga esse prazo silenciosamente. Backups devem respeitar política documentada de expiração e permitir reaplicar revogações após restauração.

### 18.3 Controle do compartilhamento

Criar um link é uma decisão explícita. A pessoa recebe o aviso de que qualquer detentor do link poderá ver a combinação. O link não é privado, mesmo com ID difícil de adivinhar.

O controle de gestão é separado da URL pública. Após revogação, API, página HTML e card deixam de servir o conteúdo, retornando estado de indisponibilidade. Invalidar caches sob controle do GatoSena antes de confirmar a revogação, mantendo consultas ao estado atual em toda leitura pública.

Não prometer apagar imagens que outras pessoas já baixaram ou cópias armazenadas por aplicativos de terceiros. A página deve explicar esse limite no controle de remoção. Disponibilizar contato para casos em que o usuário perdeu a credencial local; atendimento não pode remover arbitrariamente links de terceiros sem verificação adequada.

### 18.4 Segurança e continuidade

Administração com autenticação forte, privilégios mínimos e trilha de auditoria. Manter credenciais em armazenamento apropriado e separar ambientes. Nunca incluir segredos no bundle do navegador ou repositório público.

Validar limites, conteúdo e autorização no servidor; proteger mutações contra origem indevida; usar HTTPS; evitar dados pessoais e tokens em erros/telemetria. Backups, restauração, dependências e resposta a incidentes devem ter responsável e procedimento documentados. Utilizar bibliotecas estabelecidas para controles de segurança.

## 19. Monetização e condições de ativação

### 19.1 Apoio voluntário

Implementar o bloco “Apoiar o GatoSena” após a área útil de resultado/histórico ou no rodapé. Texto-base: “Gostou do GatoSena? Você pode contribuir para manter o projeto. O apoio é opcional.” A contribuição não altera números, histórico, prioridade de geração ou acesso às funções básicas.

O lançamento prevê somente contribuição avulsa. Identificar beneficiário, finalidade, moeda, valor escolhido e condições antes de abrir o pagamento. O responsável deverá definir a natureza jurídica/contábil da receita e o tratamento fiscal; usar a palavra “apoio” ou “doação” não resolve esse enquadramento.

Usar checkout hospedado por um prestador definido pelo responsável. Dados de cartão permanecem no provedor. Validar criação de cobrança no servidor; confirmar recebimento somente por webhook verificado e idempotente. O retorno à página de agradecimento não comprova pagamento. Reprocessamentos e estornos devem atualizar um registro financeiro separado da simulação.

Manter `support_enabled=false` até estarem definidos beneficiário, prestador, credenciais, termos, privacidade e tratamento financeiro. O simulador pode ser publicado sem receber contribuições. Nenhum apoio dá participação em sorteio, prêmio ou suposta chance extra.

### 19.2 Publicidade

Manter `ads_enabled=false` inicialmente. Preparar um inventário claramente identificado como “Publicidade”, abaixo dos blocos principais, com espaço reservado e sem deslocar os controles. A interface deve funcionar quando o anúncio for bloqueado, não preencher ou estiver desativado.

A política específica do Google diferencia participação em jogos com dinheiro real e materiais educativos, e contém exclusões territoriais específicas, incluindo conteúdo entregue a usuários no Brasil. Isso não implica aprovação automática do site ou dispensa das demais políticas. A elegibilidade depende do produto e do conteúdo efetivos. [S2]

Não incentivar cliques, exibir chamadas de apoio junto de anúncios, produzir tráfego artificial ou fazer o gato apontar para publicidade. Não condicionar geração, cópia, compartilhamento ou download a impressão ou clique de anúncio. [S3]

Na primeira versão, **não exibir anúncios em páginas compartilhadas, imagens, erros, carregamento, telas de consentimento ou agradecimento**. Avaliar inicialmente apenas a página principal com conteúdo próprio revisado. O Google restringe anúncios em telas sem conteúdo ou de baixo valor; uma lista automática de números não garante elegibilidade. [S4][S5]

Antes de ativar, configurar conta aprovada, identificação do editor, inventário, controles de categorias, privacidade e os arquivos exigidos pelo fornecedor. Testes internos não usam anúncios reais para gerar cliques ou receita. Disponibilizar desligamento imediato por flag.

### 19.3 Comunicação e limites comerciais

O conteúdo deve identificar a natureza da simulação, a publicidade e o caráter voluntário do apoio. Indicadores publicados precisam ter evidência correspondente. Os princípios de informação e de vedação à publicidade enganosa do CDC devem orientar a revisão dos textos comerciais. [S6]

Manter compra de apostas, intermediação de bilhetes, bolões, pagamento de prêmios, afiliação a casas de apostas e campanhas de promessa de ganhos fora deste escopo. Não inserir esses fluxos como extensão de uma integração publicitária.

Antes da ativação financeira, o responsável deve revisar o operador, as receitas, os fornecedores e a legislação/políticas aplicáveis ao serviço concreto. Este requisito define controles de implementação e não constitui certificação jurídica, fiscal ou de aprovação no AdSense.

## 20. SEO, páginas e descoberta orgânica

### 20.1 Identificação da marca

Nome do site: **GatoSena**. Usar a marca de forma consistente no logo, título, metadados e dados estruturados `WebSite`. O Google diferencia o nome do site do título de cada página e recomenda nomes concisos e distintos. [S25]

**Title da página inicial:** Gerador de números da Mega-Sena | GatoSena  
**H1:** Simule seu próximo jogo da Mega-Sena  
**Meta description:** Escolha a data do sorteio e a quantidade de dezenas. Gere sua combinação para a Mega-Sena, copie os números e compartilhe gratuitamente.

Os títulos devem ser descritivos e concisos. Os termos “gerador de números da Mega-Sena” e “simulador da Mega-Sena” descrevem a função; não são uma afirmação de volume de pesquisa medido ou promessa de posição no Google. Palavras no domínio não garantem classificação. [S26][S27]

### 20.2 Mapa de páginas

| Rota | Conteúdo | Indexação e anúncios |
|---|---|---|
| / | Formulário, resultado dinâmico, histórico, explicações e FAQ | Indexável; anúncios apenas quando habilitados e elegíveis |
| /sobre | Responsável, finalidade e contato institucional | Indexável; sem anúncios no MVP |
| /contato | Canal real de atendimento e solicitações | Indexável; sem anúncios |
| /termos | Condições de uso do produto real | Indexável; sem anúncios |
| /privacidade | Tratamentos, fornecedores, retenção e direitos | Indexável; sem anúncios |
| /cookies | Categorias e abertura das preferências | Indexável; sem anúncios |
| /s/{publicId} | Combinação pública preservada e CTA para simular | noindex; sem anúncios |
| /apoio | Condições do apoio e acesso ao checkout, se habilitado | Sem anúncios; indexação avaliada quando houver conteúdo completo |
| /admin | Administração autenticada | Protegida e noindex |

Sitemap contém somente páginas públicas indexáveis. Páginas de combinações não entram no sitemap. Não bloquear os robôs de prévia social necessários para ler o HTML e a imagem de um compartilhamento; `noindex` não é uma barreira de acesso. Canonical usa o domínio efetivamente configurado, sem parâmetros de campanha.

Servir marca, H1, instruções e FAQ como HTML legível sem depender de interação. Usar `lang=pt-BR`, URLs estáveis, títulos próprios, imagem social padrão e descrição útil. Incluir dados estruturados somente quando correspondem a informações reais. Não inventar avaliações, estrelas, números de usuários ou qualificações oficiais.

### 20.3 FAQ inicial pronto para revisão editorial

**Como usar o GatoSena?** Escolha a data do sorteio e a quantidade de dezenas. Toque em “Gerar minha combinação” para ver e copiar os números.

**O GatoSena registra uma aposta?** Não. O site gera uma simulação. A combinação exibida não é um bilhete nem um comprovante de aposta.

**O que mostram os resultados históricos?** Mostram quantas seleções do estudo coincidiram com quatro, cinco ou seis números nos concursos avaliados, com período e amostra informados. Não são uma previsão do próximo resultado.

**Por que o histórico pode estar indisponível?** O resumo só é exibido quando existe uma avaliação validada para a quantidade de dezenas e a configuração utilizadas.

**Por que posso receber os mesmos números ao repetir?** A mesma configuração preserva a combinação calculada. Copiar, baixar ou compartilhar também mantém os números que você viu.

**Como compartilhar?** Use as opções abaixo da combinação para copiar um link, abrir o WhatsApp, compartilhar pelo dispositivo ou baixar uma imagem.

**Preciso pagar?** A simulação é gratuita. Um eventual apoio ao projeto é voluntário e não muda o resultado.

Manter essas explicações abaixo da jornada principal, com redação própria e revisão humana. Não criar milhares de páginas quase idênticas por quantidade, concurso, combinação ou parâmetro para obter tráfego.

## 21. Mensuração de compartilhamento e crescimento

### 21.1 Eventos

| Evento | O que mede | O que não comprova |
|---|---|---|
| simulation_requested | Solicitação válida iniciada | Resultado entregue |
| simulation_succeeded | Resultado exibido com sucesso | Aposta realizada |
| copy_numbers_succeeded | Cópia autorizada concluída | Uso dos números fora do site |
| share_options_opened | Interesse em ver opções | Compartilhamento concluído |
| public_link_created | Criação de registro compartilhável | Envio a outra pessoa |
| share_handoff | Conteúdo entregue ao sistema de compartilhamento | Publicação ou mensagem enviada |
| whatsapp_open_requested | Abertura solicitada do WhatsApp | Destinatário escolhido ou envio |
| card_rendered | Imagem gerada corretamente | Download concluído no dispositivo |
| card_download_initiated | Download iniciado | Arquivo efetivamente salvo ou publicado |
| referral_landing | Visita estimada à página compartilhada | Identidade ou leitura integral |
| referred_simulation_completed | Simulação concluída após entrada atribuída | Aposta ou prêmio |
| support_confirmed | Apoio confirmado pelo prestador | Efeito sobre chance de acerto |

Filtrar crawlers, verificações internas e repetições técnicas. Não registrar como humanos os acessos usados somente para gerar prévias.

### 21.2 Indicadores

- Conclusão: resultados exibidos ÷ solicitações válidas.
- Intenção de compartilhar: resultados com abertura de opções ÷ resultados exibidos.
- Criação de links: resultados com link criado ÷ resultados exibidos.
- Aquisição por compartilhamento: visitas válidas atribuídas a links.
- Conversão do destinatário: simulações concluídas por visitantes atribuídos ÷ visitas válidas atribuídas.
- Uso de cards: downloads iniciados por resultado exibido.
- Sustentabilidade: receita líquida confirmada menos custos, taxas e tributos.
- Qualidade: falhas, tempo de resposta e divergências de dados.

Definir janela temporal e deduplicação antes de comparar taxas. Quando privacidade ou limitações técnicas impedirem atribuição completa, apresentar o alcance da medição.

Separar o identificador do conteúdo numérico reaproveitado em cache do identificador efêmero de cada execução ou exposição do resultado. Pessoas diferentes podem receber a mesma combinação; deduplicar apenas pelo registro em cache subcontaria o uso. Implementar a medição com o mínimo de dados e sem transformar esse controle em rastreamento entre sites.

### 21.3 Experimentos iniciais

Testar uma variável por vez, mantendo a lógica de geração idêntica:

| Hipótese | Variações possíveis | Indicador principal |
|---|---|---|
| Convite mais natural aumenta interesse | “Compartilhar combinação” / “Enviar minha combinação” | Abertura de opções por resultado |
| Trevo mais reconhecível favorece aquisição | Símbolo maior / padrão de trevos discreto | Visitas atribuídas e novas simulações |
| Frase social ajuda a resposta | “Qual é a sua?” / “Vai que é o seu dia.” | Conversão do destinatário |
| Card facilita uso social | Formato vertical / retrato oferecido primeiro | Download iniciado e visitas atribuídas |

Não declarar aumento comprovado com amostra insuficiente. Não otimizar por volume apostado, recuperação de perdas ou incentivo a gastar mais.

## 22. Critérios de aceite e homologação

O aceite final depende das evidências abaixo. Dados fictícios são permitidos somente em testes identificados, nunca como desempenho ou resultado real em produção. A interface pode ser desenvolvida com doubles de teste, mas a homologação do motor exige os artefatos reais.

| ID | Critério verificável |
|---|---|
| CA01 | A marca pública aparece como GatoSena em todas as telas, cards e metadados |
| CA02 | Gato verde e dourado é o símbolo principal; trevo é complementar |
| CA03 | Logo vetorial, versões, favicon e arquivos de produção estão entregues |
| CA04 | O formulário público tem somente data do sorteio e quantidade de dezenas |
| CA05 | A próxima data oficial válida é preenchida; datas inválidas ou passadas não podem ser enviadas |
| CA06 | Os quinze tamanhos de 6 a 20 foram homologados com o motor real |
| CA07 | Cada resposta tem tamanho solicitado, números únicos entre 1 e 60 e ordem crescente |
| CA08 | Interface, cópia, mensagem, imagem e página preservam a mesma combinação com dois dígitos |
| CA09 | Validação no servidor rejeita concurso encerrado, alterado ou fonte sem confirmação válida |
| CA10 | Alterar os campos desativa o resultado anterior; resposta atrasada não substitui a seleção atual |
| CA11 | Retry idempotente não muda números nem duplica o processamento |
| CA12 | Atualizar motor ou snapshot dos dados cria outra chave interna sem reescrever registros emitidos |
| CA13 | Código, parâmetros, sementes e versões internas não aparecem no bundle, respostas ou erros públicos |
| CA14 | Histórico publicado corresponde à quantidade/configuração e possui amostra, período, unidade e nota |
| CA15 | As contagens exatas 0–6 somam a amostra; zeros são preservados |
| CA16 | Sem avaliação compatível, o histórico fica indisponível, sem métricas inventadas |
| CA17 | Cards de 6, 9, 15 e 20 dezenas são inspecionados nos três formatos; todos os tamanhos passam pela validação de conteúdo |
| CA18 | Cards incluem marca, modalidade, concurso, data, quantidade, dezenas e nota de simulação |
| CA19 | Baixar card ou abrir o menu não cria link público automaticamente |
| CA20 | Criar link exibe o aviso de visibilidade e exige ação correspondente do usuário |
| CA21 | Link, página e Open Graph usam registro imutável; não executam o motor novamente |
| CA22 | Pessoas com números iguais não compartilham autorização de gestão |
| CA23 | Execução privada de outra sessão não é acessível por conhecer seu ID |
| CA24 | Credencial de gestão não aparece em URL, metadados, logs ou analytics |
| CA25 | Revogar ou expirar link impede novas leituras da página e do card sob controle do serviço |
| CA26 | Link antigo informa concurso encerrado/reagendado e preserva o resultado original |
| CA27 | WhatsApp abre texto/link editáveis; contato e envio são ações da pessoa |
| CA28 | Compartilhamento nativo tem fallback; cancelamento não gera mensagem falsa de envio confirmado |
| CA29 | Instagram/Stories é atendido por download ou compartilhador suportado, sem promessa de postagem direta |
| CA30 | Simular, copiar e baixar funcionam sem login, pagamento, anúncios ou cookies opcionais |
| CA31 | Consentimento impede requisições opcionais antes da escolha e permite rejeição/revisão |
| CA32 | Flags de apoio e anúncios começam desativadas e podem ser desligadas independentemente |
| CA33 | Publicidade está identificada e afastada das ações; páginas compartilhadas não têm anúncios |
| CA34 | Apoio não altera o produto; pagamento só é confirmado por evento verificado do provedor |
| CA35 | Telas funcionam em 360, 390, 768 e 1440 px, sem perda de dezenas ou rolagem horizontal indevida |
| CA36 | Teclado, leitor de tela, foco, contraste e movimento reduzido foram verificados |
| CA37 | Navegadores móveis iOS/Safari e Android/Chrome e navegadores desktop correntes foram verificados |
| CA38 | Estados de falha, 429, timeout, fonte indisponível, 409 e 410 mantêm mensagens e contexto corretos |
| CA39 | Métricas distinguem intenção, handoff, download iniciado, visitas humanas e geração concluída |
| CA40 | Robôs de prévia e cache não são contados como compartilhamentos enviados ou visitantes únicos |
| CA41 | Metadados, sitemap, canonical e regras de indexação seguem a seção 20 |
| CA42 | Atualização de dados, rollback de configuração e restauração de backup têm evidência operacional |
| CA43 | Termos, privacidade, contato, retenção e responsável estão preenchidos para o serviço real |
| CA44 | Motor, domínio, fontes e dependências de monetização têm os responsáveis e estados registrados |
| CA45 | API implementada segue o contrato anexo, incluindo autorização, formatos e idempotência |
| CA46 | Toda evidência de produção usada no histórico pode ser rastreada à seleção e ao concurso oficial |

O relatório de homologação deve registrar cenário, resultado esperado/obtido, evidência e responsável. Priorizar integridade, isolamento de acesso, histórico e operação; não substituir validação do motor por testes que apenas repetem o código da interface.

## 23. Entregáveis exigidos do desenvolvedor

| Grupo | Entrega para aceite |
|---|---|
| Marca | SVGs e PNGs de produção, favicon, versões da marca e guia de uso |
| Design | Componentes responsivos, estados e aplicação dos tokens |
| Frontend | Simulador com dois campos, resultado, histórico, cópia e estados completos |
| Motor | Adaptador da metodologia existente, validações, cache e rastreabilidade |
| Dados | Atualização oficial, contingência administrativa e monitoramento de falhas |
| Histórico | Base auditável, snapshots compatíveis e resumos públicos validados |
| Compartilhamento | Cards, links imutáveis, prévias, revogação e retenção |
| Administração | Acesso restrito, configuração, correção, logs e flags |
| Monetização | Integrações preparadas e configuráveis; ativação financeira documentada |
| Privacidade | Consentimento efetivo, políticas aplicáveis e inventário de tratamentos |
| SEO | HTML, metadados, sitemap e indexação coerentes |
| Qualidade | Evidências dos critérios de aceite e limitações conhecidas |
| Operação | Repositório, setup local, variáveis de ambiente de exemplo, migrações, deploy, rollback e recuperação |

O repositório deve conter README de execução, instruções de manutenção do motor e da fonte, exemplos sem segredos e uma lista das dependências/licenças. Credenciais serão entregues pelo canal apropriado, fora do documento público e do código versionado.

**Material entregue neste pacote de especificação:** requisito completo em Markdown e Word, referência visual PNG, contrato OpenAPI, tokens de design e instruções de leitura. A implementação funcional e a vetorização final pertencem ao trabalho descrito nesta seção.

## 24. Sequência de execução e dependências

### 24.1 Etapas de execução

1. **Integração e evidência:** receber o motor, base e histórico; reproduzir as saídas e homologar os quinze tamanhos. Produzir matriz de suporte e limitações.
2. **Identidade e componentes:** finalizar o gato verde/dourado em vetor, logo, ícones, tokens e layouts responsivos.
3. **Jornada principal:** implementar calendário, dois campos, estados, geração, cópia e isolamento de sessões.
4. **Histórico:** validar a unidade de avaliação, congelar snapshots e publicar resumos compatíveis.
5. **Compartilhamento:** implementar cards, links, prévias, retorno ao simulador, remoção e expiração.
6. **Operação e descoberta:** concluir administração, atualização, privacidade, SEO, acessibilidade e observabilidade.
7. **Homologação e publicação:** executar os critérios de aceite, corrigir falhas, configurar domínio e liberar a aplicação.
8. **Monetização:** ativar apoio e/ou publicidade somente quando suas dependências específicas estiverem concluídas.

### 24.2 Dependências com responsável

| Dependência | Responsável inicial | Impacto e evidência necessária |
|---|---|---|
| Posse de gatosena.com.br, DNS e contato institucional | Nico | Domínio registrado/controlado antes da publicação definitiva |
| Verificação de marca e perfis | Nico, com apoio especializado se necessário | Definição comercial antes de investimento na identidade final |
| Código executável, configuração e dados do motor existente | Nico fornece; dev reproduz | Bloqueia geração real se ausente; não autoriza inventar metodologia |
| Evidências e base detalhada da avaliação histórica | Nico fornece; dev valida | Sem evidência compatível, resumo permanece indisponível |
| Repositório, hospedagem, banco e rotinas | Dev propõe; Nico define acesso e custo | Necessários para deploy e operação; não presumir assinatura paga |
| Fonte oficial e permissões/condições de uso | Dev verifica; Nico valida operação | Sem fonte confiável, bloquear novos concursos |
| Recebedor, prestador e tratamento financeiro do apoio | Nico e responsável contábil/jurídico | Bloqueia apenas recebimento de apoio |
| Conta publicitária, elegibilidade e configuração de privacidade | Nico e dev | Bloqueia apenas veiculação de anúncios |
| Operador, políticas e canal de atendimento reais | Nico e dev | Necessários antes da publicação pública |

O código executável do motor não integra este pacote de especificação e não foi executado nesta etapa de consolidação. O contrato descreve como integrar os artefatos existentes e validar seus resultados; não substitui a metodologia por uma implementação inventada. Prazo e orçamento deverão ser estimados pelo dev após inspecionar esses insumos.

O requisito está fechado para desenvolvimento. Dependências acima são insumos de execução e lançamento; não justificam ampliar o formulário ou alterar a marca sem decisão do responsável.

## 25. Briefing direto para o desenvolvedor

Desenvolver o **GatoSena**, um site gratuito e responsivo para simular o próximo jogo escolhido da Mega-Sena. A identidade é um **gato verde-esmeralda e dourado**, com trevo complementar, paleta e componentes deste documento. Usar a assinatura “Vai que é o seu dia.”.

A jornada contém somente **data do sorteio** e **quantidade de dezenas de 6 a 20**. Preencher a próxima data oficial válida. O CTA é **“Gerar minha combinação”**. Entregar um conjunto ordenado, com números distintos entre 01 e 60, data, concurso, aviso de simulação e ação de copiar.

Executar a metodologia no servidor. Preservar a mesma saída por concurso/quantidade/configuração/snapshot. Não expor parâmetros ou inventar um motor alternativo. O resumo histórico é passivo e vinculado à avaliação real correspondente, com período, amostra, faixas exatas e nota; na falta de evidência, mostrar indisponibilidade.

Implementar compartilhamento voluntário, WhatsApp, cópia de link e download de imagens. Cards e páginas usam exatamente o registro exibido. Baixar imagem não publica um link. Cada link possui gestão própria, expira segundo a política definida e deve poder ser revogado sem afetar outras pessoas.

Aplicar o contrato OpenAPI anexo, incluindo estados assíncronos, erros, isolamento de sessão, limites e idempotência. Implementar atualização oficial, administração, acessibilidade, SEO e privacidade. Apoios e anúncios ficam preparados, com flags independentes e ativação condicionada aos dados/contas reais.

Entregar código, assets finais, configuração, documentação operacional e evidências dos **46 critérios de aceite**. A aplicação deverá funcionar plenamente com monetização desativada.

## 26. Fontes e notas de verificação

Fontes consultadas e/ou revalidadas em 29/12/2026. Branding, arquitetura, limites operacionais e metas são decisões de produto; não são fatos de desempenho comprovado. A referência visual não comprova a implementação. As fontes abaixo sustentam as regras da modalidade e as orientações técnicas/normativas citadas; revalidar políticas no lançamento.

- **[S1]** [CAIXA — Mega-Sena](https://loterias.caixa.gov.br/Paginas/Mega-Sena.aspx).
- **[S2]** [Google — Jogos de azar on-line, Publisher Restrictions](https://support.google.com/publisherpolicies/answer/10437963?hl=pt-BR).
- **[S3]** [Google — Políticas do programa AdSense](https://support.google.com/adsense/answer/48182?hl=pt-BR).
- **[S4]** [Google — Anúncios em telas sem conteúdo do editor](https://support.google.com/publisherpolicies/answer/11112688?hl=pt-BR).
- **[S5]** [Google — Preparação de páginas para AdSense](https://support.google.com/adsense/answer/7299563?hl=pt-BR).
- **[S6]** [Planalto — Código de Defesa do Consumidor](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm).
- **[S14]** [Planalto — Lei Geral de Proteção de Dados](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).
- **[S15]** [ANPD — Recomendações sobre cookies](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-emite-recomendacoes-para-adequacao-da-pratica-de-coleta-de-cookies-do-portal-gov.br).
- **[S16]** [Google Fonts — Licença Sora](https://github.com/google/fonts/blob/main/ofl/sora/OFL.txt).
- **[S17]** [Google Fonts — Licença Inter](https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt).
- **[S18]** [W3C — Web Share API](https://www.w3.org/TR/web-share/).
- **[S19]** [WhatsApp — Click to chat](https://faq.whatsapp.com/5913398998672934).
- **[S20]** [Meta — Sharing to Stories](https://developers.facebook.com/documentation/instagram-platform/sharing-to-stories).
- **[S21]** [Open Graph Protocol](https://ogp.me/).
- **[S22]** [Meta — Web Crawlers](https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers).
- **[S23]** [W3C — WCAG 2.2](https://www.w3.org/TR/WCAG22/).
- **[S24]** [Google — Core Web Vitals](https://web.dev/articles/vitals?hl=pt).
- **[S25]** [Google Search Central — Site names](https://developers.google.com/search/docs/appearance/site-names).
- **[S26]** [Google Search Central — Title links](https://developers.google.com/search/docs/appearance/title-link).
- **[S27]** [Google Search Central — Ranking systems, exact match domain](https://developers.google.com/search/docs/ranking/ranking-systems-guide#exact-match-domain-system).
- **[S28]** [Planalto — Marco Civil da Internet, art. 15](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm).

Disponibilidade de domínio verificada diretamente no Registro.br durante a definição da marca: [consulta de gatosena.com.br](https://registro.br/busca-dominio/?fqdn=gatosena.com.br). A situação pode mudar até o registro, que não foi realizado nesta elaboração.

