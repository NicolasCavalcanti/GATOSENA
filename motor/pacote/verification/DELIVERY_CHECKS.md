# Verificações da entrega v1

As verificações abaixo são de funcionamento e reprodução; não demonstram vantagem preditiva.

- **40 testes automatizados de unidade e contrato:** todos passaram, sem falhas ou erros.
- **25 verificações numéricas independentes:** passaram, incluindo as 2.480 linhas dos quatro métodos em 620 concursos. Dezenas, acertos e contagens de prêmios coincidiram com a referência.
- **Inferência pelos pesos:** as 60 marginais do ensemble coincidiram com o replay; a diferença máxima contra a fonte original foi 8,33 × 10⁻¹⁷.
- **Refit real com 3099 concursos:** executado e recarregado; diferenças zero nas variáveis exógenas e nas marginais da previsão de referência.
- **Atualização além do corte original:** oito verificações passaram em um teste com uma observação explicitamente sintética e temporária. O teste confirmou o avanço de corte e a rejeição de saltos de concurso. Dados e pesos desse teste não integram os assets ativos.
- **Schemas JSON:** 12 exemplos de entrada/saída e sete respostas adicionais validados.
- **Preservação do fonte:** nove módulos do ensemble e o consenso original preservados byte a byte.

Os relatórios JSON desta pasta registram os detalhes. A pasta `backtest20/` contém a reprodução desta entrega; a referência anterior fica em `assets/backtest/`.
