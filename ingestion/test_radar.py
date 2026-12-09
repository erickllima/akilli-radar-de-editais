import datetime as dt
import unittest
from radar import areas, host_ok, schema, parse_date, validate, Page, parse_html, evidence_passages, resolve_evidence, norm, grouped_schema, focused_passages, unpack_group, DeliveryQuota, normalize_storage_row, Store
class RadarTests(unittest.TestCase):
    def test_interests(self):
        self.assertEqual(len(areas()),19)
        self.assertIn("Outros",areas())
        self.assertEqual(schema()["properties"]["interests"]["items"]["enum"],areas())
    def test_host_guard(self):
        self.assertTrue(host_ok("https://www2.facepe.br/edital",["facepe.br"]))
        self.assertFalse(host_ok("https://facepe.br.evil.example/edital",["facepe.br"]))
        self.assertFalse(host_ok("https://facepe.br@evil.example/edital",["facepe.br"]))
        self.assertFalse(host_ok("http://facepe.br/edital",["facepe.br"]))
    def test_timezone_required(self):
        with self.assertRaises(ValueError): parse_date("2027-02-01T15:00:00","datetime")
        self.assertEqual(parse_date("2027-02-01T15:00:00-03:00","datetime").utcoffset(),dt.timedelta(hours=-3))
    def test_date_only_not_invented(self):
        self.assertEqual(parse_date("2027-02-01","date").hour,0)
    def test_reject_uncertain(self):
        with self.assertRaisesRegex(ValueError,"Não comprovadamente aberto"):
            validate({"decision":"uncertain"},{}, "",dt.datetime.now(dt.timezone.utc))
    def test_plone_content_without_menu(self):
        p=parse_html('<nav>outro edital</nav><div id="content-core"><div>Regulamento</div><a href="/arquivo.pdf">edital</a></div><footer>vencido</footer>')
        self.assertIn("Regulamento",p.parts)
        self.assertNotIn("outro edital",p.parts)
        self.assertNotIn("vencido",p.parts)
        self.assertEqual(p.links,[("/arquivo.pdf","edital")])
    def test_evidence_is_exact_source(self):
        original=("Texto oficial e condições. "*80)+"Inscrições até 18 de dezembro de 2026 às 18h."
        passages=evidence_passages(original)
        self.assertGreater(len(passages),1)
        for p in passages.values():
            self.assertIn(norm(p),norm(original))
        ident=next(iter(passages))
        self.assertEqual(resolve_evidence([{"field":"title","passage_id":ident}],passages)[0]["quote"],passages[ident])
    def test_evidence_rejects_unknown_passage(self):
        with self.assertRaisesRegex(ValueError,"Passagem inexistente"):
            resolve_evidence([{"field":"deadline","passage_id":"P999"}],{"P001":"Texto oficial"})
    def test_eligibility_selector_reaches_middle(self):
        original=("texto genérico de navegação e regulamento. "*1800)+" Podem ser proponentes Pessoas Físicas maiores de 18 anos. "+("outro texto genérico. "*1800)
        passages=focused_passages(original,"elig")
        self.assertTrue(any("Podem ser proponentes" in p for p in passages.values()))
        for p in passages.values(): self.assertIn(norm(p),norm(original))
    def test_group_missing_evidence_is_null(self):
        data={"identity":{"value":"IV Bolsa","passage_ids":[]}}
        values,refs,issues=unpack_group(data,["identity"],{"P001":"IV Bolsa"})
        self.assertIsNone(values["identity"])
        self.assertEqual(issues,["identity"])
    def test_group_uses_exact_reference(self):
        values,refs,issues=unpack_group({"eligibility":{"value":"PF","passage_ids":["P001"]}},["eligibility"],{"P001":"Pessoas físicas maiores de 18 anos"})
        self.assertEqual(values["eligibility"],"PF")
        self.assertEqual(refs[0]["quote"],"Pessoas físicas maiores de 18 anos")
        self.assertEqual(issues,[])
        self.assertEqual(grouped_schema(["eligibility"])["required"],["eligibility"])
    def test_delivery_quota(self):
        quota=DeliveryQuota()
        for i in range(15):
            self.assertTrue(quota.allows())
            quota.record()
        self.assertEqual(quota.remaining,0)
        self.assertFalse(quota.allows())
        self.assertTrue(quota.allows(existing=True))
        quota.record(existing=True)
        self.assertEqual(quota.delivered,15)
        with self.assertRaises(ValueError): quota.record()
    def test_delivery_quota_remaining_same_day(self):
        quota=DeliveryQuota(already_delivered=12)
        self.assertEqual(quota.remaining,3)
        for i in range(3): quota.record()
        self.assertFalse(quota.allows())
    def test_database_precision_mapping(self):
        original={"deadline_precision":"datetime"}
        self.assertEqual(normalize_storage_row(original)["deadline_precision"],"timestamp")
        self.assertEqual(original["deadline_precision"],"datetime")
        self.assertEqual(normalize_storage_row({"deadline_precision":"date"})["deadline_precision"],"date")
    def test_stage_never_calls_publication(self):
        from unittest.mock import Mock
        store=Store.__new__(Store)
        store.call=Mock(return_value={"url":"https://example.com/edital","status":"validated"})
        candidate={"url":"https://example.com/edital"}
        store.stage(candidate,{"deadline_precision":"datetime"},[{"field":"title","quote":"official"}])
        path,method,body=store.call.call_args.args
        self.assertEqual(path,"rpc/radar_stage_candidate")
        self.assertEqual(method,"POST")
        self.assertEqual(body["p_payload"]["deadline_precision"],"timestamp")
    def test_parser(self):
        p=Page();p.feed('<a href="/edital">Edital <b>01</b></a><script>ignore</script>')
        self.assertEqual(p.links,[("/edital","Edital  01")])
        self.assertNotIn("ignore",p.parts)
if __name__=="__main__": unittest.main()
