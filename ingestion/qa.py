"""Isolated collection and semantic smoke tests. No database access."""
import argparse
import json
from pathlib import Path
from radar import Groq, collect, norm, now, parse_date, validate
def main():
    p=argparse.ArgumentParser()
    p.add_argument("mode",choices=["collect","semantic"])
    args=p.parse_args()
    if args.mode=="collect":
        config=json.loads(Path("ingestion/qa-candidates.json").read_text())
        results=[]
        for candidate in config["candidates"]:
            try:
                _,text,urls=collect(candidate)
                if norm(candidate["expected_title"]) not in norm(text):
                    raise ValueError("Título esperado não encontrado")
                if len(urls)<2:
                    raise ValueError("Regulamento não coletado")
                results.append({"url":candidate["url"],"ok":True,"documents":urls,"characters":len(text)})
            except Exception as exc:
                results.append({"url":candidate["url"],"ok":False,"error":str(exc)})
        Path("radar-qa-collect.json").write_text(json.dumps(results,ensure_ascii=False,indent=2))
        print(json.dumps(results,ensure_ascii=False))
        return int(not all(r["ok"] for r in results))
    # Synthetic fixture only: never a real opportunity, never passed to storage.
    fixture=("EDITAL FICTÍCIO DE QA 01/2099 — Bolsa de pesquisa científica. "
             "Inscrições abertas de 1 de janeiro de 2020 até 31 de dezembro de 2099 às 18h, horário de Brasília. "
             "Podem concorrer pessoas físicas maiores de 18 anos residentes no Brasil. "
             "Bolsa de R$ 1.000,00 por projeto de pesquisa. Inscrição gratuita. "
             "Não é necessária contrapartida financeira.")
    model=Groq()
    x=model.extract({"institution":"Instituição fictícia de QA"},fixture)
    checks={"decision":x.get("decision")=="open",
            "eligibility":bool(x.get("eligibility")),
            "evidence":all(any(r["field"]==k for r in x["evidence"]) for k in ("decision","identity","theme","resource_type","deadline","eligibility")),
            "identity":bool(x.get("identity")),
            "theme":bool(x.get("theme")),
            "resource_type":bool(x.get("resource_type")),
            "deadline":False}
    if x.get("deadline") and x.get("deadline_precision"):
        try:
            d=parse_date(x["deadline"],x["deadline_precision"])
            checks["deadline"]=(d.year,d.month,d.day,d.hour)==(2099,12,31,18)
        except ValueError: pass
    result={"synthetic_fixture":True,"checks":checks,"tokens":model.used,"calls":model.calls}
    Path("radar-qa-semantic.json").write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps(result,ensure_ascii=False))
    return int(not all(checks.values()))
if __name__=="__main__": raise SystemExit(main())
