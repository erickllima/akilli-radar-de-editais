// Akilli Radar de Editais — checkout individual via Akilli Pay.
// Credencial privada: configure AKILLI_PAY_API_KEY em Edge Function Secrets.
const origins = new Set([
  "https://akillibrasil.com",
  "https://www.akillibrasil.com",
  "https://akilli-radar-de-editais.vercel.app",
]);
const plans: Record<string, { title: string; amount: string }> = {
  essencial: { title: "Akilli Radar de Editais - Essencial", amount: "200,00" },
  estrategico: { title: "Akilli Radar de Editais - Estratégico", amount: "249,00" },
};

function jsonResponse(status: number, data: Record<string, unknown>, origin: string | null): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Vary": "Origin",
  };
  if (origin && origins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "authorization, apikey, content-type, x-client-info";
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  }
  return new Response(JSON.stringify(data), { status, headers });
}

Deno.serve(async (request: Request): Promise<Response> => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") {
    return origins.has(origin || "")
      ? jsonResponse(200, { ok: true }, origin)
      : jsonResponse(403, { ok: false, message: "Origem não autorizada." }, null);
  }
  if (request.method !== "POST") return jsonResponse(405, { ok: false, message: "Use POST." }, origin);
  if (!origin || !origins.has(origin)) return jsonResponse(403, { ok: false, message: "Origem não autorizada." }, null);
  const bearer = request.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+$/i.test(bearer)) {
    return jsonResponse(401, { ok: false, message: "Faça login para contratar." }, origin);
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableString = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  const legacyAnon = Deno.env.get("SUPABASE_ANON_KEY");
  let publishable = legacyAnon || "";
  if (publishableString) {
    try {
      const keys = JSON.parse(publishableString);
      if (typeof keys.default === "string") publishable = keys.default;
    } catch (_) {
      return jsonResponse(503, { ok: false, message: "Autenticação indisponível." }, origin);
    }
  }
  if (!supabaseUrl || !publishable) {
    return jsonResponse(503, { ok: false, message: "Configuração de autenticação incompleta." }, origin);
  }

  try {
    // Validação online do usuário: não confiar só no Origin ou na chave publishable.
    const authResult = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { "Authorization": bearer, "apikey": publishable },
      signal: AbortSignal.timeout(8000),
    });
    if (!authResult.ok) return jsonResponse(401, { ok: false, message: "Sessão inválida. Entre novamente." }, origin);
    const authUser = await authResult.json();
    if (!authUser?.id || !/^[0-9a-f-]{36}$/i.test(authUser.id)) {
      return jsonResponse(401, { ok: false, message: "Sessão inválida." }, origin);
    }

    const contentType = request.headers.get("content-type") || "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      return jsonResponse(415, { ok: false, message: "Envie JSON." }, origin);
    }
    const bodyRaw = await request.text();
    if (bodyRaw.length > 512) return jsonResponse(413, { ok: false, message: "Solicitação muito grande." }, origin);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(bodyRaw);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("JSON inválido");
    } catch (_) {
      return jsonResponse(400, { ok: false, message: "JSON inválido." }, origin);
    }
    const plan = typeof body.plan === "string" ? plans[body.plan] : undefined;
    if (!plan) return jsonResponse(422, { ok: false, message: "Plano inválido." }, origin);

    const apiKey = Deno.env.get("AKILLI_PAY_API_KEY")?.trim();
    if (!apiKey) return jsonResponse(503, { ok: false, message: "Integração ainda não configurada no Supabase." }, origin);

    const externalRef = `radar-${authUser.id}-${crypto.randomUUID()}`;
    const payResponse = await fetch("https://pagamentos.akillibrasil.com/api/v1/subscriptions.php", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: JSON.stringify({
        title: plan.title,
        amount: plan.amount,
        external_reference: externalRef,
        activation_mode: "immediate",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(14000),
    });
    if (payResponse.status === 429) {
      return jsonResponse(429, { ok: false, message: "Limite de checkouts atingido. Tente novamente mais tarde." }, origin);
    }
    if (!payResponse.ok) {
      // Apenas códigos e IDs seguros; nunca registrar payload ou token de pagamento.
      let diagnosticCode = "upstream_unavailable";
      let requestId: string | null = null;
      try {
        const payload = await payResponse.json();
        const rawCode = payload?.diagnostic_code || payload?.error;
        if (typeof rawCode === "string" && /^[a-z_]{3,64}$/.test(rawCode)) diagnosticCode = rawCode;
        if (typeof payload?.request_id === "string" && /^[a-f0-9]{16}$/.test(payload.request_id)) {
          requestId = payload.request_id;
        }
      } catch (_) { /* Falha na aplicação antes da resposta JSON */ }
      console.error("Radar checkout Akilli Pay HTTP", payResponse.status, "code", diagnosticCode, "request", requestId || "none");
      const message = payResponse.status === 503
        ? "Akilli Pay indisponível para criar assinaturas. Código: " + diagnosticCode + (requestId ? " | referência: " + requestId : "")
        : "Akilli Pay recusou o checkout (HTTP " + payResponse.status + "). Código: " + diagnosticCode;
      return jsonResponse(502, { ok: false, message, upstream_status: payResponse.status, diagnostic_code: diagnosticCode, request_id: requestId }, origin);
    }
    const payData = await payResponse.json();
    const checkoutUrl = payData?.checkout_url;
    if (payData?.ok !== true || typeof checkoutUrl !== "string") {
      return jsonResponse(502, { ok: false, message: "Resposta inválida do Akilli Pay." }, origin);
    }
    let parsed: URL;
    try { parsed = new URL(checkoutUrl); }
    catch (_) { return jsonResponse(502, { ok: false, message: "Link de checkout inválido." }, origin); }
    if (parsed.origin !== "https://pagamentos.akillibrasil.com"
      || parsed.pathname !== "/aderir.php"
      || !/^[a-f0-9]{64}$/i.test(parsed.searchParams.get("t") || "")) {
      return jsonResponse(502, { ok: false, message: "Link de checkout inválido." }, origin);
    }
    return jsonResponse(200, { ok: true, checkout_url: checkoutUrl }, origin);
  } catch (error) {
    // Nunca registrar chaves nem links de pagamento em logs.
    console.error("Radar checkout: falha operacional", error instanceof Error ? error.name : "unknown");
    return jsonResponse(502, { ok: false, message: "Não foi possível gerar o checkout. Tente novamente." }, origin);
  }
});
