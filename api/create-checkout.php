<?php
declare(strict_types=1);
/** Akilli Radar -> Akilli Pay. Cria um convite individual no servidor. */
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
function reply(int $code, string $message, ?string $url=null): never {
    http_response_code($code);
    $response=['ok'=>$code>=200&&$code<300,'message'=>$message];
    if ($url!==null) $response['checkout_url']=$url;
    echo json_encode($response,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);
    exit;
}
if (($_SERVER['REQUEST_METHOD']??'')!=='POST') {header('Allow: POST');reply(405,'Use POST.');}
if ((($_SERVER['HTTPS']??'')==='off') || (empty($_SERVER['HTTPS']) && (string)($_SERVER['SERVER_PORT']??'')!=='443')) reply(403,'HTTPS obrigatório.');
$origin=parse_url((string)($_SERVER['HTTP_ORIGIN']??''));
$host=strtolower((string)($_SERVER['HTTP_HOST']??''));
if (!is_array($origin)||($origin['scheme']??'')!=='https'||strtolower((string)($origin['host']??''))!==$host||isset($origin['port'])||isset($origin['user'])) reply(403,'Origem não autorizada.');
if (strtolower(trim(explode(';',(string)($_SERVER['CONTENT_TYPE']??''))[0]))!=='application/json') reply(415,'Envie JSON.');
if ((int)($_SERVER['CONTENT_LENGTH']??0)>1024) reply(413,'Conteúdo excessivo.');
$raw=file_get_contents('php://input',false,null,0,1025);
if ($raw===false||strlen($raw)>1024) reply(413,'Conteúdo excessivo.');
$data=json_decode($raw,true);
$plans=[
  'essencial'=>['title'=>'Akilli Radar de Editais - Essencial','amount'=>'200,00'],
  'estrategico'=>['title'=>'Akilli Radar de Editais - Estratégico','amount'=>'249,00']
];
if (!is_array($data)||!isset($data['plan'])||!is_string($data['plan'])||!isset($plans[$data['plan']])) reply(422,'Plano inválido.');
// Limite de tentativas por IP e por janela de 15 minutos, em diretório fora do site.
try {
  $dir=sys_get_temp_dir().'/radar-checkout-limits';
  if(!is_dir($dir)&&!mkdir($dir,0700,true)&&!is_dir($dir)) throw new RuntimeException('Diretório');
  $file=$dir.'/'.hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown')).'.json';
  $f=fopen($file,'c+'); if(!$f||!flock($f,LOCK_EX))throw new RuntimeException('Lock');
  $old=json_decode(stream_get_contents($f)?:'[]',true);
  $now=time(); $events=is_array($old)?array_values(array_filter($old,static fn($t)=>is_int($t)&&$t>$now-900)):[];
  if(count($events)>=10) {flock($f,LOCK_UN);fclose($f);reply(429,'Muitas tentativas. Aguarde alguns minutos.');}
  $events[]=$now;rewind($f);ftruncate($f,0);fwrite($f,json_encode($events));fflush($f);flock($f,LOCK_UN);fclose($f);
} catch(Throwable $e) { error_log('Radar checkout: rate limiter indisponível');reply(503,'Checkout temporariamente indisponível.');}
$key=trim((string)(getenv('AKILLI_PAY_API_KEY')?:''));
if($key===''){
  $config=dirname(__DIR__).'/private/akilli-pay.config.php';
  if(is_file($config))$key=trim((string)require $config);
}
if($key===''||str_contains($key,'SUBSTITUIR'))reply(503,'Checkout não configurado. Contate o suporte.');
if(!function_exists('curl_init'))reply(503,'cURL não habilitado no PHP.');
$plan=$plans[$data['plan']];
$payload=json_encode([
  'title'=>$plan['title'],'amount'=>$plan['amount'],
  'external_reference'=>'radar-'.bin2hex(random_bytes(16)),
  'activation_mode'=>'immediate'
],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE);
$h=curl_init('https://pagamentos.akillibrasil.com/api/v1/subscriptions.php');
curl_setopt_array($h,[
  CURLOPT_POST=>true,CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,
  CURLOPT_CONNECTTIMEOUT=>5,CURLOPT_TIMEOUT=>15,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,
  CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$key,'Content-Type: application/json','Accept: application/json'],
  CURLOPT_POSTFIELDS=>$payload
]);
$result=curl_exec($h);$code=(int)curl_getinfo($h,CURLINFO_RESPONSE_CODE);$err=curl_errno($h);curl_close($h);
if($err!==0||!is_string($result)) {error_log('Radar checkout: falha na conexão');reply(502,'Falha na conexão com Akilli Pay.');}
$pay=json_decode($result,true);
if(!is_array($pay)||$code<200||$code>=300||($pay['ok']??false)!==true){
  error_log('Radar checkout: API retornou HTTP '.$code);
  if($code===429)reply(429,'Limite diário de checkouts atingido.');
  reply(502,'Não foi possível gerar um novo link.');
}
$url=$pay['checkout_url']??null;
$parts=is_string($url)?parse_url($url):false;
if(!is_array($parts)||($parts['scheme']??'')!=='https'||($parts['host']??'')!=='pagamentos.akillibrasil.com'||($parts['path']??'')!=='/aderir.php'||!isset($parts['query']))reply(502,'Checkout inválido.');
parse_str($parts['query'],$query);
if(!isset($query['t'])||!is_string($query['t'])||!preg_match('/^[a-f0-9]{64}$/D',$query['t']))reply(502,'Token inválido.');
reply(200,'Checkout criado.',$url);
