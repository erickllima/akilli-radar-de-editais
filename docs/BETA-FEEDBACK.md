# Pesquisa de beta — beta-v1
Acessível por usuários autenticados, inclusive após o fim da assinatura para avaliar o teste. Uma resposta editável por usuário/versão, com RLS para leitura e gravação própria. Não é anônima. Não gera contratação. Notas 1–5; NPS opcional 0–10; não avaliado é NULL, não zero. Tempo economizado, resultado, intenção de uso e compra são autodeclarados. Contato é opt-in separado. Os comentários não devem conter dados sensíveis. Para análise administrativa autorizada no SQL Editor:

```sql
select count(*) as respostas, round(avg(overall),2) as satisfacao, round(avg(relevance),2) as aderencia, round(avg(strategic_value),2) as valor_estrategico, count(nps) as respostas_nps, round(100.0*(count(*) filter(where nps>=9)-count(*) filter(where nps<=6))/nullif(count(nps),0),1) as nps, count(*) filter(where purchase_intent='yes') as intencao_sim from public.beta_feedback;
select purchase_intent,preferred_plan,monthly_budget,count(*) from public.beta_feedback group by 1,2,3 order by 4 desc;
select strengths,friction,missing_opportunities,score_example,next_feature,bug_details from public.beta_feedback;
```
A consulta administrativa não é exposta aos assinantes. Definir política de retenção e privacidade antes de ampliar o beta.