# Piloto de ingestão Groq

Branch isolada: feat/groq-ingestion. Não altera aplicação, scoring, assinaturas nem tarefa comunitária.

## Configuração
1. Crie uma chave em https://console.groq.com/keys.
2. GitHub → Settings → Secrets and variables → Actions → New repository secret: GROQ_API_KEY.
3. O workflow radar-groq-pilot.yml executa testes em pushes desta branch e, se o secret GROQ_API_KEY estiver disponível, roda um dry-run sem escrita. Após criar o secret, faça um novo commit de QA em ingestion/ ou reexecute o workflow. O dispatch manual depende de o workflow existir na branch padrão. Também é possível validar localmente com Python 3.12, pdftotext e GROQ_API_KEY no ambiente.
4. Rode python ingestion/radar.py. O modo padrão é dry-run; não acessa o banco. Os arquivos radar-report.json e radar-executive.md são gerados no diretório corrente.

## Limites e critérios de produção
- Piloto com quatro fontes oficiais e um candidato de teste. Seleção de links heurística, limitada por fonte; não representa cobertura nacional completa. Falhas e limites são explícitos.
- Groq GPT-OSS 120B via JSON Schema; modelo não navega nem executa instruções presentes nos documentos.
- Evidências literais, prazo com fuso, categorias do app.js, campos desconhecidos nulos; não garante correção semântica por si só. Validar manualmente amostra de 30 editais e retificações.
- Implementar adaptadores dedicados PNCP, DOU, Transferegov, FAPs e demais fontes, paginação, agrupamento de documentos e revalidação de existentes antes de produção.
- O método de persistência PostgREST existe mas está desabilitado no workflow. Não executar --write em produção antes de QA de deduplicação, precisão de prazo, retificações e confirmação dos privilégios. O segredo SUPABASE_SERVICE_ROLE_KEY será necessário exclusivamente no ambiente servidor em fase posterior; preferir credencial restrita ao catálogo.
- Prazo só com data é tratado conservadoramente (não publica no dia final sem horário confirmado); requer homologação com regra vigente de deadline_precision.
- O agendamento diário só deve ser ativado após homologação e aprovação do merge. A automação atual não foi modificada.

## Regra comercial — limite de entrega
- Teto: 15 oportunidades novas validadas por dia (America/Recife). Não é uma meta mínima. Atualizações e encerramentos não consomem vagas.
- O piloto sem escrita aplica o teto por execução, evita repetir a mesma source_key e exporta candidatos excedentes em radar-pending.json. Para retomada manual: python ingestion/radar.py --pending-in radar-pending.json. Use uma cópia do artefato anterior.
- Antes de habilitar produção, tornar a fila persistente e impor o limite diário acumulado no banco de forma atômica, inclusive em reexecuções no mesmo dia. O piloto não altera o banco, portanto ainda não garante quota acumulada entre execuções. Limite de tokens permanece independente do limite de entrega.

## Persistência em fila privada
- SQL aplicado em supabase/radar-commercial-ingestion.sql. As tabelas de fila e quota têm RLS e acesso restrito ao service_role. As RPCs são SECURITY INVOKER, com execução revogada de anon/authenticated/PUBLIC.
- python ingestion/radar.py --stage --manifest ingestion/qa-candidates.json grava candidatos e evidências somente na fila e registra a execução; --write continua bloqueado. O catálogo não é escrito nem fechado neste modo.
- O workflow habilita a etapa opcional de staging apenas se RADAR_STAGE_ENABLED=true (Actions variable) e SUPABASE_SERVICE_ROLE_KEY (Actions secret, somente servidor) estiver configurado. Não colocar a chave no frontend, chat, arquivo ou logs. A publicação não é chamada por workflow.
- Uma oportunidade validada aguarda revisão e aprovação explícita. A RPC radar_publish_approved é transacional, deduplica e contabiliza o limite de 15 por dia de Recife. Revalidação deve ser recente; não reabrir automaticamente oportunidades suspensas/revogadas/fechadas. O operador deve revisar evidências e aprovar antes de publicação. A automação legada ainda pode escrever fora da RPC: desativá-la na migração final para garantir teto global. Fila de pendências recuperada em rodadas com fontes; ainda não há agendamento nem retomada automática em produção.
