# Programas de apoio no Radar
O filtro Programas de apoio reúne chamadas de incubação, aceleração, mentoria,
validação, acesso a mercado e apoio técnico sem repasse de recursos. Fomento
financeiro seleciona fomento e crédito; prêmios e contratações mantêm suas
categorias. Um subsídio aplicado a um serviço não é dinheiro repassado.
O catálogo existente é mantido: não há alteração de tabelas, planos ou políticas.

## Sebrae Startups
Use o índice https://programas.sebraestartups.com.br/index/programas, os editais
do Sebrae de cada estado (começando por PE) e as páginas dos parceiros.
Confirme a seleção e o prazo na ficha individual e no regulamento, não no selo
do índice. Publique apenas seleções abertas com regras verificáveis; registre
mapas, formulários de interesse, eventos soltos e chamadas encerradas na fila
com o motivo. Data sem horário usa deadline_precision = date; conflito
relevante vai para revisão. Deduplicate por programa, realizador e turma,
consolidando aliases /in e registros já existentes em fontes parceiras.

Descreva o benefício principal em resource_type (p.ex. Programa de
pré-incubação, Aceleração e mentorias), a entrega em summary, a elegibilidade
e o território nos campos existentes e custo ou contrapartida em counterpart.
Deixe amount nulo quando não há repasse. Desconhecido não significa gratuito.

## Teste e deploy
Execute node --test tests/resource-filters.test.cjs. Publique app.js e
index.html em public_html/radardeeditais na Hostinger e confira a mesma
versão nos dois arquivos; o cache do app é quebrado pelo parâmetro no HTML.
