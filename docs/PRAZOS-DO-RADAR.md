# Prazos de oportunidades

`deadline_precision` representa o que a fonte oficial informou:

- `timestamp`: prazo com data e horário oficiais; preserve os dois.
- `date`: data oficial sem horário; mantenha a convenção do Radar (encerramento às 23h59, abertura às 00h00, fuso de Recife, salvo indicação oficial). Exiba que o horário não foi confirmado.
- `rolling`: fluxo contínuo declarado pela fonte, sem dia de encerramento geral. `deadline: null`.
- `not_indicated`: o órgão indica inscrições abertas, mas não informa o dia de encerramento nem declara fluxo contínuo. `deadline: null`.

Para publicar sem data, confirme inscrições abertas e o tipo de prazo no regulamento/fonte oficial e preserve a evidência. Sem evidência explícita de inscrição vigente, deixe em revisão. Não use datas sentinela. Revalide a disponibilidade periodicamente e feche ou suspenda quando a fonte indicar. Não reabra itens históricos por ausência de informação.

Apenas o catálogo autenticado lê oportunidades verificadas abertas e compatíveis com o perfil. Oportunidades sem data não aparecem na urgência de 7 dias e ficam após as datadas na ordenação por prazo.

Implantação: fazer backup dos quatro arquivos estáticos publicados; aplicar a migração no projeto do Radar; atualizar `radar-admin` preservando autenticação e a dependência `../_shared/akilli-pay.ts`; publicar `app.js`, `admin.js`, `index.html` e `admin.html` (os HTMLs por último, para o cache bust). Depois de validar o painel, publicar os dados. Testes: `node --test tests/*.test.cjs`.
