import datetime as dt
import unittest
from radar import areas, host_ok, schema, parse_date, validate, Page, parse_html, evidence_passages, resolve_evidence, norm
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
    def test_parser(self):
        p=Page();p.feed('<a href="/edital">Edital <b>01</b></a><script>ignore</script>')
        self.assertEqual(p.links,[("/edital","Edital  01")])
        self.assertNotIn("ignore",p.parts)
if __name__=="__main__": unittest.main()
