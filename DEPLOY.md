# V1 — implantação
Frontend estático: publicar index.html, app.js, style.css e logo.png juntos na pasta /radardeeditais/ do host atual. Supabase já provisionado, chave publishable apenas. Ajustar URL de site e redirecionamentos de Auth para o domínio real e configurar SMTP. Os preços informados na landing são Radar Essencial R$ 200/mês e Radar Estratégico R$ 249/mês. Os botões de assinatura do Radar Essencial e do Radar Estratégico direcionam aos respectivos links de adesão do Akilli Pay, informados pelo titular. A ativação de acesso no Supabase continua independente da página de checkout e deve ser validada antes de automatizar provisão de planos. Nunca use service_role no navegador.
Primeira organização: Akilli Brasil; criar identidade via Auth com e-mail confirmado, preencher perfil e liberar assinatura interna via administrador. Não inserir senha padrão.
Catálogo: apenas registros com evidência oficial, status open, prazo futuro e verificação. A ingestão diária deve usar conexão Supabase autorizada, deduplicar por source_key, registrar execução, atualizar retificações e fechar vencidos. Não publicar leads não verificados.
Estratégico: avaliação humana sob solicitação nesta V1; funcionalidades de scoring, alertas e cobrança dependem de implementação posterior. Testar Auth, RLS entre duas contas, expiração e implantação antes de produção.


## Atualização comercial da landing (08/12/2026)

- Radar Essencial: R$ 200/mês; editais personalizados por interesses, prazos, links oficiais e oportunidades salvas.
- Radar Estratégico: R$ 249/mês; inclui o Essencial e score de aderência, leitura preliminar de elegibilidade e priorização.
- Assessoria avulsa: quatro serviços exibidos sem preços, cada botão 'Solicitar contratação' abre WhatsApp 5581998988498 com mensagem contextualizada.
- Foram atualizados index.html, app.js e style.css. Para publicar na Hostinger, substituir apenas esses três arquivos na pasta public_html/radardeeditais/, mantendo logo.png e sem tocar nos arquivos do WordPress ou no Supabase. Produção na Hostinger não é atualizada automaticamente por commits no GitHub.
- Validar a landing sem login (preços, benefícios e botões), o login, as solicitações de plano, os cards do painel e o layout mobile. A exibição comercial não ativa cobranças nem habilita automaticamente novas funcionalidades do plano.

## Integração de checkout — 08/12/2026

- Botões 'Assinar Essencial' e 'Assinar Estratégico' na landing e painel de assinatura abrem novos separadores com links fixos de adesão do Akilli Pay. O cadastro e o teste grátis do Radar permanecem como fluxos distintos.
- A atualização é apenas do frontend (HTML, JS e CSS), sem inclusão de credenciais privadas ou mudança no banco de dados. O checkout não comprova sincronização automática de pagamentos e permissões no Radar.
- Após substituir os três arquivos na Hostinger, validar os dois redirecionamentos, os botões do WhatsApp, o teste grátis, o cadastro e o painel de assinatura.
