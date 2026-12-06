# Configuração de autenticação do Radar

Ambiente atual: https://akilli-radar-de-editais.vercel.app/
Destino final (quando publicado): https://akillibrasil.com/radardeeditais/

## Supabase hospedado — configuração obrigatória no Dashboard

1. Authentication > URL Configuration: Site URL = https://akilli-radar-de-editais.vercel.app/ (alterar para o endereço institucional após publicação).
2. Redirect URLs: https://akilli-radar-de-editais.vercel.app/ e https://akillibrasil.com/radardeeditais/ (URLs exatas, sem wildcards).
3. Authentication > Email Templates > Confirm signup: assunto "Confirme seu acesso | Akilli Radar de Editais"; colar integralmente supabase/templates/confirm-signup.html no campo HTML. Manter {{ .ConfirmationURL }}, que é gerado pelo Supabase com o token individual e o redirect permitido.
4. Para remetente de marca: configurar SMTP próprio no painel com endereço autorizado do domínio akillibrasil.com e nome Akilli Radar de Editais. Não incluir credenciais no Git. O template não altera o remetente SMTP.
5. Enviar nova confirmação para uma conta de teste ainda não confirmada. Links emitidos antes da correção podem preservar localhost. Não copiar ou registrar tokens. Confirmar que a sessão inicia e que o dashboard aparece (ou configuração de interesses quando o perfil ainda não existe).

O frontend usa URLs exatas e permite reenvio de confirmação, sem desativar verificação de e-mail. A conta institucional já confirmada entra com a senha existente. Nenhuma alteração de Auth hospedado foi feita pelo conector de banco, que não expõe a API de configuração de Auth.
