# V1 — implantação
Frontend estático: publicar index.html, app.js, style.css e logo.png juntos na pasta /radardeeditais/ do host atual. Supabase já provisionado, chave publishable apenas. Ajustar URL de site e redirecionamentos de Auth para o domínio real e configurar SMTP. Os preços informados na landing são Radar Essencial R$ 200/mês e Radar Estratégico R$ 249/mês. O checkout recorrente não foi ativado por esta atualização: solicitações continuam registradas sem débito. A integração de cobrança com o Akilli Pay exige validação separada. Nunca use service_role no navegador.
Primeira organização: Akilli Brasil; criar identidade via Auth com e-mail confirmado, preencher perfil e liberar assinatura interna via administrador. Não inserir senha padrão.
Catálogo: apenas registros com evidência oficial, status open, prazo futuro e verificação. A ingestão diária deve usar conexão Supabase autorizada, deduplicar por source_key, registrar execução, atualizar retificações e fechar vencidos. Não publicar leads não verificados.
Estratégico: avaliação humana sob solicitação nesta V1; funcionalidades de scoring, alertas e cobrança dependem de implementação posterior. Testar Auth, RLS entre duas contas, expiração e implantação antes de produção.


## Atualização comercial da landing (08/12/2026)

- Radar Essencial: R$ 200/mês; editais personalizados por interesses, prazos, links oficiais e oportunidades salvas.
- Radar Estratégico: R$ 249/mês; inclui o Essencial e score de aderência, leitura preliminar de elegibilidade e priorização.
- Assessoria avulsa: submissão e acompanhamento (a partir de R$ 1.900 + 0,5%); redação de proposta (a partir de R$ 3.200 + 1%); redação, submissão e acompanhamento (a partir de R$ 4.900 + 2%); desenvolvimento integral, submissão e acompanhamento (a partir de R$ 9.900 + 4%). Percentuais dependem de contrato e viabilidade conforme o edital.
- Foram atualizados index.html, app.js e style.css. Para publicar na Hostinger, substituir apenas esses três arquivos na pasta public_html/radardeeditais/, mantendo logo.png e sem tocar nos arquivos do WordPress ou no Supabase. Produção na Hostinger não é atualizada automaticamente por commits no GitHub.
- Validar a landing sem login (preços, benefícios e botões), o login, as solicitações de plano, os cards do painel e o layout mobile. A exibição comercial não ativa cobranças nem habilita automaticamente novas funcionalidades do plano.
