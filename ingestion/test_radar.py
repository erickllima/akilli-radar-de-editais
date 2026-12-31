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
    def _open_row(self,text,deadline,opens_at=None):
        x={"decision":"open","title":"Edital exemplo","identity":"31/2026","theme":"Pesquisa","resource_type":"Chamada pública","deadline":deadline,"deadline_precision":"date","interests":["Pesquisa, ciência e P&D"],"opens_at":opens_at}
        x["evidence"]=[{"field":k,"quote":text} for k,v in x.items() if v is not None]
        return x
    def test_future_range_rejects_model_missing_opening(self):
        text="Inscrição das propostas (formulário online e envio da documentação obrigatória) em https://inscricao.capes.gov.br De 03 a 31 de maio de 2027, até 17h (horário oficial de Brasília)"
        from radar import application_date_ranges
        self.assertIn((dt.date(2027,5,3),dt.date(2027,5,31)),application_date_ranges(text))
        with self.assertRaisesRegex(ValueError,"Inscrições futuras"):
            validate(self._open_row(text,"2027-05-31"),{},text,dt.datetime(2026,12,30,tzinfo=dt.timezone.utc))
    def test_numeric_range_is_parsed(self):
        from radar import application_date_ranges
        self.assertEqual(application_date_ranges("Período de inscrições: 08/01/2027 a 12/02/2027"),[(dt.date(2027,1,8),dt.date(2027,2,12))])
    def test_range_does_not_treat_project_execution_as_opening(self):
        from radar import application_date_ranges
        self.assertEqual(application_date_ranges("Execução dos projetos de 03 a 31 de maio de 2027"),[])
    def test_opening_requires_actual_date_evidence(self):
        text="Inscrições abertas até 05/02/2027."
        with self.assertRaisesRegex(ValueError,"Data de abertura"):
            validate(self._open_row(text,"2027-02-05","2026-12-01"),{},text,dt.datetime(2026,12,30,tzinfo=dt.timezone.utc))
    def test_matching_current_range_not_rejected_by_later_round(self):
        text="Inscrição de propostas de 01 a 31 de dezembro de 2026; Inscrição das propostas de 03 a 31 de maio de 2027."
        c={"institution":"Teste","source":"test","hosts":["example.com"],"url":"https://example.com/edital"}
        row=validate(self._open_row(text,"2026-12-31"),c,text,dt.datetime(2026,12,30,tzinfo=dt.timezone.utc))
        self.assertEqual(row["status"],"open")
    def test_facepe_42_submit_deadline_not_form_date(self):
        text="Lançamento do Edital (página eletrônica da FACEPE e DOE-PE) 30/12/2026 Disponibilização do formulário eletrônico (Sistema AgilFAP) 15/01/2027 Limite para submissão eletrônica das propostas (Sistema AgilFAP) 17/04/2027 Divulgação dos resultados nas páginas da FACEPE e DOE-PE A partir de 21/06/2026"
        with self.assertRaisesRegex(ValueError,"Prazo final diverge"):
            validate(self._open_row(text,"2027-01-15","2026-12-30"),{"source":"facepe"},text,dt.datetime(2026,12,31,tzinfo=dt.timezone.utc))
        with self.assertRaisesRegex(ValueError,"Inscrições futuras"):
            validate(self._open_row(text,"2027-04-17","2026-12-30"),{"source":"facepe"},text,dt.datetime(2026,12,31,tzinfo=dt.timezone.utc))
        with self.assertRaisesRegex(ValueError,"resultado anterior"):
            validate(self._open_row(text,"2027-04-17","2027-01-15"),{"source":"facepe"},text,dt.datetime(2027,1,16,tzinfo=dt.timezone.utc))
    def test_facepe_41_explicit_local_hour_missing_offset(self):
        text="Lançamento do Edital 30/12/2026 Limite para submissão eletrônica das propostas 31/01/2027 (até 23:59h) Prazo para atualização do cadastro no AgilFAP 28/02/2027"
        c={"institution":"FACEPE","source":"facepe","hosts":["facepe.br"],"url":"https://facepe.br/edital"}
        x=self._open_row(text,"2027-01-31T23:59:00","2026-12-30")
        x["deadline_precision"]="datetime"
        row=validate(x,c,text,dt.datetime(2026,12,31,tzinfo=dt.timezone.utc))
        self.assertEqual(row["deadline"],"2027-01-31T23:59:00-03:00")
    def test_explicit_opening_distinguished_from_publication(self):
        text="Lançamento do Edital 30/12/2026 Disponibilização do formulário eletrônico 05/01/2027 Limite para submissão de propostas 31/01/2027."
        with self.assertRaisesRegex(ValueError,"Data de abertura diverge"):
            validate(self._open_row(text,"2027-01-31","2026-12-30"),{},text,dt.datetime(2027,1,6,tzinfo=dt.timezone.utc))
    def test_ambiguous_explicit_closing_dates_requires_review(self):
        text="Limite para submissão de propostas 31/01/2027. Limite para submissão de propostas 15/02/2027."
        with self.assertRaisesRegex(ValueError,"Prazo final diverge"):
            validate(self._open_row(text,"2027-01-31"),{},text,dt.datetime(2026,12,31,tzinfo=dt.timezone.utc))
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

