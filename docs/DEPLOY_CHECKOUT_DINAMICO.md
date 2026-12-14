# Radar de Editais × Akilli Pay — integração pela Edge Function Supabase

## Por que esta arquitetura?
A versão inicial carregava dois convites fixos em `app.js` e, depois, utilizava `api/create-checkout.php` na Hostinger. Os convites do Akilli Pay são individuais e de uso único; o backend PHP exigia outra configuração de segredo na Hostinger. A integração agora usa a Edge Function Supabase `radar-create-checkout`.

A Edge Function já foi implantada no projeto **akilli-radar-de-editais** (`rsikhxobeadkersjrzlg`) com **verify_jwt=true**. A função autentica a pessoa no Supabase, fixa os preços do serviço no servidor e usa um Secret para chamar a API do Akilli Pay. A chave nunca deve aparecer no JavaScript, HTML ou repositório.

## Etapa 1: cadastro do Secret
No Supabase Dashboard, projeto `akilli-radar-de-editais`, abra:

https://supabase.com/dashboard/project/rsikhxobeadkersjrzlg/functions/secrets

Cadastre:
- **Nome:** `AKILLI_PAY_API_KEY`
- **Valor:** a chave ativa do Radar, gerada em https://pagamentos.akillibrasil.com/integracoes.php

Salve. Não envie o valor da chave por mensagens, screenshots ou GitHub. Se a chave já não estiver disponível, gere outra e revogue a anterior após concluir a migração.

## Etapa 2: publicar o frontend na Hostinger
Envie para a pasta `public_html/radardeeditais/`:
- `app.js`
- `index.html`

Estes arquivos estão na branch `fix/checkout-individual-akilli-pay-20261214`. O `index.html` já carrega `app.js` com nova versão para evitar cache.

**Não envie mais nenhum segredo para a Hostinger.** Após testar a nova integração, exclua do servidor estes arquivos obsoletos:
- `api/create-checkout.php`
- `private/akilli-pay.config.php` (arquivo com chave antiga)
- `private/akilli-pay.config.example.php`, se existir.

Se `private/` tiver outros arquivos, não remova a pasta inteira. Se não houver mais arquivos privados, pode remover a pasta e seu `.htaccess` após o teste.

## Etapa 3: testar
1. Abra o Radar e clique em **Assinar Essencial** ou **Assinar Estratégico**.
2. Caso não esteja autenticado, faça login/cadastro no Radar. É necessário ter conta e perfil concluído.
3. O navegador chama `db.functions.invoke('radar-create-checkout', {body:{plan}})` com o JWT da sessão Supabase.
4. A função busca `AKILLI_PAY_API_KEY` no ambiente, cria um novo convite no Akilli Pay e devolve `checkout_url`.
5. O navegador redireciona para `https://pagamentos.akillibrasil.com/aderir.php?t=...`.

Teste ao menos duas contratações de demonstração e confira que os links são diferentes, sem necessidade de concluir pagamentos reais.

## Diagnósticos
- **401:** sessão expirada ou login ausente.
- **403:** origem do navegador não permitida. Origens aprovadas: `https://akillibrasil.com`, `https://www.akillibrasil.com` e `https://akilli-radar-de-editais.vercel.app`.
- **503 Integração ainda não configurada:** falta `AKILLI_PAY_API_KEY` nos Edge Function Secrets.
- **502:** API do Akilli Pay indisponível, chave revogada, formato inesperado ou problema no serviço. Use logs da função para investigar sem divulgar segredos.
- **429:** limite de geração de convites atingido.

Logs: https://supabase.com/dashboard/project/rsikhxobeadkersjrzlg/functions/radar-create-checkout/logs

## Segurança e limitações
- O valor do plano é decidido exclusivamente na função: Essencial **R$ 200,00/mês** e Estratégico **R$ 249,00/mês**.
- A chave é enviada somente no cabeçalho Authorization do pedido **servidor → Akilli Pay**.
- A função só atende requisições autenticadas e valida a sessão também no Supabase Auth.
- A função valida a URL de retorno antes de repassá-la ao navegador.
- Login + limites da API do Akilli Pay reduzem abusos; para escala, implemente limitação persistente por usuário e monitoramento de anomalias.
- **Não há ainda provisionamento automático do plano do Radar no Supabase após adesão/pagamento.** É uma segunda integração, que não deve ser confundida com geração de links.
- O Pix continua sujeito à verificação manual prevista na conta recebedora.
- Para uma instalação que ainda sirva a versão estática do Vercel, confirme que o JS publicado corresponde à branch de atualização.

## Rollback
Se houver falha, restaure o backup de `app.js` e `index.html` da Hostinger. A Edge Function pode ficar implantada sem ser chamada. Não reintroduza tokens fixos de uso único.
