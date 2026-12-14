// Server-only Akilli Pay API adapter. No credentials or checkout URLs in logs.
const endpoint = "https://pagamentos.akillibrasil.com/api/v1/subscriptions.php";
const plans = { essencial: {title:"Akilli Radar Essencial",amount:"200.00"}, estrategico:{title:"Akilli Radar Estratégico",amount:"249.00"} } as const;
export type Plan = keyof typeof plans;
async function request(method:string, id?:number, body?:object) {
  const key = Deno.env.get("AKILLI_PAY_API_KEY");
  if (!key) throw new Error("akilli_pay_not_configured");
  const response = await fetch(endpoint + (id === undefined ? "" : "?id="+id), {
    method, headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:body ? JSON.stringify(body):undefined, redirect:"error",signal:AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("akilli_pay_http_"+response.status);
  const data = await response.json();
  if(data.ok !== true) throw new Error("akilli_pay_invalid_response");
  return data;
}
export async function createCheckout(plan:Plan, reference:string) {
  if (!Object.hasOwn(plans,plan) || !/^[a-zA-Z0-9_.:@-]{1,120}$/.test(reference)) throw new Error("invalid_checkout");
  const data = await request("POST",undefined,{...plans[plan],external_reference:reference,activation_mode:"after_confirmation"});
  const url = new URL(data.checkout_url);
  if (!Number.isSafeInteger(data.id) || data.id <= 0 || url.origin !== "https://pagamentos.akillibrasil.com" || url.pathname !== "/aderir.php" || !url.searchParams.get("t")) throw new Error("invalid_checkout_response");
  return {id:data.id,checkout_url:url.href,state:data.state};
}
export async function getStatusById(id:number) {
  if (!Number.isSafeInteger(id)||id<=0) throw new Error("invalid_id");
  const data = await request("GET",id);
  const sub = data.subscription;
  if (!sub || sub.id !== id || typeof sub.access_granted !== "boolean") throw new Error("subscription_mismatch");
  return sub;
}
export async function getStatus(id:number, reference:string) {
  const sub = await getStatusById(id);
  if (sub.external_reference !== reference) throw new Error("subscription_mismatch");
  return sub;
}
