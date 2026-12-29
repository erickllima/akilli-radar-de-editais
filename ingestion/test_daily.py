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
    if path.startswith("ingestion_runs?select=id"):return [{"id":"old","source_report":{"persistence_v2":{"delivery_day":"2026-12-28"}}}]
    if path.startswith("rpc/"):return "new"
    if path.startswith("ingestion_runs?select=source_report"):return [{"source_report":{"persistence_v2":{}}}]
    return []
  r=daily.Runner(DB());r.begin(dt.date(2026,12,29));self.assertEqual(r.run_id,"new")
 def test_resume_includes_atomic_uncheckpointed(self):
  class DB:
   def call(self,path,method="GET",payload=None):
    return [{"id":"same","source_report":{"persistence_v2":{"delivery_day":"2026-12-29","items":[],"coverage":{}}, "actions_items":{"https://x.test":{"url":"https://x.test","outcome":"review"}}}}]
  r=daily.Runner(DB());r.begin(dt.date(2026,12,29));self.assertEqual(r.run_id,"same");self.assertIn("https://x.test",r.items)
 def test_dry_run_no_write(self):
  r=daily.Runner();c=daily.pncp_candidate(self.sample());r.submit(c,None,"review","test",[]);self.assertEqual(r.items[c["url"]]["outcome"],"review")
 def test_partial_coverage_not_complete(self):
  with patch("daily.document",return_value=("https://example.com/","Index",[("https://example.com/edital-1","Edital")])):
   rows,status,_=daily.discover_html({"listing":"https://example.com/","hosts":["example.com"],"pattern":"edital","source":"test","institution":"Test"},dt.date.today())
   self.assertEqual(len(rows),1);self.assertEqual(status,"partial")
if __name__=="__main__":unittest.main()
