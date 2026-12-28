# Coleta e persistência verificadas — v2

A coleta comercial diária usa a automação agendada existente, não o workflow de empacotamento do frontend. A migração adiciona duas funções SQL com SECURITY INVOKER, disponíveis somente a postgres/service_role. Não muda as regras de publicação, quota diária, RLS ou dados existentes.

## Contrato obrigatório
1. Antes da busca, abra um recibo com `select public.radar_start_ingestion_v2('daily',(now() at time zone 'America/Recife')::date);`. Guarde o UUID. Recuperações manuais usam `recovery`, nunca `daily`.
2. Pesquise/grave incrementalmente cada candidato no catálogo/fila respeitando as regras existentes. Guarde um manifesto cumulativo de objetos:
   - `url`: URL usada como chave da fila, única no manifesto; `source_key`: identidade estável do catálogo;
   - `outcome`: inserted, updated, duplicate, rejected, review, closed ou error;
   - `expected`: objeto com status, deadline (ISO 8601 ou null), deadline_precision, evidence_url, obrigatório para inserted/updated/closed. Rejeitados/review precisam de motivo realmente gravado na fila.
   - auditorias de catálogo sem URL usam source_key e outcome updated/closed; não invente candidato.
3. Em cada checkpoint, chame `select public.radar_verify_ingestion_v2('<uuid>'::uuid, '<manifesto cumulativo>'::jsonb, '<cobertura cumulativa>'::jsonb, false);`. Cobertura é objeto agrupado pelas chaves 1..6. Cada lote traz status (complete/partial/failed) e array sources com evidências das consultas, resultados reais e limitações. Só marque complete quando todos os componentes exigidos daquele lote forem realmente verificados. Não omita identidades registradas em checkpoints anteriores.
4. Termine chamando a mesma função com true. Se houver divergência, repare antes de finalizar quando possível. Uma finalização não pode ser sobrescrita por outra. Consulte separadamente a linha de ingestion_runs pelo UUID depois do retorno.

A função compara a identidade original, last_seen_at, vínculo published/opportunity_id, source_key, novidade real e campos esperados. Contagens do catálogo são IDs distintos, não número de URLs. A auditoria identifica filas e gravações de catálogo que ficaram fora do manifesto. A prova do conteúdo da fonte continua responsabilidade do coletor, e não da base.

Resultados: status=running antes da finalização; success somente para recibo completo (6/6 lotes completos, sem divergências nem registros omitidos); partial para cobertura incompleta com progresso verificado; failed para divergência, erro ou ausência de progresso. Resultados bem-sucedidos: complete, zero_new_verified (candidatos com resultados confirmados mas sem inserções) ou zero_candidates_verified (nenhum candidato e cobertura completa). Uma publicação/revalidação manual não prova entrega diária.

## Auditoria independente
Um verificador posterior deve consultar SQL diretamente e comparar o registro da execução diária agendada com um recibo `source_report.persistence_v2.mode = daily` e `delivery_day` do dia Recife. Validar completed_at, status, verified, finalized, counts, IDs e vínculos da fila. Ausência de recibo, recibo de recuperação, status parcial/falho/running, resultado inconsistente ou IDs não encontrados exigem alerta. O estado administrativo "completed" da automação externo ao banco não comprova gravação.

## Testes
Execute tests/ingestion-persistence-v2.sql contra banco de homologação ou console SQL autorizado. Os fixtures são revertidos dentro de subtransação, inclusive atualização de quota. A migração foi validada com os 11 cenários de regressão: falso insert, zero sem cobertura, zero legítimo, fila omitida, rejeição verificada, identidade omitida de checkpoint, finalização rejeitada legítima, inserção verificada, duplicado, campo divergente, atualização parcial confirmada.
