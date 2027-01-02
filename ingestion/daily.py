"""Persistent daily Radar runner. Production writes only with --apply; manual trial is a recovery receipt. Receipt v2 is authoritative."""
import argparse, datetime as dt, json, os, re, sys, time, urllib.parse, xml.etree.ElementTree as ET
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo
from radar import Store, Groq, document, collect, validate, request, areas, now, host_ok, norm, parse_html, UFS

ROOT=Path(__file__).resolve().parents[1]
RECIFE=ZoneInfo("America/Recife")
MAX_CANDIDATES=int(os.getenv("RADAR_MAX_PER_SOURCE","8"))
MAX_SEMANTIC_PER_SOURCE=int(os.getenv("RADAR_MAX_SEMANTIC_PER_SOURCE","2"))
VALIDATION_SECONDS=int(os.getenv("RADAR_VALIDATION_SECONDS","3300"))
FIELDS=("status","deadline","deadline_precision","evidence_url")
PNCP="https://pncp.gov.br/api/consulta/v1"
def encoded(v): return urllib.parse.quote(str(v),safe="")
def get_json(url,hosts,empty_204_json=None):
    raw,_,_=request(url,hosts=hosts,retries=2,empty_204_json=empty_204_json)
    return json.loads(raw)
def local_time(value,end=False):
    if not value: return None
    if len(value)==10:
        return dt.datetime.combine(dt.date.fromisoformat(value),dt.time(23,59) if end else dt.time(),RECIFE)
    x=dt.datetime.fromisoformat(value.replace("Z","+00:00"))
    return x.replace(tzinfo=RECIFE) if x.tzinfo is None else x
def interest(title):
    t=norm(title)
    tests=[("Saúde e biotecnologia",r"saúde|médic|medicamento|hospital|odontol"),("Agro, alimentos e GeoTech",r"agricultura|aliment|agro|rural"),("Educação",r"educa|escol|ensino|formaç"),("Cultura e economia criativa",r"cultur|artist|música|teatro|artes"),("Comunicação e audiovisual",r"marketing|comunica[cç][aã]o|publicidade|audiovisual|pe[cç]as promocionais|m[ií]dia"),("IA, dados e automação",r"inteligência artificial|automação|ciência de dados"),("Software e SaaS",r"software|sistema informatizado|desenvolvimento de sistemas"),("Meio ambiente e clima",r"clima|ambient|reciclagem|saneamento|resíduos"),("Impacto social e inclusão",r"social|acessibilidade|inclus"),("Mobilidade e cidades",r"mobilidade|transporte|urban"),("Energia e indústria",r"energia|industrial|indústria"),("Pesquisa, ciência e P&D",r"pesquisa|científic|ciência"),("Startups e empreendedorismo",r"startup|empreendedor|incubação|aceleração"),("Esporte",r"esport"),("Turismo",r"turismo")]
    return [x for x,p in tests if re.search(p,t) and x in areas()][:3] or ["Outros"]
def pncp_candidate(d):
    ident=str(d.get("numeroControlePNCP",""))
    m=re.fullmatch(r"(\d{14})-1-(\d+)/([0-9]{4})",ident)
    if not m: raise ValueError("identidade PNCP inválida")
    cnpj,seq,year=m.groups()
    p=f"{cnpj}/{year}/{int(seq)}"
    return {"theme":(d.get("objetoCompra") or ident)[:200],"resource_type":"Compras Públicas","interests":interest(d.get("objetoCompra") or ident),"source":"pncp","institution":d.get("orgaoEntidade",{}).get("razaoSocial") or "PNCP","url":"https://pncp.gov.br/app/editais/"+p,"evidence_url":PNCP+"/orgaos/"+cnpj+"/compras/"+year+"/"+str(int(seq)),"key":"pncp-"+ident.replace("/","-"),"title":d.get("objetoCompra") or ident,"hosts":["pncp.gov.br"],"kind":"pncp"}
def pncp_extract(c,d,at):
    if pncp_candidate(d)["key"]!=c["key"]: raise ValueError("identidade diverge")
    start=local_time(d.get("dataAberturaProposta")); end=local_time(d.get("dataEncerramentoProposta"),True)
    if d.get("situacaoCompraId")!=1: return None,"review","Situação PNCP não divulgada; conferir ato"
    if not start or not end or start>=end: return None,"review","Prazo ausente ou conflitante no PNCP"
    if end<=at: return None,"rejected","Prazo oficial encerrado"
    if start>at: return None,"review","Inscrição futura; aguardar abertura"
    title=" ".join((d.get("objetoCompra") or "").split())
    org=d.get("orgaoEntidade",{}).get("razaoSocial")
    if not title or not org: return None,"review","Objeto ou órgão ausente"
    if re.search(r"natureza exclusivamente prospectiva|procedimento exclusivamente prospectivo|sem obriga[cç][aã]o de contratar",norm(title)):
        return None,"review","Consulta exploratória/preparatória; contratação não confirmada"
    # Do not infer geographic or proponent restrictions from the purchasing unit.
    row=dict(source_key=c["key"],official_url=c["url"],evidence_url=c["evidence_url"],title=f"{org} — {title[:140]} ({d.get('numeroCompra') or d['numeroControlePNCP']})",institution=org,theme=title[:200],interests=interest(title),resource_type="Compras Públicas",summary=title,eligibility=None,opens_at=start.isoformat(),deadline=end.isoformat(),deadline_precision="date" if len(d["dataEncerramentoProposta"])==10 else "timestamp",status="open",verified_at=at.isoformat(),territorial_scope="unknown")
    return row,"open",None
def discover_pncp(src,day, sample=False):
    # Public calls/credenciamento. A bounded publication lookback is not full national coverage.
    partial=False; results={}; errors=[]
    for mode in [12, 13]:
        for page in range(1,2 if sample else 6):
            params=urllib.parse.urlencode(dict(dataInicial=(day-dt.timedelta(days=6)).strftime("%Y%m%d"),dataFinal=day.strftime("%Y%m%d"),codigoModalidadeContratacao=mode,pagina=page,tamanhoPagina=10 if sample else 50))
            try:data=get_json(PNCP+"/contratacoes/publicacao?"+params,["pncp.gov.br"],{"data":[],"totalPaginas":0})
            except Exception as exc:
                errors.append(f"Modalidade {mode}, página {page}: {type(exc).__name__}: {str(exc)[:100]}");break
            rows=data.get("data")
            if not isinstance(rows,list):
                errors.append(f"Modalidade {mode}, página {page}: lista PNCP inválida");break
            for d in rows:
                c=pncp_candidate(d);results[c["url"]]=c
            if page>=int(data.get("totalPaginas",page)): break
        else: partial=True
    if errors and not results:raise RuntimeError("; ".join(errors))
    return list(results.values()),"partial","Janela de publicações de sete dias e modalidades 12/13; não esgota contratos anteriores"+("; paginação limitada" if partial else "")+("; falhas: "+"; ".join(errors) if errors else "")
def discover_transferegov(src,day,sample=False):
    found={}; errors=[]; successful_pages=0; capped=False
    for expiry in ("EXPIRACAO_PROG_MUITO_PROX","EXPIRACAO_PROG_PROX","EXPIRACAO_PROG_DISTANTE"):
        for page in range(1,2 if sample else 6):
            params=urllib.parse.urlencode({"sit_programa":"DISPONIBILIZADO","expiracao_prog_prop_voluntaria":expiry,"pagina":page,"tamanho_da_pagina":10 if sample else 20})
            try:
                data=get_json(src["listing"]+"?"+params,src["hosts"])
                rows=data.get("data")
                if not isinstance(rows,list):raise ValueError("lista TransfereGov inválida")
                successful_pages+=1
            except Exception as exc:
                errors.append(f"{expiry} página {page}: {type(exc).__name__}: {str(exc)[:100]}");break
            for d in rows:
                if d.get("sit_programa")!="DISPONIBILIZADO" or d.get("qualificacao_proposta")!="Proposta Voluntária":continue
                start=local_time(d.get("dt_prog_ini_receb_prop"));end=local_time(d.get("dt_prog_fim_receb_prop"),True)
                if not start or not end or not start<=now()<end:continue
                ident=str(d["id_programa"]);url=src["listing"]+"?id_programa="+encoded(ident)
                c=found.setdefault(url,{"source":"transferegov","institution":d.get("orgao_executor") or d.get("desc_orgao_sup_programa") or "TransfereGov","key":"transferegov-"+ident,"url":url,"title":d.get("nome_programa",""),"theme":d.get("nome_programa",""),"resource_type":d.get("modalidade_programa"),"interests":interest(d.get("nome_programa","")),"kind":"transferegov","hosts":src["hosts"],"evidence":[]})
                c["evidence"].append({"source":url,"data":{k:d.get(k) for k in ("cod_programa","nome_programa","descricao","dt_prog_ini_receb_prop","dt_prog_fim_receb_prop","natureza_juridica_programa","uf_programa","chamamento_projeto","qualificacao_proposta")}})
            if page>=int(data.get("total_pages",page)):break
        else:capped=True
    if not successful_pages:raise RuntimeError("; ".join(errors) or "Nenhuma página TransfereGov consultada")
    return list(found.values()),"partial",f"Consulta em {successful_pages} páginas de proposta voluntária; outros módulos pendentes"+("; paginação limitada" if capped else "")+("; falhas: "+"; ".join(errors) if errors else "")

TRANSFERE_PROGRAM_URL="https://api-publica.transferegov.gestao.gov.br/discricionarias/todos-programas"
def transferegov_detail(c):
    ident=re.fullmatch(r"transferegov-(\d+)",c.get("key",""))
    if not ident or c["url"]!=TRANSFERE_PROGRAM_URL+"?id_programa="+ident[1]:
        raise ValueError("Identidade TransfereGov incompatível")
    rows=[];total=None;pages=None
    for page in range(1,21):
        query=urllib.parse.urlencode({"id_programa":ident[1],"pagina":page,"tamanho_da_pagina":100})
        d=get_json(TRANSFERE_PROGRAM_URL+"?"+query,["api-publica.transferegov.gestao.gov.br"])
        if not isinstance(d.get("data"),list) or "total_pages" not in d or "total_items" not in d:
            raise ValueError("Paginação oficial do programa não confirmada")
        if pages is None:pages=int(d["total_pages"]);total=int(d["total_items"])
        if pages!=int(d["total_pages"]) or total!=int(d["total_items"]):
            raise ValueError("Programa alterado durante a consulta")
        if pages>20:raise ValueError("Programa com paginação extensa; revisar natureza jurídica/UF")
        rows.extend(d["data"])
        if page>=pages:break
    if len(rows)!=total or not rows or any(str(x.get("id_programa"))!=ident[1] for x in rows):
        raise ValueError("Detalhe de programa incompleto ou identidade divergente")
    return rows
def transferegov_extract(c,rows,at):
    fields=("cod_programa","nome_programa","orgao_executor","desc_orgao_sup_programa","sit_programa","qualificacao_proposta","dt_prog_ini_receb_prop","dt_prog_fim_receb_prop","modalidade_programa","descricao","observacao","criterios_de_selecao","chamamento_projeto")
    if not rows:return None,"review","Detalhe oficial vazio"
    d=rows[0]
    if any(str(x.get("id_programa"))!=c["key"].removeprefix("transferegov-") or any(x.get(k)!=d.get(k) for k in fields) for x in rows):
        return None,"review","Linhas do programa apresentam dados divergentes"
    if d.get("sit_programa")!="DISPONIBILIZADO" or d.get("qualificacao_proposta")!="Proposta Voluntária":
        return None,"review","Recebimento de proposta voluntária não confirmado"
    start=local_time(d.get("dt_prog_ini_receb_prop"));end=local_time(d.get("dt_prog_fim_receb_prop"),True)
    if not start or not end or start>=end:return None,"review","Prazo de recebimento não indicado ou conflitante"
    if end<=at:return None,"rejected","Prazo de recebimento de propostas encerrado"
    if start>at:return None,"review","Abertura futura"
    name=d.get("nome_programa");org=d.get("orgao_executor") or d.get("desc_orgao_sup_programa")
    modal={"CONVENIO":"Convênio","TERMO DE FOMENTO":"Termo de Fomento","TERMO DE COLABORACAO":"Termo de Colaboração","CONTRATO DE REPASSE":"Contrato de Repasse","TERMO DE COMPROMISSO":"Termo de Compromisso"}
    resource=modal.get(norm(d.get("modalidade_programa") or "").upper().replace("Ê","E").replace("Ç","C").replace("Ã","A"))
    if not name or not org or not resource or not d.get("descricao"):return None,"review","Objeto, órgão ou modalidade não confirmados"
    public={"administração pública municipal","administração pública estadual ou do distrito federal","administração pública federal","empresa pública/sociedade de economia mista","consórcio público","administração pública estadual"}
    osc={"entidade privada sem fins lucrativos","organização da sociedade civil"}
    pairs={(x.get("uf_programa"),x.get("natureza_juridica_programa")) for x in rows}
    if any(uf not in UFS or not nature or norm(nature) not in public|osc for uf,nature in pairs):
        return None,"review","Natureza jurídica ou UF não mapeada com segurança"
    states=sorted({uf for uf,_ in pairs});natures=sorted({nature for _,nature in pairs})
    # Independent filters cannot represent differing state-by-nature rules.
    # Route such cases to admin rather than widening access accidentally.
    if len(pairs)!=len(states)*len(natures):
        return None,"review","Naturezas jurídicas distintas por UF; elegibilidade exige revisão"
    types=sorted({"public" if norm(n) in public else "osc" for n in natures})
    eligibility="Proposta voluntária. Naturezas jurídicas habilitadas: "+", ".join(natures)+". UFs: "+", ".join(states)+". Consulte os critérios oficiais."
    extras=" ".join(str(d.get(k) or "").strip() for k in ("observacao","criterios_de_selecao")).strip()
    row=dict(source_key=c["key"],official_url="",evidence_url=c["url"],title=name+" – "+str(d.get("cod_programa")),institution=org,theme=name,resource_type=resource,interests=interest(name+" "+d["descricao"]),summary=d["descricao"],eligibility=eligibility,extra_requirements=extras or None,proponent_types=types,eligible_states=states,geography=", ".join(states),territorial_scope="state" if len(states)==1 else "regional",national_scope=False,opens_at=start.isoformat(),deadline=end.isoformat(),deadline_precision="date" if len(d["dt_prog_fim_receb_prop"])==10 else "timestamp",status="open",verified_at=at.isoformat())
    return row,"open",None

def discover_facepe(src,day):
    """One official grouped card per edital; erratas belong to the parent."""
    raw,final,mime=request(src["listing"],hosts=src["hosts"])
    html=raw.decode("utf-8","replace")
    cards=re.split(r'<div\s+class=["\']card-edital-grupo["\']',html,flags=re.I)[1:]
    if not cards: raise ValueError("FACEPE: estrutura de cards não localizada")
    found=[]
    for card in cards:
        title=re.search(r'<h4 class="titulo-pai">(.+?)</h4>',card,re.S)
        primary=re.search(r'<a\s+href="([^"]+)"[^>]*class="btn-download-principal"',card,re.S)
        if not title or not primary: raise ValueError("FACEPE: card sem título/documento")
        label=" ".join(parse_html(title.group(1)).parts).strip()
        ident=re.search(r"(?<!\d)(\d{1,3})/(20\d{2})(?!\d)",label)
        if not ident: raise ValueError("FACEPE: card sem identidade")
        number,year=ident.groups()
        if int(year)<day.year-1: continue
        url=urllib.parse.urljoin(final,primary.group(1))
        if not host_ok(url,src["hosts"]): raise ValueError("FACEPE: PDF fora da origem")
        docs=[]
        for m in re.finditer(r'<a\s+href="([^"]+)"[^>]*class="link-sub"[^>]*>(.*?)</a>',card,re.S):
            u=urllib.parse.urljoin(final,m.group(1))
            desc=" ".join(parse_html(m.group(2)).parts)
            if re.search(r"errata|retifica|prorroga|adendo|suspens|revoga|cancel|cronograma",desc,re.I):
                if not host_ok(u,src["hosts"]): raise ValueError("FACEPE: retificação fora da origem")
                if u!=url and u not in docs: docs.append(u)
        found.append({k:src[k] for k in ("source","institution","hosts")} | {"url":url,"title":label,"kind":"html","key":f"facepe-{int(number)}-{year}","required_documents":docs})
    return found,"partial","Cards oficiais agrupados com retificações; data vigente revalidada em documentos, não apenas cor do card"

def discover_cnpq(src,day):
    final,txt,links=document(src["listing"],src["hosts"])
    if not txt.strip():raise ValueError("CNPq: índice vazio")
    found={}
    for u,label in links:
        p=urllib.parse.urlsplit(u)
        match=re.fullmatch(r"/cnpq/pt-br/chamadas/todas-as-chamadas/chamadas-(20\d{2})/chamada-no-(\d{1,3})-\1/chamada-publica-cnpq-n-\2-\1/?",p.path,re.I)
        if not match or not host_ok(u,src["hosts"]):continue
        year,num=match.groups()
        if not re.search(r"chamada|edital",label,re.I):continue
        u=urllib.parse.urlunsplit((p.scheme,p.netloc,p.path,"",""))
        if u not in found:found[u]={k:src[k] for k in ("source","institution","hosts")} | {"url":u,"title":" ".join(label.split())[:250],"kind":"html","key":f"cnpq-{int(num)}-{year}"}
    if not found:raise ValueError("CNPq: nenhum link canônico encontrado")
    return list(found.values()),"partial","Páginas de chamadas abertas individualizadas; verificação dos PDFs e retificações"

def discover_fapesp(src,day):
    """Read only the official All Open Calls panel, not global navigation."""
    raw,final,mime=request(src["listing"],hosts=src["hosts"])
    html=raw.decode("utf-8","replace")
    begin=re.search(r"Abertas\s*\(Todas\)",html,re.I)
    if not begin:raise ValueError("FAPESP: painel de chamadas abertas não localizado")
    end=re.search(r"Chamadas\s+Próprias",html[begin.end():],re.I)
    if not end:raise ValueError("FAPESP: limite do painel não localizado")
    panel=html[begin.end():begin.end()+end.start()]
    found={}
    for block in re.findall(r"<h3\b[^>]*>(.*?)</h3>",panel,re.S|re.I):
        parsed=parse_html(block)
        for link,label in parsed.links:
            u=urllib.parse.urljoin(final,link.strip())
            parts=urllib.parse.urlsplit(u)
            if parts.scheme=="http" and parts.hostname in ("fapesp.br","www.fapesp.br"):
                u=urllib.parse.urlunsplit(("https",parts.netloc,parts.path,parts.query,""))
            if not host_ok(u,src["hosts"]):continue
            parts=urllib.parse.urlsplit(u)
            ident=re.fullmatch(r"/(?:index\.php/)?(\d+)/?",parts.path)
            if not ident:continue
            n=ident.group(1); canonical="https://fapesp.br/"+n
            title=" ".join(label.split())
            if title:found[canonical]={k:src[k] for k in ("source","institution","hosts")} | {"url":canonical,"title":title,"kind":"html"}
    if not found:raise ValueError("FAPESP: nenhum edital individual encontrado")
    return list(found.values()),"partial","Painel de chamadas abertas; cada prazo e elegibilidade requer validação documental, inclusive chamadas contínuas"

def ministry_links(raw, final, main_only=False):
    html=raw.decode("utf-8","replace")
    if main_only:
        m=re.search(r"<main\b[^>]*>(.*?)</main>",html,re.S|re.I)
        if not m:raise ValueError("Conteúdo principal não localizado")
        html=m.group(1)
    result={}
    for href,label in parse_html(html).links:
        u=urllib.parse.urlsplit(urllib.parse.urljoin(final,href.strip()))
        try: valid=u.hostname=="www.gov.br" and u.scheme in ("http","https") and not u.username and not u.password and u.port is None
        except ValueError:valid=False
        if not valid:continue
        url=urllib.parse.urlunsplit(("https","www.gov.br",u.path.rstrip("/"),"",""))
        title=" ".join(label.split())
        if title:result[url]=title
    return list(result.items())

# Official index locations found in the ministries' own published pages.
MINISTRY_INDEXES={
    "mcom":"/acesso-a-informacao/participacao-social/audiencias-publicas/editais-de-chamamento-publico",
    "mpa":"/acesso-a-informacao/editais-de",
    "fazenda":"/acesso-a-informacao/participacao-social/editais-de-chamamento-publico",
    "transportes":"/acesso-a-informacao/editais-de-chamamento-publico",
    "turismo":"/acesso-a-informacao/participacao-social/chamadas-publicas-e-selecoes",
}
def discover_ministries(src,day):
    """Discover official ministry directories and their main-content calls (bounded)."""
    raw,final,_=request(src["listing"],hosts=src["hosts"],retries=2)
    roots={u:l for u,l in ministry_links(raw,final) if re.fullmatch(r"https://www\.gov\.br/[a-z0-9-]+/pt-br",u) and norm(l).startswith("ministério")}
    if not roots:raise ValueError("Diretório ministerial sem órgãos")
    def scan(pair):
        root,name=pair
        candidates={};visited=[];errors=[]
        def read(url,main=False):
            raw,final,_=request(url,hosts=src["hosts"],retries=1,limit=4_000_000)
            if not (final.rstrip("/") == root or final.startswith(root+"/")):raise ValueError("Redirecionado para outro órgão")
            return ministry_links(raw,final,main)
        def eligible(url,label):
            if not url.startswith(root+"/"):return False
            path=norm(urllib.parse.urlsplit(url).path)
            if re.search(r"perguntas-frequentes|/noticias/|/servidores/|/licitacoes-e-contratos(?:-[0-9]+)?/|encerrad|anos-anteriores|resultado|homologa|anexo|retifica|errata|revoga|suspens|inexigibilidade|prestacao-de-contas|concurso-publico|/@@",path):return False
            if re.search(r"resultado|homologa|retifica|errata|revoga|suspens|encerrad|anos anteriores|anexo",norm(label)):return False
            years=[int(y) for y in re.findall(r"(?<!\d)(20\d{2})(?!\d)",path)]
            if years and max(years)<day.year-1:return False
            return True
        def listing(url,label):
            slug=url.rsplit("/",1)[-1]
            return bool(re.search(r"^(?:\d+(?:-\d+)*-)?(?:editais(?:-de-selecao|-de-chamamento-publico|-e-chamamentos-publicos|-chamamentos-publicos|-abertos|-em-selecao|-\d{4})?|chamamentos-publicos|selecoes-e-chamadas-publicas|inscricoes-abertas|(?:20\d{2}))$",slug,re.I) or norm(label) in ("editais","editais abertos","editais de chamamento público","chamamentos públicos","editais e comunicados","editais memp","editais de chamamento","editais e chamamentos públicos"))
        try:
            available={u:l for u,l in read(root) if eligible(u,l) and listing(u,l)}
        except Exception as exc:
            available={};errors.append("Página principal: "+str(exc)[:100])
        slug=urllib.parse.urlsplit(root).path.split("/")[1]
        if slug in MINISTRY_INDEXES:available[root+MINISTRY_INDEXES[slug]]="Índice oficial de chamamentos"
        # Prefer open calls and current year directories; never treat menus as calls.
        rank=lambda p:(0 if re.search(r"abert|"+str(day.year),p[0]) else 1,len(p[0]),p[0])
        indexes=sorted(available.items(),key=rank)[:3]
        if not indexes:return name,[],[],errors+["Índice de chamadas não localizado na página principal"]
        if len(available)>len(indexes):errors.append(f"{len(available)-len(indexes)} índices adicionais não consultados")
        seen=set()
        for depth in (0,1):
            sub=[]
            for url,label in indexes:
                if url in seen:continue
                seen.add(url)
                try: links=read(url,True);visited.append(url)
                except Exception as exc:errors.append(url.rsplit("/",1)[-1]+": "+str(exc)[:100]);continue
                for u,l in links:
                    if u==url or not eligible(u,l):continue
                    if listing(u,l):
                        if depth==0 and u.startswith(url+"/") and u not in seen:sub.append((u,l))
                        continue
                    # Direct individual pages only. Standalone PDFs and status/archives need distinct adapters.
                    if not u.startswith(url+"/") or re.search(r"\.(?:pdf|zip|docx?|xlsx?|odt|rar)(?:/|$)",u,re.I) or not re.search(r"edital|chamad[ao]|chamamento|seleção|credenciamento",norm(l)):continue
                    if not re.search(r"edital|chamad[ao]|chamamento|selecao|credenciamento",u.rsplit("/",1)[-1],re.I):continue
                    candidates[u]={"source":src["source"],"institution":name,"hosts":src["hosts"],"url":u,"title":l[:250],"kind":"html"}
            indexes=sorted(dict(sub).items(),key=rank)[:2]
        return name,list(candidates.values()),visited,errors
    with ThreadPoolExecutor(max_workers=8) as pool:out=list(pool.map(scan,roots.items()))
    found={c["url"]:c for _,rows,_,_ in out for c in rows}
    report=[{"name":name,"indexes":idx,"candidates":len(rows),"limitations":errors} for name,rows,idx,errors in out]
    print(json.dumps({"ministry_coverage":report},ensure_ascii=False),flush=True)
    contacted=sum(bool(idx) for _,_,idx,_ in out)
    if not contacted:raise RuntimeError("Nenhum índice ministerial acessível")
    why=f"{len(roots)} órgãos oficiais; índices consultados em {contacted}; {len(found)} links individuais, demais fontes/arquivos/paginação ainda parciais"
    ordered=sorted(found.values(),key=lambda c:(0 if "inscricoes-abertas" in c["url"] else 1,0 if str(day.year) in c["url"] else 1, c["url"]))
    return ordered,"partial",why

def dou_edition(src,date,section):
    """Read the public journal's own JSON payload, never execute page scripts."""
    stamp=date.strftime("%d-%m-%Y")
    url=src["listing"]+"?"+urllib.parse.urlencode({"data":stamp,"secao":section})
    # A valid HTML response can be a shell with no journal payload. Retry the
    # same public edition using the alternate, locally verified query order.
    pattern=rb'<script\b(?=[^>]*\bid=[\"\']params[\"\'])(?=[^>]*\btype=[\"\']application/json[\"\'])[^>]*>(.*?)</script>'
    raw,final,_=request(url,hosts=src["hosts"],limit=12_000_000,retries=1)
    m=re.search(pattern,raw,re.S|re.I)
    if not m:
        url=src["listing"]+"?"+urllib.parse.urlencode({"secao":section,"data":stamp})
        raw,final,_=request(url,hosts=src["hosts"],limit=12_000_000,retries=1)
        m=re.search(pattern,raw,re.S|re.I)
    if not m:raise ValueError("DOU: payload oficial indisponível nas duas consultas")
    data=json.loads(m.group(1))
    if data.get("dateUrl")!=stamp or not isinstance(data.get("jsonArray"),list):raise ValueError("DOU: data/lista divergente")
    expected=["DO3"] if section=="do3" else ["DO3E","DO3_EXTRA_A","DO3_EXTRA_B","DO3_EXTRA_C","DO3_EXTRA_D"]
    if not data.get("section") or not set(data["section"].split(",")).issubset(expected):raise ValueError("DOU: seção divergente")
    found={}
    for r in data["jsonArray"]:
        if r.get("pubDate")!=date.strftime("%d/%m/%Y") or r.get("pubName") not in expected:continue
        title=" ".join(str(r.get("title") or "").split())
        t=norm(title)
        slug=str(r.get("urlTitle") or "")
        body=norm(str(r.get("content") or ""))
        org=str(r.get("hierarchyStr") or "").strip()
        if not title or not org or not re.fullmatch(r"[a-z0-9%._/-]+-\d+",slug,re.I) or ".." in slug or "//" in slug:continue
        if re.search(r"resultado|homologa|adjudica|extrato de (?:contrato|termo)|concurso público|edital de notificação|leilão|dispensa|inexigibilidade|pregão",t):continue
        if not re.search(r"chamad[ao] p[uú]blic[ao]|chamamento p[uú]blico|credenciamento|edital de (?:fomento|sele[çc][ãa]o|apoio)",t) and not (t.startswith("edital") and re.search(r"fomento|inovação|subvenção|bolsas? de pesquisa|chamada pública|chamamento público|seleção de propostas",body)):continue
        link="https://www.in.gov.br/web/dou/-/"+slug
        publication={"source":url,"date":r["pubDate"],"section":r["pubName"],"edition":r.get("editionNumber"),"page":r.get("numberPage"),"title":title}
        # Notices often omit the full rules; a DOU publication is not automatically an edital.
        notice=not t.startswith("edital") or bool(re.search(r"retifica|errata|prorroga|suspens|revoga|cancel",t))
        found[link]={"source":"dou","institution":org.split("/")[-1],"hosts":src["hosts"],"url":link,"title":title,"kind":"html","dou_notice_only":notice,"dou_publication":publication}
    return list(found.values()),len(data["jsonArray"]),url

def discover_dou(src,day,sample=False):
    days=1 if sample else 7
    pairs=[(day-dt.timedelta(days=i),section) for i in range(days) for section in ("do3","do3e")]
    def get(pair):
        date,section=pair
        try:
            found,count,url=dou_edition(src,date,section)
            return found,{"date":str(date),"section":section,"articles":count,"url":url}
        except Exception as exc:return [],{"date":str(date),"section":section,"error":str(exc)[:150]}
    with ThreadPoolExecutor(max_workers=4) as pool:results=list(pool.map(get,pairs))
    found={c["url"]:c for rows,_ in results for c in rows}
    report=[r for _,r in results];ok=sum("articles" in r for r in report)
    print(json.dumps({"dou_coverage":report},ensure_ascii=False),flush=True)
    if not ok:raise RuntimeError("DOU: nenhuma edição consultada")
    return sorted(found.values(),key=lambda c:c["dou_notice_only"]),"partial",f"DOU Seção 3 regular/extra: {ok}/{len(pairs)} consultas, {sum(r.get('articles',0) for r in report)} registros lidos; janela {days} dias e editais anteriores não exauridos"
def sebrae_public_page(url, mode):
    """Render only an official public catalog/detail, without login or private APIs."""
    from playwright.sync_api import sync_playwright
    allowed=["programas.sebraestartups.com.br"]
    if not host_ok(url,allowed):raise ValueError("Sebrae: origem inválida")
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        try:
            page=browser.new_page()
            page.goto(url,wait_until="domcontentloaded",timeout=45_000)
            if mode=="index":
                page.get_by_text(re.compile(r"\d+\s+programas encontrados")).first.wait_for(timeout=45_000)
                body=page.locator("body").inner_text(timeout=10_000)
                count=int(re.search(r"(\d+)\s+programas encontrados",body).group(1))
                if count:
                    page.locator('a[href*="/in/"]').first.wait_for(timeout=30_000)
                    # A virtual list may show fewer cards: keep observed rows, report partial.
                    try:page.wait_for_function("(n)=>document.querySelectorAll('a[href*=\"/in/\"]').length >= n",arg=count,timeout=15_000)
                    except Exception:pass
                items=page.locator('a[href*="/in/"]').evaluate_all("(els)=>els.map(a=>({url:a.href,text:a.innerText,card:a.parentElement.innerText}))")
                if not host_ok(page.url,allowed):raise ValueError("Sebrae: redirecionamento externo")
                return count,items
            page.get_by_text("Sobre o programa",exact=True).first.wait_for(timeout=45_000)
            page.get_by_text("Período de inscrição",exact=True).first.wait_for(timeout=30_000)
            if not host_ok(page.url,allowed):raise ValueError("Sebrae: redirecionamento externo")
            return page.url,page.locator("body").inner_text(timeout=10_000)
        finally:browser.close()
def sebrae_candidates(src,items):
    found={}
    for r in items:
        u=str(r.get("url") or "")
        match=re.fullmatch(r"https://programas\.sebraestartups\.com\.br/in/(\d{10,17}x\d{10,25})/?",u)
        if not match or norm(r.get("text") or "")!="acessar programa":continue
        lines=[x.strip() for x in str(r.get("card") or "").splitlines() if x.strip()]
        if len(lines)<4 or not lines[0].upper().startswith("SEBRAE"):continue
        title=lines[1];id=match.group(1);deadline=next((x for x in lines if re.fullmatch(r"\d{2}/\d{2}/20\d{2}",x)),None)
        if not deadline:continue
        non_call=bool(re.search(r"cadastro de .*interessad|lista de interesse|mapeamento|consulta pública|empresas aprovadas|catálogo de negócios",norm(" ".join(lines))))
        canonical="https://programas.sebraestartups.com.br/in/"+id
        found[canonical]={"source":src["source"],"institution":lines[0],"hosts":src["hosts"],"url":canonical,"title":title[:250],"kind":"html","sebrae_card_deadline":deadline,"sebrae_non_call":non_call}
    return list(found.values())
def discover_sebrae(src,day):
    count,items=sebrae_public_page(src["listing"],"index")
    rows=sebrae_candidates(src,items)
    if count and not rows:raise ValueError("Sebrae: catálogo renderizado sem links válidos")
    return sorted(rows,key=lambda c:c["sebrae_non_call"]),"partial",f"Catálogo público renderizado: {len(rows)}/{count} fichas; regras e datas individuais obrigatórias"
def discover_fapdf(src,day):
    raw,final,_=request(src["listing"],hosts=src["hosts"])
    main=re.search(r"<main\b[^>]*>(.*?)</main>",raw.decode("utf-8","replace"),re.S|re.I)
    if not main:raise ValueError("FAPDF: conteúdo principal ausente")
    found={}; revisions={}
    for href,label in parse_html(main.group(1)).links:
        title=" ".join(label.split()); url=urllib.parse.urljoin(final,href)
        if not host_ok(url,src["hosts"]) or not urllib.parse.urlsplit(url).path.startswith("/documents/d/fap/"):continue
        ident=re.search(r"(?<!\d)(\d{1,3})\s*[/\-]\s*(20\d{2})(?!\d)",title)
        if not ident or int(ident.group(2))<day.year-1:continue
        key=f"fapdf-{int(ident.group(1))}-{ident.group(2)}"
        if re.search(r"resultado|homologa|outorga|declaração|suplente|formulário|anexo|acordo|habilita|convocação",title,re.I):continue
        if re.search(r"retifica|errata|prorroga|suspens|revoga|cancel",title,re.I):
            revisions.setdefault(key,[]).append(url)
        if not re.match(r"^(edital|chamada)\b",title,re.I):continue
        if key not in found:found[key]={k:src[k] for k in ("source","institution","hosts")} | {"url":url,"title":title[:250],"kind":"html","key":key,"required_documents":[]}
        elif url!=found[key]["url"]:revisions.setdefault(key,[]).append(url)
    for key,c in found.items():c["required_documents"]=list(dict.fromkeys(u for u in revisions.get(key,[]) if u!=c["url"]))
    if not found:raise ValueError("FAPDF: nenhum edital individual localizado")
    return list(found.values()),"partial","Índice de editais FAPDF 2026, documentos agrupados por número e ano; demais categorias não exaustivas"

def discover_html(src,day):
    if src["source"]=="sebrae-startups":return discover_sebrae(src,day)
    if src["source"]=="facepe":return discover_facepe(src,day)
    if src["source"]=="cnpq":return discover_cnpq(src,day)
    if src["source"]=="fapesp":return discover_fapesp(src,day)
    if src["source"]=="fapdf":return discover_fapdf(src,day)
    fallback=False
    try:final,txt,links=document(src["listing"],src["hosts"])
    except Exception:
        if src["source"]!="fapesq":raise
        final,txt,links=document("https://fapesq.rpp.br/editais/2026/editais-2026",src["hosts"]);fallback=True
    if not txt.strip(): raise ValueError("índice vazio")
    found={}
    for u,label in links:
        u=u.split("#")[0]
        if u==final or not host_ok(u,src["hosts"]): continue
        if not re.search(src["pattern"],u,re.I) and not (src["source"]=="fapesq" and fallback and re.search(r"/editais/2026/(?:edital-no-|(?:\d+a-)?chamada-transnacional-)[^/?#]+$",u,re.I)): continue
        if norm(label) in {"editais","chamadas","chamadas abertas","programas","programas de apoio","fomento","seleções","chamamentos públicos","ver todos","acesse aqui","saiba mais"} and not re.search(r"\.pdf(?:/view)?$",u,re.I):continue
        if re.search(r"resultado|homologa|prestacao.de.contas|noticia|faq|manual",u,re.I): continue
        if src["source"]=="fapesq" and re.search(r"resultado|homologa|recurso|classifica|habilita|contrata|anexo",label,re.I):continue
        found[u]={k:src[k] for k in ("source","institution","hosts")} | {"url":u,"title":label[:250],"kind":"html"}
    # Generic link crawler is discovery, never proof that the source was exhausted.
    return list(found.values()),"partial","Índice consultado; seleção heurística, documentos e paginação não exaustivos"+("; índice alternativo oficial FAPESQ" if fallback else "")
PAP_FEED="https://pap.mcti.gov.br/api/editais.rss"
def discover_pap(config):
    """Supplemental official MCTI index; never publish based on RSS metadata."""
    raw,_,_=request(PAP_FEED,hosts=["pap.mcti.gov.br"],limit=2_000_000,retries=2)
    if re.search(br"<!DOCTYPE|<!ENTITY",raw,re.I):raise ValueError("RSS com declaração externa")
    root=ET.fromstring(raw)
    if root.tag!="rss" or root.find("channel") is None:raise ValueError("RSS MCTI inválido")
    official={norm(src["institution"]):src for batch in config.values() for src in batch if src["kind"]=="html" and src["source"] not in ("facepe","cnpq","fapesp")}
    found={}
    for item in root.findall("./channel/item"):
        src=official.get(norm(item.findtext("category") or ""))
        if not src:continue
        url=(item.findtext("link") or "").strip()
        if not host_ok(url,src["hosts"]):continue
        path=urllib.parse.urlsplit(url).path
        if src["source"]=="capes" and not path.startswith("/capes/"):continue
        if src["source"]=="fapesb" and urllib.parse.urlsplit(url).hostname=="www.ba.gov.br" and not path.startswith("/fapesb/"):continue
        title=" ".join((item.findtext("title") or "").split())
        if not title:continue
        found.setdefault(src["source"],{})[url]={k:src[k] for k in ("source","institution","hosts")} | {"url":url,"title":title,"kind":"html"}
    return {k:list(v.values()) for k,v in found.items()}
def personnel_only(title):
    # Never filter research fellowships, startup teams, or broad calls on generic
    # words like "seleção". Only explicit ordinary staffing in the official title.
    t=norm(title or "")
    if re.search(r"bolsa|bolsista|pesquisa|projeto|startup|inovação|empreendedor",t):
        return False
    return bool(re.search(r"(?:contratação|contratacao|admissão|admissao|recrutamento)\s+(?:temporári[ao]s?\s+)?(?:de\s+)?(?:professor(?:es)?|docentes?|servidores?|funcionários?|empregados?|pessoal)\b|concurso\s+público\s+(?:para|de)\s+(?:provimento|cargo)",t))

def catalog_matches(c,catalog):
    key=c.get("key")
    # Explicit aliases used previously for the SAME CNPq call number and year.
    alias=re.fullmatch(r"cnpq-(\d+)-(20\d{2})",key or "")
    keys={key} if key else set()
    if alias:
        num,year=alias.groups()
        keys.add(f"cnpq-embrapii-{num}-{year}")
    return [r for r in catalog if (r.get("source_key") in keys or r.get("official_url")==c["url"] or (c.get("source")=="transferegov" and r.get("evidence_url")==c["url"]))]

DEFERRED_REASON="Validação pendente; limite operacional da fonte ou da janela diária"

def prioritize_candidates(fresh,pending,catalog):
    # First process unknown candidates from the durable queue that have not had
    # a real validation attempt. Discovery/deferral is not a validation attempt.
    # Then fresh unknowns, then previously attempted unknowns (oldest attempt
    # first), and finally catalog identities. Preserve fresh official metadata.
    pending_by_url={c["url"]:c for c in pending}
    combined=dict(pending_by_url)
    for c in fresh:
        combined[c["url"]]=pending_by_url.get(c["url"],{})|c
    def rank(c):
        known=bool(catalog_matches(c,catalog))
        queued=c["url"] in pending_by_url
        attempted=c.get("validation_attempt_at")
        tier=0 if queued and not attempted else 1 if not queued else 2
        identity=re.search(r"-(\d+)-(20\d{2})$",c.get("key") or "")
        year,num=(int(identity[2]),int(identity[1])) if identity else (0,0)
        return (known,tier,attempted or c.get("queue_first_seen_at") or "",-year,-num,c["url"])
    return sorted(combined.values(),key=rank)

def expected(row): return {k:row.get(k) for k in FIELDS}
class Runner:
    def __init__(self,db=None):
        self.db=db; self.groq=None; self.items={};self.coverage={};self.run_id=None;self.sample=False;self.pilot=False;self.trial=False;self.pap={};self.pap_error=None;self.semantic_until=None;self.catalog_cache=None
    def rpc(self,name,args):return self.db.call("rpc/"+name,"POST",args)
    def run_kind(self):return "trial" if self.trial else "pilot" if self.pilot else "daily"
    def receipt_mode(self):return "daily" if self.run_kind()=="daily" else "recovery"
    def begin(self,day):
        # Recover only a running Actions-owned receipt; never adopt the legacy run.
        rows=self.db.call("ingestion_runs?select=id,source_report,status&status=eq.running&source_report->>runner=eq.github-actions-v1&order=started_at.desc&limit=5")
        for r in rows:
            p=r["source_report"]["persistence_v2"]
            if p["delivery_day"]==str(day) and p["mode"]==self.receipt_mode() and r["source_report"].get("run_kind","daily")==self.run_kind():
                self.run_id=r["id"];self.coverage=p.get("coverage",{})
                self.items={x["identity"]:{"url":x.get("url"),"source_key":x.get("source_key"),"outcome":x["outcome"],"expected":x.get("declared_expected")} for x in p.get("items",[])}
                self.items.update(r["source_report"].get("actions_items",{}))
                return
        self.run_id=self.rpc("radar_start_ingestion_v2",{"p_mode":self.receipt_mode(),"p_delivery_day":str(day)})
        r=self.db.call("ingestion_runs?select=source_report&id=eq."+self.run_id)[0]
        self.db.call("ingestion_runs?id=eq."+self.run_id,"PATCH",{"source_report":r["source_report"]|{"runner":"github-actions-v1","run_kind":self.run_kind()}})
    def checkpoint(self,finish=False):
        if not self.db:return None
        result=self.rpc("radar_verify_ingestion_v2",{"p_run_id":self.run_id,"p_items":list(self.items.values()),"p_coverage":self.coverage,"p_finish":finish})
        print(json.dumps({"receipt":result},ensure_ascii=False),flush=True)
        if finish:
            audit=self.db.call("ingestion_runs?select=id,status,completed_at,inserted_count,updated_count&id=eq."+self.run_id)[0]
            if not audit["completed_at"] or audit["status"]!=result["status"] or audit["inserted_count"]!=result["counts"]["inserted"] or audit["updated_count"]!=result["counts"]["updated"]:raise RuntimeError("Read-back final divergente")
        return result
    def submit(self,c,row,decision,reason,evidence):
        if self.db:
            # Atomic DB function also persists candidate outcome in the run receipt.
            item=self.rpc("radar_actions_commit_v1",{"p_run":self.run_id,"p_candidate":c,"p_row":row,"p_decision":decision,"p_reason":reason,"p_evidence":evidence})
        else:
            item={"url":c["url"],"source_key":row.get("source_key") if row else c.get("key"),"outcome":decision,"expected":expected(row) if row else None,"title":row.get("title") if row else c.get("title"),"reason":reason}
        self.items[c["url"]]=item
        if self.db and len(self.items)%10==0:self.checkpoint()
    def process(self,c):
        if c["url"] in self.items:return
        if personnel_only(c.get("title")) and c["kind"]=="html":
            self.submit(c,None,"rejected","Título oficial identifica seleção de pessoal, fora do escopo de fomento",[]);return
        if c["kind"]=="transferegov":
            rows=transferegov_detail(c)
            row,decision,reason=transferegov_extract(c,rows,now())
            self.submit(c,row,decision,reason,[{"source":c["url"],"data":{k:v for k,v in d.items() if k!="programas_propostas"}} for d in rows]);return
        if c["kind"]=="pncp":
            d=get_json(c["evidence_url"],["pncp.gov.br"])
            row,decision,reason=pncp_extract(c,d,now())
            self.submit(c,row,decision,reason,[{"source":c["evidence_url"],"data":d}]);return
        if c.get("sebrae_non_call"):
            self.submit(c,None,"review","Sebrae: possível mapeamento, catálogo ou consulta, não seleção confirmada",[]);return
        if c.get("dou_notice_only"):
            self.submit(c,None,"review","Aviso/retificação DOU: consultar edital completo e conciliar eventual registro existente",[c["dou_publication"]]);return
        try:
            if c["source"]=="sebrae-startups":
                u,txt=sebrae_public_page(c["url"],"detail")
                if "inscrições abertas" not in norm(txt):raise ValueError("Sebrae: inscrição aberta não confirmada")
                final=c|{"url":u};used=[u]
            else:final,txt,used=collect(c)
            if self.groq is None:self.groq=Groq()
            self.groq.stop_at=self.semantic_until
            x=self.groq.extract(final,txt)
            x["application_url"]=None
            row=validate(x,final,txt,now())
            if c["source"] in ("bid","bid-lab","pnud","anthropic","bfa"):
                raise ValueError("Elegibilidade brasileira requer verificação específica")
            if c["source"] in ("facepe","cnpq","fapdf"):
                ident=str(x.get("identity",""))
                match=re.search(r"(?<!\d)(\d{1,3})\s*[/\-]\s*(20\d{2})(?!\d)",ident)
                if not match:raise ValueError("Identidade número/ano não confirmada")
                row["source_key"]=f"{c['source']}-{int(match.group(1))}-{match.group(2)}"
                if c.get("key") and row["source_key"]!=c["key"]:raise ValueError("Identidade divergente do edital oficial")
            if c["source"]=="sebrae-startups":
                card=c.get("sebrae_card_deadline")
                if card and dt.date.fromisoformat(row["deadline"][:10])!=dt.datetime.strptime(card,"%d/%m/%Y").date():
                    raise ValueError("Sebrae: ficha e índice com prazos divergentes")
            matches=catalog_matches(c,self.catalog_cache or [])
            if len(matches)>1:
                raise ValueError("Mais de uma identidade existente para o edital; conciliação administrativa necessária")
            if len(matches)==1 and c.get("key") and matches[0]["source_key"]!=row["source_key"]:
                row["source_key"]=matches[0]["source_key"]
            row["official_url"]=c["url"]
            row["evidence_url"]=final["url"]
            row["deadline_precision"]="timestamp" if row["deadline_precision"]=="datetime" else row["deadline_precision"]
            self.submit(c,row,"open",None,x["evidence"])
        except Exception as exc:
            self.submit(c,None,"review","Validação documental pendente: "+str(exc)[:250],[])
    def discover_source(self,src,day):
        if src["kind"]=="pncp":
            candidates,coverage,why=discover_pncp(src,day,self.sample)
        elif src["kind"]=="transferegov":
            candidates,coverage,why=discover_transferegov(src,day,self.sample)
        elif src["source"]=="dou":
            candidates,coverage,why=discover_dou(src,day,self.sample)
        elif src["source"]=="ministerios":
            candidates,coverage,why=discover_ministries(src,day)
        elif src["kind"] in ("directory","discovery_only"):
            final,txt,links=document(src["listing"],src["hosts"])
            if not txt.strip():raise ValueError("índice vazio")
            return [],"partial",f"Diretório consultado, {len(links)} links; chamadas individuais ainda requerem adaptador dedicado"
        else:
            supplemental=self.pap.get(src["source"],[])
            try:candidates,coverage,why=discover_html(src,day)
            except Exception as exc:
                if not supplemental:raise
                candidates=[];coverage="partial";why="Índice direto indisponível: "+str(exc)[:100]
            if supplemental:
                candidates=list({c["url"]:c for c in supplemental+candidates}.values())
                why+=f"; MCTI RSS: {len(supplemental)} links oficiais complementares, não exaustivos"
            if self.pap_error:why+="; RSS complementar indisponível"
        return candidates,coverage,why
    def run_source(self,src,day,discovery=None):
        if isinstance(discovery,Exception):
            # The source remains failed. Independently revalidate durable candidates.
            candidates,coverage,why=[],"failed",type(discovery).__name__+": "+str(discovery)[:200]
        else:
            candidates,coverage,why=discovery if discovery is not None else self.discover_source(src,day)
        start=time.monotonic()
        pending_meta={}
        if self.db:
            if self.catalog_cache is None:self.catalog_cache=self.db.catalog()
            rows=self.db.call("radar_ingestion_queue?select=candidate,reason,first_seen_at,last_seen_at&status=in.(review,pending,validated)&excluded_at=is.null&candidate->>source=eq."+encoded(src["source"])+"&order=candidate->>validation_attempt_at.asc.nullsfirst,first_seen_at.asc,url.asc&limit=1000")
            pending=[]
            for i in rows:
                c=dict(i["candidate"])
                if c.get("source")!=src["source"] or c.get("kind") not in ("pncp","html","transferegov") or not host_ok(c.get("url",""),src["hosts"]):continue
                # Migrate attempted legacy items in memory; preserve their
                # last genuine outcome when deferred again. A legacy limit
                # marker indicates unattempted unless a timestamp is present.
                if i.get("first_seen_at"):c["queue_first_seen_at"]=i["first_seen_at"]
                reason=i.get("reason")
                if not c.get("validation_attempt_at") and reason and reason!=DEFERRED_REASON and "Janela diária de validação semântica encerrada" not in reason:
                    c["validation_attempt_at"]=i.get("last_seen_at")
                pending_meta[c["url"]]=i
                pending.append(c)
            candidates=prioritize_candidates(candidates,pending,self.catalog_cache)
        if src["source"]=="dou":candidates.sort(key=lambda c:bool(c.get("dou_notice_only")))
        if src["source"]=="sebrae-startups":candidates.sort(key=lambda c:bool(c.get("sebrae_non_call")))
        if self.sample:candidates=candidates[:2]
        processed=0;deferred=0;queue_processed=0
        # Persist every discovered URL; expensive validation is bounded, remaining candidates are durable review.
        for c in candidates:
            if c["url"] in self.items:continue
            if c.get("dou_notice_only") or c.get("sebrae_non_call") or (c["kind"]=="html" and personnel_only(c.get("title"))):
                self.process(c);continue
            semantic=c["kind"]=="html"
            limit=(max(4,MAX_SEMANTIC_PER_SOURCE) if src["source"] in ("facepe","cnpq","fapesp","finep","sebrae-startups") else MAX_SEMANTIC_PER_SOURCE) if semantic and self.db else MAX_CANDIDATES
            if self.db and pending_meta:
                # Bounded extra capacity for the backlog; semantic clock,
                # token budget and atomic daily publication cap still apply.
                limit=max(limit,6 if src["source"] in ("facepe","cnpq","fapesp","finep","sebrae-startups") else 4) if semantic else max(limit,20)
            if processed>=limit or time.monotonic()-start>450 or (semantic and self.semantic_until is not None and time.monotonic()>=self.semantic_until):
                prior=pending_meta.get(c["url"],{})
                reason=prior.get("reason") if c.get("validation_attempt_at") else None
                self.submit(c,None,"review",reason or DEFERRED_REASON,c.get("evidence",[]));deferred+=1
                continue
            if self.db and c["url"] in pending_meta:queue_processed+=1
            if self.db:c=c|{"validation_attempt_at":now().isoformat()}
            try:self.process(c)
            except Exception as err:self.submit(c,None,"review","Falha de consulta: "+str(err)[:220],[])
            processed+=1
        return {"name":src["institution"],"status":coverage,"evidence":src["listing"],"candidates":len(candidates),"processed":processed,"queue_processed":queue_processed,"deferred":deferred,"limitations":why+(f"; {deferred} candidatos aguardam validação" if deferred else "")}
    def run(self,config,day):
        if self.db:
            self.begin(day)
        if not self.sample:
            try:
                self.pap=discover_pap(config)
                print(json.dumps({"pap_supplemental":{k:len(v) for k,v in self.pap.items()}},ensure_ascii=False),flush=True)
            except Exception as exc:
                self.pap_error=str(exc)[:100]
                print(json.dumps({"pap_supplemental_error":self.pap_error},ensure_ascii=False),flush=True)
        discoveries={}
        if self.db:
            # Read every source first, independently of the Groq throttle and before staging.
            targets=[src for lot,rows in config.items() for src in rows if src["institution"] not in {r["name"] for r in self.coverage.get(lot,{}).get("sources",[]) if r.get("status")=="complete"}]
            def read(src):
                print(json.dumps({"discovery_start":src["institution"]},ensure_ascii=False),flush=True)
                try:
                    result=self.discover_source(src,day)
                    print(json.dumps({"discovery_result":src["institution"],"candidates":len(result[0]),"status":result[1]},ensure_ascii=False),flush=True)
                    return src["source"],result
                except Exception as exc:return src["source"],exc
            with ThreadPoolExecutor(max_workers=5) as pool:
                discoveries=dict(pool.map(read,targets))
        # Start the validation clock after all discovery attempts. Reserve capacity
        # for later source groups; unused prior capacity rolls forward.
        validation_start=time.monotonic()
        lot_budgets=(.20,.45,.60,.80,.90,1.)
        for lot in range(1,7):
            if self.db:self.semantic_until=validation_start+VALIDATION_SECONDS*lot_budgets[lot-1]
            sources=self.coverage.get(str(lot),{}).get("sources",[])
            tried={i["name"] for i in sources if i.get("status")=="complete"}
            group=list(config[str(lot)])
            # Rotate state foundations and other broad discovery groups to avoid
            # permanent starvation under the free semantic-validation quota.
            if self.db and lot>=4 and group:
                offset=day.toordinal()%len(group)
                group=group[offset:]+group[:offset]
            for src in group:
                if src["institution"] in tried:continue
                print(json.dumps({"source_start":src["institution"],"lot":lot},ensure_ascii=False),flush=True)
                try:r=self.run_source(src,day,discoveries.get(src["source"]))
                except Exception as exc:r={"name":src["institution"],"status":"failed","evidence":src["listing"],"limitations":type(exc).__name__+": "+str(exc)[:200]}
                print(json.dumps({"source_result":r},ensure_ascii=False),flush=True)
                sources=[i for i in sources if i["name"]!=r["name"]]+[r]
                self.coverage[str(lot)]={"status":"complete" if len(sources)==len(config[str(lot)]) and all(x["status"]=="complete" for x in sources) else "partial","sources":sources}
                self.checkpoint()
        receipt=self.checkpoint(True)
        return receipt
def run_coverage(config,day):
    """Full configured-source discovery, no credentials/DB writes or Groq validation."""
    runner=Runner()
    try:runner.pap=discover_pap(config)
    except Exception as exc:runner.pap_error=str(exc)[:100]
    tasks=[(lot,src) for lot,rows in config.items() for src in rows]
    def inspect(task):
        lot,src=task
        print(json.dumps({"coverage_start":src["institution"],"lot":lot},ensure_ascii=False),flush=True)
        try:
            rows,status,why=runner.discover_source(src,day)
            return lot,{"name":src["institution"],"source":src["source"],"status":status,"candidates":len(rows),"evidence":src["listing"],"limitations":why},[{k:c.get(k) for k in ("source","institution","url","title","key","kind")} for c in rows]
        except Exception as exc:return lot,{"name":src["institution"],"source":src["source"],"status":"failed","evidence":src["listing"],"limitations":type(exc).__name__+": "+str(exc)[:200]},[]
    result={str(i):{"status":"partial","sources":[]} for i in range(1,7)};manifest={}
    with ThreadPoolExecutor(max_workers=5) as pool:
        for lot,report,rows in pool.map(inspect,tasks):
            result[lot]["sources"].append(report)
            for c in rows:manifest[c["url"]]=c
            print(json.dumps({"coverage_result":report},ensure_ascii=False),flush=True)
    checked=sum(len(lot["sources"]) for lot in result.values())
    failed=sum(r["status"]=="failed" for lot in result.values() for r in lot["sources"])
    report={"mode":"coverage-only","day":str(day),"checked":checked,"failed":failed,"candidate_count":len(manifest),"coverage":result,"manifest":list(manifest.values()),"no_writes":True}
    Path("radar-actions-report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps({k:v for k,v in report.items() if k not in ("coverage","manifest")},ensure_ascii=False),flush=True)
    return 1 if checked!=len(tasks) or failed else 0

def run_persistence_pilot(db,day):
    """Manual test: revalidate exactly two known existing PNCP records, no new inserts."""
    expected_keys={"pncp-13676788000100-1-000133-2026","pncp-13701966000106-1-000191-2026"}
    urls=[PNCP+"/orgaos/13676788000100/compras/2026/133",PNCP+"/orgaos/13701966000106/compras/2026/191"]
    catalog={r["source_key"]:r for r in db.catalog() if r["source_key"] in expected_keys}
    if set(catalog)!=expected_keys:raise RuntimeError("Registros-piloto existentes não confirmados; abortado sem escrita")
    # Verify both from live official API before creating a receipt or writing.
    validated=[]
    for url in urls:
        d=get_json(url,["pncp.gov.br"]);c=pncp_candidate(d)
        row,decision,reason=pncp_extract(c,d,now())
        if decision!="open" or c["key"] not in catalog or catalog[c["key"]]["status"]!="open" or catalog[c["key"]]["official_url"]!=c["url"]:
            raise RuntimeError("Identidade/status de registro-piloto não confirmados; abortado sem escrita")
        validated.append((c,row,d))
    runner=Runner(db);runner.pilot=True;runner.begin(day)
    runner.coverage={"3":{"status":"partial","sources":[{"name":"PNCP","status":"partial","limitations":"Homologação manual limitada a dois registros existentes, não é a coleta diária"}]}}
    for c,row,d in validated:
        if c["url"] not in runner.items:runner.submit(c,row,"open",None,[{"source":c["evidence_url"],"data":d}])
    receipt=runner.checkpoint(True)
    counts=receipt.get("counts",{})
    if counts.get("errors",0) or counts.get("unmanifested_queue",0) or counts.get("unmanifested_catalog",0) or counts.get("inserted",0)!=0 or counts.get("updated",0)+counts.get("duplicates",0)!=2:
        raise RuntimeError("Contagens inesperadas no piloto")
    readback=db.catalog()
    for c,row,d in validated:
        matching=[r for r in readback if r["source_key"]==c["key"]]
        if len(matching)!=1 or matching[0]["id"]!=catalog[c["key"]]["id"] or matching[0]["status"]!="open" or local_time(matching[0]["deadline"])!=local_time(row["deadline"]):
            raise RuntimeError("Read-back independente do piloto divergente")
    print(json.dumps({"pilot_receipt":receipt,"run_id":runner.run_id,"existing_ids":[catalog[k]["id"] for k in sorted(catalog)],"readback":"confirmed","new_insertions":0},ensure_ascii=False),flush=True)
    return 0

def main():
    p=argparse.ArgumentParser();p.add_argument("--apply",action="store_true");p.add_argument("--preflight",action="store_true");p.add_argument("--lot",choices=list("123456"));p.add_argument("--sample",action="store_true");p.add_argument("--pilot",action="store_true");p.add_argument("--coverage",action="store_true");p.add_argument("--trial",action="store_true");args=p.parse_args()
    day=now().astimezone(RECIFE).date()
    if args.trial and (args.apply or args.preflight or args.pilot or args.sample or args.coverage or args.lot or os.getenv("GITHUB_ACTIONS")!="true"):
        raise SystemExit("Teste ponta a ponta somente via Actions, sem outra opção")
    if args.coverage:
        if args.apply or args.preflight or args.pilot or args.sample or args.lot:raise SystemExit("Cobertura somente sem escrita e sem opções adicionais")
        return run_coverage(json.loads((ROOT/"ingestion/sources.json").read_text()),day)
    db=Store() if args.apply or args.preflight or args.pilot or args.trial else None
    if args.pilot:
        if args.apply or args.sample or args.preflight or args.lot or os.getenv("GITHUB_ACTIONS")!="true":raise SystemExit("Piloto somente via Actions e sem outras opções")
        return run_persistence_pilot(db,day)
    if args.preflight:
        print(json.dumps({"catalog_records":len(db.catalog()),"remaining":db.remaining(),"groq_configured":bool(os.getenv("GROQ_API_KEY"))}))
        if not os.getenv("GROQ_API_KEY"):raise SystemExit("GROQ_API_KEY ausente")
        return 0
    if args.sample and (args.apply or args.preflight):raise SystemExit("Amostra somente sem escrita")
    if args.apply and os.getenv("GITHUB_ACTIONS")!="true":raise SystemExit("Modo produção somente no GitHub Actions")
    if args.apply and args.lot:raise SystemExit("Não executar lote isolado em produção")
    config=json.loads((ROOT/"ingestion/sources.json").read_text())
    if args.lot:config={str(i):config[str(i)] if str(i)==args.lot else [] for i in range(1,7)}
    if args.sample:config={str(i):[src for src in config[str(i)] if src["source"] in ("facepe","cnpq","pncp","transferegov")] for i in range(1,7)}
    runner=Runner(db);runner.sample=args.sample;runner.trial=args.trial
    try:
        receipt=runner.run(config,day)
    finally:
        Path("radar-actions-report.json").write_text(json.dumps({"run_id":runner.run_id,"run_kind":runner.run_kind(),"coverage":runner.coverage,"manifest":list(runner.items.values())},ensure_ascii=False,indent=2))
    if args.sample:
        print(json.dumps({"sample_counts":{k:sum(x["outcome"]==k for x in runner.items.values()) for k in ("open","review","rejected")},"coverage":runner.coverage,"manifest":list(runner.items.values())},ensure_ascii=False))
    if args.trial:
        print(json.dumps({"trial_receipt":receipt,"production_gate_unchanged":True},ensure_ascii=False),flush=True)
    if args.apply or args.trial:return 0 if receipt and receipt["verified"] and receipt["status"]=="success" else 1
    return 0 if runner.items else 1
if __name__=="__main__":sys.exit(main())

