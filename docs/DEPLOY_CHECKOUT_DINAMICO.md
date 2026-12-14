# Correção checkout Akilli Pay — Radar

O Radar utilizava links fixos de adesão individuais e de uso único, causando a mensagem “Convite usado, revogado ou expirado”.

## Deploy na Hostinger

1. Publicar **app.js**, **api/create-checkout.php**, **private/.htaccess**, **private/akilli-pay.config.example.php** no diretório `public_html/radardeeditais/`.
2. Copiar `private/akilli-pay.config.example.php` como `private/akilli-pay.config.php`; substituir a string de exemplo por uma **chave API privada** criada em https://pagamentos.akillibrasil.com/integracoes.php. Alternativamente, configurar variável de ambiente `AKILLI_PAY_API_KEY`.
3. Nunca enviar a chave para o GitHub, HTML ou JavaScript; manter a pasta privada protegida. Preferir segredo fora de public_html se o host permitir.
4. Confirmar PHP 8.1+, cURL e HTTPS.
5. Limpar cache de `app.js`, acessar a landing Radar, clicar Essencial e Estratégico; cada contratação deve gerar um **novo** link de adesão.
6. Validar o plano e valores (Essencial R$ 200,00; Estratégico R$ 249,00), **sem efetuar transação de teste sem consentimento**.

O backend PHP funciona na Hostinger e não na prévia estática da Vercel. Para deploy serverless, implementar função equivalente com chave em variável de ambiente.

## Limitações e segurança

- O checkout do Akilli Pay disponibiliza links individuais de uso único válidos por 14 dias.
- API limita 30 links por dia por conta. Endpoint local limita 10 tentativas por IP a cada 15 minutos.
- A geração de link não confirma Pix nem ativa automaticamente o plano no Supabase do Radar. O Radar precisa consultar status no backend e provisionar acesso pelo fluxo seguro existente.
- Pix continua com conferência manual; modalidade de acesso integrado pode permitir 72 horas provisórias conforme a versão vigente do Akilli Pay.
- Não reutilizar tokens ou referências externas entre clientes.
