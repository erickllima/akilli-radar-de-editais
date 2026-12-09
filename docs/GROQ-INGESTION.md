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
