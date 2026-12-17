"""Writes tests/parity_fixture.json: inputs and Python engine outputs for a sample of companies."""
import json
from pipeline import lbo, montecarlo
from pipeline.common import DATA

radar = json.load(open("site/data/radar.json"))
cos = [c for c in radar["companies"] if c.get("lbo")][:12]
kd = radar["meta"]["credit"]["cost_of_debt"]
cases = []
for c in cos:
    co = lbo.Company(ebitda=c["ebitda_m"], capex=c["capex_m"], net_debt=c["net_debt_m"], shares=c["shares_m"],
                     price=c["price_fin"], lease_principal=c["lease_principal_est_m"], growth=0.03,
                     exit_cap=c["exit_cap"])
    for a in ("PE", "Pension", "Infrastructure"):
        b = lbo.Buyer.from_archetype(a)
        typical = c["typical_offer_price_fin"]
        mc = montecarlo.simulate(lbo.Company(**{**co.__dict__, "growth": 0.03}), b, typical, kd, sigma=c["sigma"], n=10000)
        cases.append(dict(ticker=c["ticker"], archetype=a, co=co.__dict__, buyer=b.__dict__, kd=kd, typical=typical,
                          sigma=c["sigma"], max_price=lbo.max_price(co, b, kd), irr=lbo.irr_at_price(co, b, typical, kd),
                          req_growth=lbo.required_growth(co, b, typical, kd), p_breach=mc["p_breach"], p_hit=mc["p_hit_hurdle"]))
json.dump(cases, open("tests/parity_fixture.json", "w"))
print(len(cases), "cases")
