const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS"};
Deno.serve((req)=>{
  if(req.method==="OPTIONS") return new Response(null,{headers:cors});
  return new Response(JSON.stringify({error:"endpoint_retired",message:"Use the current Radar billing flow."}),{
    status:410,
    headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}
  });
});