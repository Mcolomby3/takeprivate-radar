"""Analytics on the Canadian take-private deal database.

Outputs site/data/deals.json (one record per deal) and site/data/deal_analytics.json
(summary statistics). The headline analyses:
  1. Premiums: distribution, by buyer type, by era, controlling-holder vs not.
  2. Leakage: how much of the premium was in the price before the deal was signed.
  3. Multiples: EV/EBITDA paid on standardized vs company-adjusted EBITDA.
  4. Implied IRR: the return each buyer underwrote at the price it paid, from the
     LBO engine with the credit conditions on the announcement date.
  5. Deal mechanics: rollover, dual-class, time to close, outcomes.
"""
import argparse
import numpy as np
import pandas as pd

from . import config, lbo
from .common import load_deals, market_series, asof, write_json


def cost_of_debt_on(date, hy=None, baa=None):
    """All-in cost of LBO debt on a date: ICE BofA US HY effective yield, or Moody's Baa + 2.0% where
    the HY history is unavailable. Returns (rate, source)."""
    v = asof(hy, date)
    if v is not None:
        return v, "ICE BofA US HY effective yield"
    v = asof(baa, date)
    if v is not None:
        return v + 0.02, "Moody's Baa yield + 2.0%"
    return None, None


def fx_to_fin(row, fx):
    """Factor converting a quoted share price into the financial-statement currency."""
    if row.get("fin_currency") == "USD/CAD":
        r = asof(fx, row["snapshot_date"])
        return (1.0 / r) if r else None
    return 1.0


def enrich(df, fx):
    out = df.copy()
    out["premium"] = out["offer_price"] / out["undisturbed_price"] - 1
    out["premium_check_gap"] = out["premium"] * 100 - out["premium_pct"]
    out["leak_runup"] = out["pre_announce_close"] / out["undisturbed_price"] - 1
    out["premium_priced_in_share"] = (out["pre_announce_close"] - out["undisturbed_price"]) / \
                                     (out["offer_price"] - out["undisturbed_price"])
    out["days_to_close"] = (out["close_date"] - out["announce_date"]).dt.days
    out["controlling_holder"] = out["buyer_prior_stake_pct"] > 50
    out["era"] = np.where(out["announce_date"].dt.year >= 2020, "2020+", "2016-2019")
    conv = out.apply(lambda r: fx_to_fin(r, fx), axis=1).astype(float)
    out["fx_to_fin"] = conv
    net_debt = out["total_debt_m"] - out["cash_m"]
    eq_offer = out["offer_price"] * conv * out["shares_out_m"]
    eq_und = out["undisturbed_price"] * conv * out["shares_out_m"]
    out["ev_offer_calc_m"] = eq_offer + net_debt
    out["ev_undisturbed_calc_m"] = eq_und + net_debt
    pos = out["ebitda_m"] > 0
    out["ev_ebitda_std_offer"] = np.where(pos, out["ev_offer_calc_m"] / out["ebitda_m"], np.nan)
    out["ev_ebitda_std_undisturbed"] = np.where(pos, out["ev_undisturbed_calc_m"] / out["ebitda_m"], np.nan)
    stated_mult = np.where(pos & out["enterprise_value_m"].notna() & (out["fin_currency"] != "USD/CAD"),
                           out["enterprise_value_m"] / out["ebitda_m"], np.nan)
    out["ev_ebitda_std_paid"] = out["ev_ebitda_std_offer"].fillna(pd.Series(stated_mult, index=out.index))
    ev_any = out["ev_offer_calc_m"].fillna(out["enterprise_value_m"].where(out["fin_currency"] != "USD/CAD"))
    out["ev_ebitda_adj_paid"] = np.where(out["adj_ebitda_m"] > 0, ev_any / out["adj_ebitda_m"], np.nan)
    out["adj_to_std_ebitda"] = np.where(pos, out["adj_ebitda_m"] / out["ebitda_m"], np.nan)
    out["fcf_yield_undisturbed"] = out["fcf_m"] / eq_und
    out["net_leverage"] = np.where(pos, net_debt / out["ebitda_m"], np.nan)
    out["capex_to_ebitda"] = np.where(pos, out["capex_m"] / out["ebitda_m"], np.nan)
    out["vs_52w_high"] = out["undisturbed_price"] / out["price_52w_high"] - 1
    return out


def implied_irrs(df, hy, baa, growth=0.03, kd_override=None):
    rows = []
    for _, r in df.iterrows():
        rec = dict(deal_id=r["deal_id"])
        arche = config.BUYER_TYPE_MAP.get(r["buyer_type"], "PE")
        kd, src = (kd_override, "test override") if kd_override else cost_of_debt_on(r["announce_date"], hy, baa)
        rec.update(archetype=arche, cost_of_debt=kd, cost_of_debt_source=src)
        if r["buyer_prior_stake_pct"] > 50:
            rec["status"] = "controlling holder (squeeze-out, LBO framing does not apply)"
            rows.append(rec)
            continue
        if r["buyer_type"] == "Holding company":
            rec["status"] = "holding company (permanent capital, no fund hurdle to test)"
            rows.append(rec)
            continue
        need = ["ebitda_m", "capex_m", "shares_out_m", "offer_price", "total_debt_m", "cash_m"]
        if kd is None or r[need].isna().any() or pd.isna(r["fx_to_fin"]) or r["ebitda_m"] <= 0:
            rec["status"] = "insufficient data"
            rows.append(rec)
            continue
        b = lbo.Buyer.from_archetype(arche)
        for label, e in [("std", r["ebitda_m"]), ("adj", r["adj_ebitda_m"])]:
            if pd.isna(e) or e <= 0:
                continue
            co = lbo.Company(ebitda=e, capex=r["capex_m"] * e / r["ebitda_m"],
                             net_debt=r["total_debt_m"] - r["cash_m"], shares=r["shares_out_m"],
                             price=r["offer_price"] * r["fx_to_fin"],
                             lease_principal=(r["lease_principal_m"] if pd.notna(r["lease_principal_m"]) else 0.0),
                             growth=growth)
            rec[f"implied_irr_{label}"] = lbo.irr_at_price(co, b, co.price, kd)
            for g in (0.0, 0.06):
                co.growth = g
                rec[f"implied_irr_{label}_g{int(g*100)}"] = lbo.irr_at_price(co, b, co.price, kd)
            co.growth = growth
            rec[f"required_growth_{label}"] = lbo.required_growth(co, b, co.price, kd)
            rec[f"hurdle_{label}"] = b.hurdle
        rec["status"] = "ok"
        rows.append(rec)
    return pd.DataFrame(rows)


def stats(s):
    s = pd.Series(s).dropna()
    if s.empty:
        return dict(n=0)
    return dict(n=int(s.size), median=float(s.median()), mean=float(s.mean()), p25=float(s.quantile(.25)),
                p75=float(s.quantile(.75)), min=float(s.min()), max=float(s.max()))


def revealed_hurdles(e):
    """Median IRR buyers accepted at the prices they paid, under the same plain model the radar uses
    (3% growth, exit at entry multiple, credit conditions of the day). Arm's-length deals only."""
    out = {}
    if "implied_irr_std" not in e:
        return out
    ok = e[e["status"] == "ok"]
    allv = ok["implied_irr_std"].dropna()
    for k, g in ok.groupby("archetype"):
        v = g["implied_irr_std"].dropna()
        out[k] = dict(n=int(v.size), median=float(v.median()) if v.size else None)
    out["all"] = dict(n=int(allv.size), median=float(allv.median()) if allv.size else None)
    return out


def summarize(e):
    done = e[e["outcome"].str.lower().str.startswith("completed") | (e["outcome"] == "Pending")]
    by = lambda col, field: {k: stats(g[field]) for k, g in e.groupby(col)}
    return dict(
        n_deals=int(len(e)), n_with_financials=int(e["ebitda_m"].notna().sum()),
        premium=stats(e["premium"]), premium_by_buyer=by("buyer_type", "premium"),
        premium_by_era=by("era", "premium"),
        premium_controlling=dict(controlling=stats(e.loc[e["controlling_holder"], "premium"]),
                                 other=stats(e.loc[~e["controlling_holder"], "premium"])),
        leak_runup=stats(e["leak_runup"]), premium_priced_in_share=stats(e["premium_priced_in_share"]),
        ev_ebitda_std_paid=stats(e["ev_ebitda_std_paid"]), ev_ebitda_adj_paid=stats(e["ev_ebitda_adj_paid"]),
        adj_to_std_ebitda=stats(e["adj_to_std_ebitda"]),
        days_to_close=stats(e["days_to_close"]), days_to_close_by_buyer=by("buyer_type", "days_to_close"),
        rollover_share=float((e["mgmt_rollover"] == "Y").mean()),
        dual_class_share=float((e["dual_class"] == "Y").mean()),
        controlling_share=float(e["controlling_holder"].mean()),
        outcomes=e["outcome"].value_counts().to_dict(),
        buyer_types=e["buyer_type"].value_counts().to_dict(),
        implied_irr_std_by_archetype={k: stats(g["implied_irr_std"]) for k, g in e.groupby("archetype")} if "implied_irr_std" in e else {},
        implied_irr_adj_by_archetype={k: stats(g["implied_irr_adj"]) for k, g in e.groupby("archetype")} if "implied_irr_adj" in e else {},
        required_growth_std_by_archetype={k: stats(g["required_growth_std"]) for k, g in e.groupby("archetype")} if "required_growth_std" in e else {},
        required_growth_adj_by_archetype={k: stats(g["required_growth_adj"]) for k, g in e.groupby("archetype")} if "required_growth_adj" in e else {},
        revealed_hurdle=revealed_hurdles(e),
        premium_by_sector=by("gics_sector", "premium"),
        deals_by_sector=e["gics_sector"].value_counts().to_dict(),
        fcf_yield_undisturbed=stats(e["fcf_yield_undisturbed"]), net_leverage=stats(e["net_leverage"]),
        vs_52w_high=stats(e["vs_52w_high"]),
    )


def run(kd_override=None, write=True):
    df = load_deals()
    fx, hy, baa = market_series("fx_usdcad"), market_series("hy_yield"), market_series("baa_yield")
    e = enrich(df, fx)
    irr = implied_irrs(e, hy, baa, kd_override=kd_override)
    e = e.merge(irr, on="deal_id", how="left")
    summary = summarize(e)
    if write:
        cols = [c for c in e.columns if c not in ("fin_source_url",)]
        write_json("deals.json", e[cols].to_dict(orient="records"))
        write_json("deal_analytics.json", summary)
    return e, summary


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--test-kd", type=float, default=None, help="flat cost of debt for an offline sanity run (not written)")
    a = ap.parse_args()
    e, s = run(kd_override=a.test_kd, write=a.test_kd is None)
    pd.set_option("display.width", 220)
    show = ["deal_id", "ticker", "buyer_type", "premium", "leak_runup", "ev_ebitda_std_paid", "ev_ebitda_adj_paid",
            "implied_irr_std", "implied_irr_adj", "required_growth_std", "required_growth_adj", "status"]
    print(e[[c for c in show if c in e]].round(3).to_string(index=False))
    print("\nmedian premium", round(s["premium"]["median"], 3), "| by buyer", {k: round(v.get("median", np.nan), 3) for k, v in s["premium_by_buyer"].items()})
    print("median std multiple", round(s["ev_ebitda_std_paid"].get("median", np.nan), 1), "vs adjusted", round(s["ev_ebitda_adj_paid"].get("median", np.nan), 1))
    print("implied IRR (std) by archetype", {k: round(v.get("median", np.nan), 3) for k, v in s["implied_irr_std_by_archetype"].items()})
    print("implied IRR (adj) by archetype", {k: round(v.get("median", np.nan), 3) for k, v in s["implied_irr_adj_by_archetype"].items()})
    print("revealed hurdle", s["revealed_hurdle"])
    print("required growth std", {k: round(v.get("median", np.nan), 3) for k, v in s["required_growth_std_by_archetype"].items()})
