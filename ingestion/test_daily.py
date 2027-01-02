import datetime as dt, unittest
from unittest.mock import patch
import daily
class DailyTest(unittest.TestCase):
 def sample(self):
  return {"numeroControlePNCP":"18307447000173-1-000063/2026","orgaoEntidade":{"razaoSocial":"Município de Teste"},"objetoCompra":"Serviços médicos","numeroCompra":"009","situacaoCompraId":1,"dataAberturaProposta":"2026-12-29T00:00:00","dataEncerramentoProposta":"2027-12-29T23:59:59"}
 def when(self):return dt.datetime(2026,12,29,10,tzinfo=daily.RECIFE)
 def test_pncp_identity(self):
  d=self.sample();c=daily.pncp_candidate(d);row,decision,_=daily.pncp_extract(c,d,self.when())
  self.assertEqual(decision,"open");self.assertEqual(row["source_key"],"pncp-18307447000173-1-000063-2026");self.assertEqual(row["resource_type"],"Compras Públicas");self.assertEqual(row["interests"],["Saúde e biotecnologia"]);self.assertIsNone(row["eligibility"])
 def test_marketing_interest(self):
  self.assertIn("Comunicação e audiovisual",daily.interest("Contratação de empresa de marketing promocional e comunicação institucional"))
 def test_pncp_exploratory_notice_review(self):
  d=self.sample();d["objetoCompra"]="Aviso de Procura de Imóvel. Procedimento de natureza exclusivamente prospectiva e exploratória, sem obrigação de contratar."
  self.assertEqual(daily.pncp_extract(daily.pncp_candidate(d),d,self.when())[1],"review")
 def test_missing_expiry(self):
  d=self.sample();d["dataEncerramentoProposta"]=None
  self.assertEqual(daily.pncp_extract(daily.pncp_candidate(d),d,self.when())[1],"review")
 def test_future(self):
  d=self.sample();d["dataAberturaProposta"]="2027-01-01"
  self.assertEqual(daily.pncp_extract(daily.pncp_candidate(d),d,self.when())[1],"review")
 def test_end_date(self):
  self.assertEqual(daily.local_time("2026-12-29",True).hour,23);self.assertEqual(daily.local_time("2026-12-29").hour,0)
 def test_invalid_status(self):
  d=self.sample();d["situacaoCompraId"]=2
  self.assertEqual(daily.pncp_extract(daily.pncp_candidate(d),d,self.when())[1],"review")
 def test_conflicting_identity(self):
  d=self.sample();c=daily.pncp_candidate(d);c["key"]="other"
  with self.assertRaises(ValueError):daily.pncp_extract(c,d,self.when())
 def test_no_cross_date_resume(self):
  class DB:
   def call(self,path,method="GET",payload=None):
    if path.startswith("ingestion_runs?select=id"):return [{"id":"old","source_report":{"persistence_v2":{"delivery_day":"2026-12-28","mode":"daily"}}}]
    if path.startswith("rpc/"):return "new"
    if path.startswith("ingestion_runs?select=source_report"):return [{"source_report":{"persistence_v2":{}}}]
    return []
  r=daily.Runner(DB());r.begin(dt.date(2026,12,29));self.assertEqual(r.run_id,"new")
 def test_resume_includes_atomic_uncheckpointed(self):
  class DB:
   def call(self,path,method="GET",payload=None):
    return [{"id":"same","source_report":{"persistence_v2":{"delivery_day":"2026-12-29","mode":"daily","items":[],"coverage":{}}, "actions_items":{"https://x.test":{"url":"https://x.test","outcome":"review"}}}}]
  r=daily.Runner(DB());r.begin(dt.date(2026,12,29));self.assertEqual(r.run_id,"same");self.assertIn("https://x.test",r.items)
 def test_dry_run_no_write(self):
  r=daily.Runner();c=daily.pncp_candidate(self.sample());r.submit(c,None,"review","test",[]);self.assertEqual(r.items[c["url"]]["outcome"],"review")
 def test_partial_coverage_not_complete(self):
  with patch("daily.document",return_value=("https://example.com/","Index",[("https://example.com/edital-1","Edital")])):
   rows,status,_=daily.discover_html({"listing":"https://example.com/","hosts":["example.com"],"pattern":"edital","source":"test","institution":"Test"},dt.date.today())
   self.assertEqual(len(rows),1);self.assertEqual(status,"partial")
 def test_facepe_documents_grouped(self):
  src={"source":"facepe","institution":"FACEPE","hosts":["facepe.br"],"listing":"https://www2.facepe.br/editais"}
  html='''<div class="card-edital-grupo"><h4 class="titulo-pai"><strong>40/2026</strong> - Edital 40</h4><a href="https://www2.facepe.br/main.pdf" class="btn-download-principal">Baixar</a><a href="https://www2.facepe.br/errata.pdf" class="link-sub">Errata</a><a href="https://www2.facepe.br/result.pdf" class="link-sub">Resultado</a></div>'''
  with patch("daily.request", return_value=(html.encode(),src["listing"],"text/html")):
   rows,status,_=daily.discover_facepe(src,dt.date(2026,12,29))
  self.assertEqual(len(rows),1);self.assertEqual(rows[0]["key"],"facepe-40-2026");self.assertEqual(rows[0]["required_documents"],["https://www2.facepe.br/errata.pdf"]);self.assertEqual(status,"partial")
 def test_cnpq_canonical_detail(self):
  src={"source":"cnpq","institution":"CNPq","hosts":["gov.br"],"listing":"https://www.gov.br/cnpq/pt-br/chamadas/abertas-para-submissao"}
  u="https://www.gov.br/cnpq/pt-br/chamadas/todas-as-chamadas/chamadas-2026/chamada-no-40-2026/chamada-publica-cnpq-N-40-2026"
  with patch("daily.document",return_value=(src["listing"],"index",[(u,"Chamada Pública 40/2026"),(u+"?share=true","Chamada"),(u.rsplit("/",1)[0]+"/edital.pdf","Chamada")])):
   rows,status,_=daily.discover_cnpq(src,dt.date(2026,12,29))
  self.assertEqual(len(rows),1);self.assertEqual(rows[0]["key"],"cnpq-40-2026")
 def test_pap_only_verified_origin_candidates(self):
  src={"source":"capes","institution":"CAPES","hosts":["www.gov.br"],"kind":"html"}
  xml='<rss><channel><item><category>CAPES</category><link>https://www.gov.br/capes/pt-br/edital</link><title>CAPES: Edital</title></item><item><category>CAPES</category><link>https://www.gov.br/other/edital</link><title>Invalid path</title></item><item><category>CAPES</category><link>https://evil.test/edital</link><title>Invalid host</title></item></channel></rss>'
  with patch("daily.request",return_value=(xml.encode(),daily.PAP_FEED,"application/rss+xml")):
   rows=daily.discover_pap({"2":[src]})
  self.assertEqual(len(rows["capes"]),1);self.assertEqual(rows["capes"][0]["url"],"https://www.gov.br/capes/pt-br/edital");self.assertNotIn("deadline",rows["capes"][0])
 def test_fapesp_only_open_panel_unique_detail(self):
  src={"source":"fapesp","institution":"FAPESP","hosts":["fapesp.br"],"listing":"https://fapesp.br/chamadas/"}
  html='<h3><a href="https://fapesp.br/111">Menu</a></h3><b>Abertas (Todas)</b><h3><a href="https://fapesp.br/18515">PIPE</a></h3><h3><a href="http://www.fapesp.br/18515">PIPE duplicate</a></h3><h3><a href="https://evil.example/44">Fake</a></h3><b>Chamadas Próprias</b><h3><a href="https://fapesp.br/222">Other</a></h3>'
  with patch("daily.request",return_value=(html.encode(),src["listing"],"text/html")):
   rows,status,_=daily.discover_fapesp(src,dt.date(2026,12,29))
  self.assertEqual([x["url"] for x in rows],["https://fapesp.br/18515"]);self.assertEqual(status,"partial")
 def test_fapdf_main_content_groups_edital_and_revision_not_result(self):
  src={"source":"fapdf","institution":"FAPDF","hosts":["www.fap.df.gov.br"],"listing":"https://www.fap.df.gov.br/editais-fapdf-20261"}
  html='<a href="/documents/d/fap/menu">Edital 99/2026</a><main><a href="/documents/d/fap/main">EDITAL 01/2026 FAPDF</a><a href="/documents/d/fap/errata">1ª Retificação do Edital 01/2026</a><a href="/documents/d/fap/result">Resultado do Edital 01/2026</a><a href="/editais-2023">Editais 2023</a></main>'
  with patch("daily.request",return_value=(html.encode(),src["listing"],"text/html")):
   rows,status,_=daily.discover_fapdf(src,dt.date(2026,12,29))
  self.assertEqual(len(rows),1);self.assertEqual(rows[0]["key"],"fapdf-1-2026");self.assertEqual(rows[0]["required_documents"],["https://www.fap.df.gov.br/documents/d/fap/errata"])
 def tg_row(self):
  return {"id_programa":100,"cod_programa":"20260001","nome_programa":"Apoio à educação","orgao_executor":"Ministério","sit_programa":"DISPONIBILIZADO","qualificacao_proposta":"Proposta Voluntária","dt_prog_ini_receb_prop":"2026-12-01","dt_prog_fim_receb_prop":"2027-01-01","modalidade_programa":"CONVENIO","descricao":"Fomento à educação","natureza_juridica_programa":"Administração Pública Municipal","uf_programa":"PE"}
 def tg_candidate(self):return {"key":"transferegov-100","url":daily.TRANSFERE_PROGRAM_URL+"?id_programa=100","source":"transferegov"}
 def test_transferegov_publish_exact_program_no_edital_link(self):
  c=self.tg_candidate()
  row,decision,_=daily.transferegov_extract(c,[self.tg_row()],self.when())
  self.assertEqual(decision,"open");self.assertEqual(row["official_url"],"");self.assertEqual(row["evidence_url"],c["url"])
  self.assertEqual(row["eligible_states"],["PE"]);self.assertEqual(row["proponent_types"],["public"]);self.assertEqual(row["deadline"],"2027-01-01T23:59:00-03:00")
 def test_transferegov_detail_pagination(self):
  c=self.tg_candidate();r=self.tg_row();r2=r|{"uf_programa":"AL"}
  with patch("daily.get_json",side_effect=[{"data":[r],"total_pages":2,"total_items":2},{"data":[r2],"total_pages":2,"total_items":2}]):
   self.assertEqual(daily.transferegov_detail(c),[r,r2])
 def test_transferegov_non_cartesian_review(self):
  r=self.tg_row();r2=r|{"uf_programa":"AL","natureza_juridica_programa":"Entidade privada sem fins lucrativos"}
  self.assertEqual(daily.transferegov_extract(self.tg_candidate(),[r,r2],self.when())[1],"review")
 def test_transferegov_alias_evidence_url(self):
  c=self.tg_candidate()
  self.assertEqual(len(daily.catalog_matches(c,[{"source_key":"manual:x","official_url":"","evidence_url":c["url"]}])),1)
 def test_transferegov_valid_expiration_enums(self):
  src={"source":"transferegov","institution":"TransfereGov","hosts":["example.com"],"listing":"https://example.com/todos-programas"}
  d={"id_programa":100,"nome_programa":"Educação","sit_programa":"DISPONIBILIZADO","qualificacao_proposta":"Proposta Voluntária","dt_prog_ini_receb_prop":"2026-12-01","dt_prog_fim_receb_prop":"2027-01-01"}
  with patch("daily.get_json",return_value={"data":[d],"total_pages":1}) as req,patch("daily.now",return_value=self.when()):
   rows,status,_=daily.discover_transferegov(src,dt.date(2026,12,29),True)
  self.assertEqual(len(rows),1);self.assertEqual(len(req.call_args_list),3)
  for call in req.call_args_list:self.assertIn("EXPIRACAO_PROG_",call.args[0]);self.assertNotIn("PROG_NAO_EXPIRADO",call.args[0])
  self.assertEqual(rows[0]["url"],"https://example.com/todos-programas?id_programa=100")
 def test_transferegov_preserves_successful_pages_when_other_expiry_fails(self):
  src={"source":"transferegov","institution":"TransfereGov","hosts":["example.com"],"listing":"https://example.com/todos-programas"}
  d={"id_programa":100,"nome_programa":"Educação","sit_programa":"DISPONIBILIZADO","qualificacao_proposta":"Proposta Voluntária","dt_prog_ini_receb_prop":"2026-12-01","dt_prog_fim_receb_prop":"2027-01-01"}
  with patch("daily.get_json",side_effect=[{"data":[d],"total_pages":1},TimeoutError("timeout"),{"data":[],"total_pages":1}]),patch("daily.now",return_value=self.when()):
   rows,status,why=daily.discover_transferegov(src,dt.date(2026,12,29),True)
  self.assertEqual(len(rows),1);self.assertEqual(status,"partial");self.assertIn("EXPIRACAO_PROG_PROX",why)
  with patch("daily.get_json",side_effect=TimeoutError("timeout")):
   with self.assertRaises(RuntimeError):daily.discover_transferegov(src,dt.date(2026,12,29),True)
 def test_pncp_empty_modality_keeps_valid_results(self):
  with patch("daily.get_json",side_effect=[{"data":[self.sample()],"totalPaginas":1},{"data":[],"totalPaginas":0}]) as req:
   rows,status,_=daily.discover_pncp({},dt.date(2026,12,29),True)
  self.assertEqual(len(rows),1);self.assertEqual(req.call_args_list[1].args[2],{"data":[],"totalPaginas":0});self.assertEqual(status,"partial")
 def test_pncp_failure_keeps_other_modality(self):
  with patch("daily.get_json",side_effect=[{"data":[self.sample()],"totalPaginas":1},ValueError("invalid JSON")]):
   rows,status,why=daily.discover_pncp({},dt.date(2026,12,29),True)
  self.assertEqual(len(rows),1);self.assertIn("invalid JSON",why)
 def test_ministry_root_index_and_content_only(self):
  base="https://www.gov.br"
  directory=base+"/diretorio"
  root=base+"/memp/pt-br"
  idx=root+"/editais"
  src={"source":"ministerios","institution":"Ministérios federais","hosts":["www.gov.br"],"listing":directory}
  pages={directory:f'<a href="http://www.gov.br/memp/pt-br/">Ministério do Empreendedorismo</a><a href="{base}/other/pt-br">Outra instituição</a>',root:f'<a href="{idx}">Editais</a>',idx:f'<a href="{idx}/edital-nav">Edital de menu</a><main><a href="{idx}/edital-no-1">Edital 1</a><a href="{idx}/edital-no-1?share=1">Edital 1</a><a href="{idx}/edital-no-2-2023">Edital antigo</a><a href="{idx}/edital-resultado">Resultado</a><a href="{idx}/edital-archive.zip">Edital arquivo</a><a href="https://evil.test/edital">Edital externo</a></main>'}
  def req(url,**kw):return pages[url].encode(),url,"text/html"
  with patch("daily.request",side_effect=req):
   rows,status,why=daily.discover_ministries(src,dt.date(2026,12,29))
  self.assertEqual([r["url"] for r in rows],[idx+"/edital-no-1"])
  self.assertEqual(status,"partial")
  self.assertIn("índices consultados em 1",why)
 def test_dou_json_identity_and_notice(self):
  src={"listing":"https://www.in.gov.br/leiturajornal","hosts":["www.in.gov.br"]}
  day=dt.date(2026,12,29)
  row={"pubDate":"29/12/2026","pubName":"DO3","urlTitle":"aviso-de-chamamento-publico-123","title":"AVISO DE CHAMAMENTO PÚBLICO","hierarchyStr":"Ministério X/Secretaria Y","editionNumber":"244","numberPage":"8"}
  data={"dateUrl":"29-12-2026","section":"DO3","jsonArray":[row,row|{"pubDate":"28/12/2026"},row|{"urlTitle":"resultado-123","title":"RESULTADO DA CHAMADA PÚBLICA"},row|{"urlTitle":"../evil-123"}]}
  import json
  raw=('<script id="params" type="application/json">'+json.dumps(data)+'</script>').encode()
  with patch("daily.request",return_value=(raw,src["listing"],"text/html")):
   rows,count,url=daily.dou_edition(src,day,"do3")
   with self.assertRaises(ValueError):daily.dou_edition(src,day,"do3e")
  self.assertEqual(count,4);self.assertEqual(len(rows),1)
  self.assertEqual(rows[0]["url"],"https://www.in.gov.br/web/dou/-/aviso-de-chamamento-publico-123")
  r=daily.Runner();r.process(rows[0]);self.assertEqual(r.items[rows[0]["url"]]["outcome"],"review")
 def test_sebrae_rendered_cards_canonical_and_non_call(self):
  src={"source":"sebrae-startups","hosts":["sebraestartups.com.br"],"listing":"https://programas.sebraestartups.com.br/index/programas"}
  url="https://programas.sebraestartups.com.br/in/1784305375587x589675719966326800"
  row={"url":url,"text":"Acessar Programa","card":"SEBRAE NA\nDeep Tech - Cadastro de deeptechs interessadas\nEstamos mapeando\nBrasil\n31/07/2027\nAcessar Programa"}
  with patch("daily.sebrae_public_page",return_value=(2,[row,row|{"url":"https://evil.test/in/1234567890123x123456789012345678"}])):
   items,status,why=daily.discover_sebrae(src,dt.date(2026,12,29))
  self.assertEqual(len(items),1);self.assertIn("1/2",why);self.assertEqual(status,"partial")
  c=items[0];self.assertTrue(c["sebrae_non_call"]);self.assertEqual(c["sebrae_card_deadline"],"31/07/2027")
  r=daily.Runner();r.process(c);self.assertEqual(r.items[url]["outcome"],"review")
 def test_sebrae_catalog_required_when_count_nonzero(self):
  src={"source":"sebrae-startups","hosts":["sebraestartups.com.br"],"listing":"https://programas.sebraestartups.com.br/index/programas"}
  with patch("daily.sebrae_public_page",return_value=(3,[])):
   with self.assertRaises(ValueError):daily.discover_sebrae(src,dt.date(2026,12,29))
 def test_full_coverage_no_writes_reports_failed_source(self):
  config={"1":[{"institution":"A","source":"a","listing":"https://example.com/a"},{"institution":"B","source":"b","listing":"https://example.com/b"}]}
  def discover(src,day):
   if src["source"]=="b":raise RuntimeError("source error")
   return [{"url":"https://example.com/c","source":"a","kind":"html","title":"Call"}],"partial","Bounded"
  import json
  with patch("daily.discover_pap",return_value={}),patch.object(daily.Runner,"discover_source",side_effect=discover),patch("daily.Path.write_text") as write,patch("daily.Store",side_effect=AssertionError("No DB access")),patch("daily.Groq",side_effect=AssertionError("No model")):
   code=daily.run_coverage(config,dt.date(2026,12,29))
  report=json.loads(write.call_args.args[0])
  self.assertEqual(code,1);self.assertTrue(report["no_writes"]);self.assertEqual(report["checked"],2);self.assertEqual(report["failed"],1);self.assertEqual(report["candidate_count"],1)
 def test_semantic_budget_defers_candidate_without_model(self):
  class DB:
   def call(self,*args,**kwargs):return []
   def catalog(self):return []
  src={"source":"test","institution":"Test","hosts":["example.com"],"listing":"https://example.com/"}
  c={"source":"test","kind":"html","institution":"Test","url":"https://example.com/edital-1","title":"Edital 1","hosts":["example.com"]}
  r=daily.Runner(DB());r.semantic_until=0
  with patch.object(r,"process",side_effect=AssertionError("Model should not run")),patch.object(r,"submit") as submit:
   result=r.run_source(src,dt.date(2026,12,29),([c],"partial","index"))
  self.assertEqual(result["deferred"],1);self.assertEqual(result["processed"],0);self.assertEqual(submit.call_args.args[2],"review")
 def test_validation_budget_reserved_for_later_lots(self):
  config={str(lot):[{"institution":f"test-{lot}","source":f"s-{lot}","listing":"https://example.com/"}] for lot in range(1,7)}
  runner=daily.Runner(object());seen=[]
  def process(src,day,discovery):
   seen.append((src["source"],runner.semantic_until))
   return {"name":src["institution"],"status":"partial"}
  with patch.object(runner,"begin"),patch.object(runner,"checkpoint",return_value={"verified":True}),patch.object(runner,"discover_source",return_value=([],"partial","test")),patch.object(runner,"run_source",side_effect=process),patch("daily.discover_pap",return_value={}),patch("daily.time.monotonic",return_value=1000),patch("daily.VALIDATION_SECONDS",100):
   runner.run(config,dt.date(2026,12,30))
  self.assertEqual([r[1] for r in seen],[1020,1045,1060,1080,1090,1100])
 def test_late_groups_rotate_across_days(self):
  config={str(lot):[] for lot in range(1,7)}
  config["4"]=[{"institution":f"test-{n}","source":f"s-{n}","listing":"https://example.com/"} for n in range(3)]
  orders=[]
  for dd in (30,31):
   runner=daily.Runner(object());seen=[]
   def process(src,day,discovery):
    seen.append(src["source"])
    return {"name":src["institution"],"status":"partial"}
   with patch.object(runner,"begin"),patch.object(runner,"checkpoint",return_value={"verified":True}),patch.object(runner,"discover_source",return_value=([],"partial","test")),patch.object(runner,"run_source",side_effect=process),patch("daily.discover_pap",return_value={}):
    runner.run(config,dt.date(2026,12,dd))
   orders.append(seen)
  self.assertNotEqual(orders[0],orders[1]);self.assertEqual(set(orders[0]),set(orders[1]))
 def test_pilot_blocks_if_catalog_missing(self):
  class DB:
   def catalog(self):return []
   def call(self,*args,**kwargs):raise AssertionError("No write allowed")
  with self.assertRaisesRegex(RuntimeError,"abortado sem escrita"):
   daily.run_persistence_pilot(DB(),dt.date(2026,12,29))
 def test_trial_separate_receipt_and_resume(self):
  class DB:
   def __init__(self):self.payload=None
   def call(self,path,method="GET",payload=None):
    if path.startswith("ingestion_runs?select=id"):return [{"id":"pilot","source_report":{"run_kind":"pilot","persistence_v2":{"delivery_day":"2026-12-29","mode":"recovery"}}},{"id":"daily","source_report":{"run_kind":"daily","persistence_v2":{"delivery_day":"2026-12-29","mode":"daily"}}}]
    if path.startswith("rpc/"):self.payload=payload;return "trial"
    if path.startswith("ingestion_runs?select=source_report"):return [{"source_report":{"persistence_v2":{}}}]
    return []
  db=DB();r=daily.Runner(db);r.trial=True;r.begin(dt.date(2026,12,29))
  self.assertEqual(r.run_kind(),"trial");self.assertEqual(r.run_id,"trial");self.assertEqual(db.payload["p_mode"],"recovery")
 def test_trial_refuses_local_or_mixed_options(self):
  for argv in (["daily.py","--trial"],["daily.py","--trial","--apply"],["daily.py","--trial","--coverage"]):
   with patch("sys.argv",argv),patch.dict("os.environ",{"GITHUB_ACTIONS":"false"}),patch("daily.Store",side_effect=AssertionError("No database access")):
    with self.assertRaises(SystemExit):daily.main()
 def test_dou_retries_shell_and_validates_payload(self):
  import json
  src={"listing":"https://www.in.gov.br/leiturajornal","hosts":["www.in.gov.br"]}
  day=dt.date(2026,12,29);data={"dateUrl":"29-12-2026","section":"DO3","jsonArray":[]}
  raw=("<script type='application/json' id='params'>"+json.dumps(data)+"</script>").encode()
  with patch("daily.request",side_effect=[(b"<html></html>",src["listing"],"text/html"),(raw,src["listing"],"text/html")]) as req:
   rows,count,url=daily.dou_edition(src,day,"do3")
  self.assertEqual(count,0);self.assertEqual(len(req.call_args_list),2);self.assertIn("secao=do3&data=",url)
 def test_fapesq_official_alternate_index(self):
  src={"source":"fapesq","institution":"FAPESQ","hosts":["fapesq.rpp.br"],"listing":"https://fapesq.rpp.br/editais/editais-2026","pattern":r"/editais/editais-2026/[^?#]+\.pdf$"}
  url="https://fapesq.rpp.br/editais/2026/edital-no-72-2026-selecao"
  with patch("daily.document",side_effect=[RuntimeError("connection"),("https://fapesq.rpp.br/editais/2026/editais-2026","Editais",[(url,"Edital 72/2026"),("https://fapesq.rpp.br/editais/2026/editais-2026","Editais")])]):
   rows,status,why=daily.discover_html(src,dt.date(2026,12,29))
  self.assertEqual([r["url"] for r in rows],[url]);self.assertIn("alternativo",why);self.assertEqual(status,"partial")
 def test_pending_facepe_calls_precede_fresh_and_known(self):
  def c(num):return {"url":f"https://facepe.br/{num}.pdf","key":f"facepe-{num}-2026","kind":"html","source":"facepe"}
  known=[{"source_key":"facepe-40-2026","official_url":c(40)["url"]}]
  ordered=daily.prioritize_candidates([c(40),c(41),c(42)], [c(39),c(40)],known)
  self.assertEqual([x["key"] for x in ordered],["facepe-39-2026","facepe-42-2026","facepe-41-2026","facepe-40-2026"])
 def test_personnel_filter_only_explicit_job_not_funding(self):
  self.assertTrue(daily.personnel_only("Edital 059/2026 - Contratação de professores"))
  self.assertTrue(daily.personnel_only("Concurso público para provimento de cargos"))
  for title in ["Programa de Bolsas de Fixação de Pesquisadores","Seleção de pesquisadores","Apoio a projetos de inovação","Contratação de professores bolsistas"]:
   self.assertFalse(daily.personnel_only(title))
  r=daily.Runner();c={"url":"https://example.com/059.pdf","kind":"html","title":"Contratação de professores"}
  with patch("daily.collect",side_effect=AssertionError("Não deve validar seleção de pessoal")):
   r.process(c)
  self.assertEqual(r.items[c["url"]]["outcome"],"rejected")
 def test_cnpq_alias_guard(self):
  c={"url":"https://www.gov.br/cnpq/39","key":"cnpq-39-2026"}
  prior={"source_key":"cnpq-embrapii-39-2026","official_url":"https://www.gov.br/cnpq/abertas"}
  self.assertEqual(daily.catalog_matches(c,[prior]),[prior])
  same={"source_key":"cnpq-39-2026","official_url":c["url"]}
  self.assertEqual(len(daily.catalog_matches(c,[prior,same])),2)
 def test_failed_discovery_still_revalidates_pending_but_remains_failed(self):
  src={"source":"test","institution":"Test","hosts":["example.com"],"listing":"https://example.com/"}
  c={"url":"https://example.com/edital-1","kind":"html","source":"test","title":"Edital 1"}
  class DB:
   def catalog(self):return []
   def call(self,*args,**kwargs):return [{"candidate":c}]
  r=daily.Runner(DB())
  with patch.object(r,"process") as process:
   result=r.run_source(src,dt.date(2026,12,31),RuntimeError("timeout"))
  self.assertEqual(result["status"],"failed");self.assertEqual(result["processed"],1)
  process.assert_called_once()
  self.assertEqual(process.call_args.args[0]["url"],c["url"])
  self.assertIn("validation_attempt_at",process.call_args.args[0])
 def test_queue_rotation_preserves_real_attempt_and_fresh_metadata(self):
  def c(n):return {"url":f"https://example.com/{n}","kind":"html","source":"test","institution":"Test","title":str(n)}
  src={"source":"test","institution":"Test","hosts":["example.com"],"listing":"https://example.com/"}
  rows=[{"candidate":c(n),"reason":daily.DEFERRED_REASON,"first_seen_at":f"2026-12-{n+20:02d}"} for n in range(1,6)]
  rows.append({"candidate":c(0)|{"validation_attempt_at":"2026-12-30T00:00:00+00:00"},"reason":"Não comprovado"})
  class DB:
   def call(self,*args,**kwargs):return rows
   def catalog(self):return []
  r=daily.Runner(DB())
  with patch.object(r,"process") as process,patch.object(r,"submit") as submit:
   result=r.run_source(src,dt.date(2027,1,2),([c(1)|{"title":"fresh title"},c(6)],"partial","index"))
  self.assertEqual(result["queue_processed"],4)
  self.assertEqual([x.args[0]["url"] for x in process.call_args_list],[c(i)["url"] for i in range(1,5)])
  self.assertEqual(process.call_args_list[0].args[0]["title"],"fresh title")
  self.assertTrue(all("validation_attempt_at" in x.args[0] for x in process.call_args_list))
  prior=[x for x in submit.call_args_list if x.args[0]["url"]==c(0)["url"]][0]
  self.assertEqual(prior.args[3],"Não comprovado")
  self.assertEqual(prior.args[0]["validation_attempt_at"],"2026-12-30T00:00:00+00:00")
 def test_queue_sort_never_attempted_before_retries(self):
  def c(n):return {"url":f"https://example.com/{n}","kind":"html","source":"test","title":str(n)}
  pending=[c(1)|{"validation_attempt_at":"2026-12-31"},c(2)|{"validation_attempt_at":"2026-12-30"},c(3)]
  self.assertEqual([x["url"] for x in daily.prioritize_candidates([c(1),c(4)],pending,[])],[c(i)["url"] for i in [3,4,2,1]])
if __name__=="__main__":unittest.main()

