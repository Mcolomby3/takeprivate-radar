"""The radar: score every company in the live universe on how plausible a take-private is.

Score = feasibility x (45% LBO math + 35% target profile + 20% sector base rate), 0-100.
  LBO math       how little EBITDA growth a buyer would need to earn its return paying
                 today's price plus the median Canadian take-private premium (reverse LBO),
                 and the most any buyer type could pay (headroom). Current credit conditions.
  Target profile how much the company looks like past Canadian targets did before their deals.
                 Feature weights come from the data: each feature's AUC (target vs universe).
  Sector rate    how often take-privates have happened in the sector, smoothed.
  Feasibility    1 up to C$25B EV, falling to 0 at C$75B (no Canadian take-private has been
                 near that size).
Also writes an approximate backtest (past targets scored with their pre-deal numbers and
ranked against today's universe) to site/data/backtest.json.
"""
import numpy as np
import pandas as pd

from . import config, lbo, montecarlo, deal_analytics
from .common import DATA, market_series, write_json, clean

W_LBO, W_PROFILE, W_SECTOR = 0.45, 0.35, 0.20
FEAS_FULL, FEAS_ZERO = 25_000.0, 75_000.0   # C$ millions EV
BASE_GROWTH = 0.03
MC_GROWTH = BASE_GROWTH   # same growth assumption as the LBO math, so the site sliders reproduce it
LEASE_PRINCIPAL_RATE = 0.15
PENDING = {"CPX": "Take-private agreement announced (Apollo funds + CPP Investments)"}

FEATURES = {  # name: (universe column, deal column, label)
    "ev_ebitda": ("ev_ebitda", "ev_ebitda_std_undisturbed", "EV / EBITDA"),
    "fcf_yield": ("fcf_yield", "fcf_yield_undisturbed", "Free cash flow yield"),
    "net_leverage": ("net_leverage", "net_leverage", "Net debt / EBITDA"),
    "log_ev": ("log_ev_cad", "log_ev_cad", "Size (log EV, C$)"),
    "ebitda_margin": ("ebitda_margin", "ebitda_margin", "EBITDA margin"),
    "capex_to_ebitda": ("capex_to_ebitda", "capex_to_ebitda", "Capex / EBITDA"),
    "vs_52w_high": ("drawdown_52w", "vs_52w_high", "Price vs 52-week high"),
    "dual_class": ("dual_class", "dual_class_flag", "Dual-class shares"),
}
MIN_TARGETS = 4
SHRINK = 10


def norm_sector(s):
    return {"Healthcare": "Health Care"}.get(s, s) if isinstance(s, str) else s


def auc(targets, universe):
    """P(random target value > random universe value), ties count half (Mann-Whitney)."""
    t, u = np.asarray(targets, float), np.asarray(universe, float)
    t, u = t[~np.isnan(t)], u[~np.isnan(u)]
    if len(t) == 0 or len(u) == 0:
        return np.nan
    gt = (t[:, None] > u[None, :]).mean()
    eq = (t[:, None] == u[None, :]).mean()
    return float(gt + 0.5 * eq)


def pct_rank(values, ref):
    """Percentile of each value within the reference distribution (0..1)."""
    ref = np.sort(np.asarray(ref, float)[~np.isnan(np.asarray(ref, float))])
    v = np.asarray(values, float)
    out = (np.searchsorted(ref, v, side="left") + np.searchsorted(ref, v, side="right")) / (2.0 * len(ref))
    return np.where(np.isnan(v), np.nan, out)


def credit_now():
    hy, oas = market_series("hy_yield"), market_series("hy_oas")
    kd, o = float(hy.iloc[-1]), float(oas.iloc[-1])
    regime = "tight" if o > config.HY_TIGHT_ABOVE else "easy" if o < config.HY_EASY_BELOW else "normal"
    return dict(as_of=str(hy.index[-1].date()), hy_yield=kd, hy_oas=o, regime=regime,
                cost_of_debt=kd + config.CREDIT_REGIMES[regime]["spread_adj"],
                hy_oas_1y=[[str(d.date()), float(v)] for d, v in oas.iloc[-260:].items()][::5])


def prepare_universe():
    u = pd.read_csv(DATA / "universe.csv")
    fx = market_series("fx_usdcad")
    fx_last = float(fx.iloc[-1])
    u["gics_sector"] = u["gics_sector"].map(norm_sector)
    u["fx_to_cad"] = np.where(u["fin_currency"] == "USD", fx_last, 1.0)
    u["ev_cad_m"] = u["ev_m"] * u["fx_to_cad"]
    u["log_ev_cad"] = np.log(u["ev_cad_m"].where(u["ev_cad_m"] > 0))
    u["dual_class"] = u["ticker"].astype(str).str.contains(r"\.[A-Z]$").astype(float)
    u["est_lease_principal_m"] = (u["lease_liabilities_m"].fillna(0) * LEASE_PRINCIPAL_RATE)
    return u, fx_last


def prepare_deals():
    e, summary = deal_analytics.run(write=False)
    e["gics_sector"] = e["gics_sector"].map(norm_sector)
    fx = market_series("fx_usdcad")
    to_cad = e.apply(lambda r: (deal_analytics.asof(fx, r["snapshot_date"]) or np.nan)
                     if r["fin_currency"] == "USD/CAD" or r["fin_currency"] == "USD" else 1.0, axis=1)
    e["ev_cad_m"] = e["ev_undisturbed_calc_m"] * to_cad
    e["log_ev_cad"] = np.log(e["ev_cad_m"].where(e["ev_cad_m"] > 0))
    e["ebitda_margin"] = e["ebitda_m"] / e["revenue_m"]
    e["dual_class_flag"] = (e["dual_class"] == "Y").astype(float)
    arm = e[~e["controlling_holder"]]
    return e, arm, summary


def eligible_buyers(industry, sector, asset_vol):
    infra = industry in config.INFRA_INDUSTRIES or sector == "Utilities"
    pension = infra or (asset_vol is not None and not np.isnan(asset_vol) and asset_vol <= config.PENSION_MAX_ASSET_VOL)
    return [a for a, ok in (("PE", True), ("Pension", pension), ("Infrastructure", infra)) if ok]


def lbo_block(co, kd, regime, typical_price, buyers=("PE", "Pension", "Infrastructure")):
    out = {}
    for a in buyers:
        b = lbo.Buyer.from_archetype(a, regime=regime)
        mp = lbo.max_price(co, b, kd)
        rg = lbo.required_growth(co, b, typical_price, kd)
        out[a] = dict(max_price=mp, headroom=(mp / co.price - 1) if mp else None,
                      required_growth=rg, irr_at_typical=lbo.irr_at_price(co, b, typical_price, kd),
                      hurdle=b.hurdle, max_lev=b.max_lev)
    return out


def profile_weights(arm, u, exclude_id=None):
    w = {}
    pool = arm if exclude_id is None else arm[arm["deal_id"] != exclude_id]
    for f, (ucol, dcol, label) in FEATURES.items():
        t = pool[dcol].dropna()
        a = auc(t, u.loc[u["in_model"], ucol])
        n = int(t.size)
        # shrink toward "no signal" when few targets have the feature: n / (n + SHRINK)
        strength = abs(a - 0.5) * 2 * n / (n + SHRINK) if n >= MIN_TARGETS and not np.isnan(a) else 0.0
        w[f] = dict(label=label, auc=a, n_targets=n, direction=(1 if a >= 0.5 else -1) if not np.isnan(a) else 0,
                    strength=strength, target_median=float(t.median()) if n else None,
                    universe_median=float(u.loc[u["in_model"], ucol].median()))
    tot = sum(v["strength"] for v in w.values())
    for v in w.values():
        v["weight"] = v["strength"] / tot if tot > 0 else 0.0
    return w


def profile_score(rowvals, u_ref, weights):
    s, wsum = 0.0, 0.0
    for f, v in weights.items():
        if v["weight"] <= 0:
            continue
        ucol = FEATURES[f][0]
        x = rowvals.get(f)
        if x is None or (isinstance(x, float) and np.isnan(x)):
            continue
        p = float(pct_rank([x], u_ref[ucol])[0])
        s += v["weight"] * (p if v["direction"] > 0 else 1 - p)
        wsum += v["weight"]
    return s / wsum if wsum > 0 else np.nan


def sector_lift(arm, u, exclude_id=None):
    pool = arm if exclude_id is None else arm[arm["deal_id"] != exclude_id]
    m = u[u["in_model"]]
    sectors = sorted(set(m["gics_sector"].dropna()))
    K, nd, nu = len(sectors), len(pool), len(m)
    out = {}
    for s in sectors:
        d = int((pool["gics_sector"] == s).sum())
        n = int((m["gics_sector"] == s).sum())
        out[s] = dict(deals=d, universe=n, lift=((d + 1) / (nd + K)) / (n / nu))
    return out


def feasibility(ev_cad):
    if ev_cad is None or np.isnan(ev_cad) or ev_cad <= FEAS_FULL:
        return 1.0
    if ev_cad >= FEAS_ZERO:
        return 0.0
    return float(1 - (np.log(ev_cad) - np.log(FEAS_FULL)) / (np.log(FEAS_ZERO) - np.log(FEAS_FULL)))


def run():
    credit = credit_now()
    kd, regime = credit["cost_of_debt"], credit["regime"]
    u, fx_last = prepare_universe()
    e, arm, dsum = prepare_deals()
    med_prem = float(arm["premium"].median())
    req_bench = {k: v.get("median") for k, v in dsum["required_growth_std_by_archetype"].items()}
    weights = profile_weights(arm, u)
    lifts = sector_lift(arm, u)

    rows = []
    m = u[u["in_model"]].copy()
    for _, r in m.iterrows():
        rec = dict(ticker=r["ticker"], name=r["company"] if isinstance(r["company"], str) else r["name"],
                   sector=r["gics_sector"], industry=r.get("gics_industry"), price=r["price"],
                   price_currency=r["price_currency"], fin_currency=r["fin_currency"], price_date=r["price_date"])
        for c in ["market_cap_m", "ev_m", "ev_cad_m", "ebitda_m", "revenue_m", "fcf_m", "fcf_basis", "ocf_m", "capex_m",
                  "debt_ex_leases_m", "lease_liabilities_m", "cash_m", "net_debt_m", "ev_ebitda", "net_leverage",
                  "fcf_yield", "ebitda_margin", "capex_to_ebitda", "drawdown_52w", "insider_pct", "analyst_count",
                  "vol_1y", "dual_class", "high_52w", "adv_value_m", "target_mean_price"]:
            rec[c] = r.get(c)
        reasons = []
        rec["data_flags"] = r.get("data_flags") if isinstance(r.get("data_flags"), str) else ""
        need = ["ebitda_m", "capex_m", "net_debt_m", "shares_m", "price_fin"]
        if r[need].isna().any():
            reasons.append("missing " + ", ".join(c for c in need if pd.isna(r[c])))
        if r["ticker"] in PENDING:
            reasons.append(PENDING[r["ticker"]])
        rec["feasibility"] = feasibility(r["ev_cad_m"])
        lift = lifts.get(r["gics_sector"], {}).get("lift", np.nan)
        rec["sector_lift"] = lift
        vals = {f: r[FEATURES[f][0]] for f in FEATURES}
        rec["profile_raw"] = profile_score(vals, m, weights)
        if not reasons:
            co = lbo.Company(ebitda=r["ebitda_m"], capex=r["capex_m"], net_debt=r["net_debt_m"], shares=r["shares_m"],
                             price=r["price_fin"], lease_principal=r["est_lease_principal_m"], growth=BASE_GROWTH)
            typical = co.price * (1 + med_prem)
            co.exit_cap = (typical * co.shares + co.net_debt) / co.ebitda
            rec["typical_offer_price_fin"] = typical
            rec["exit_cap"] = co.exit_cap
            asset_vol = montecarlo.asset_vol_from_equity(r["vol_1y"] if pd.notna(r["vol_1y"]) else 0.3,
                                                         r["market_cap_m"], r["net_debt_m"])
            rec["asset_vol"] = asset_vol
            rec["eligible_buyers"] = eligible_buyers(r["gics_industry"], r["gics_sector"], asset_vol)
            rec["lbo"] = lbo_block(co, kd, regime, typical)
            best = max(rec["eligible_buyers"], key=lambda a: rec["lbo"][a]["headroom"] if rec["lbo"][a]["headroom"] is not None else -9)
            rec["best_buyer"] = best
            sigma = float(np.clip(asset_vol, 0.05, 0.35))
            co.growth = MC_GROWTH
            b = lbo.Buyer.from_archetype(best, regime=regime)
            rec["mc"] = montecarlo.simulate(co, b, typical, kd, sigma=sigma, n=10_000)
            rec["sigma"] = sigma
            rg = rec["lbo"]["PE"]["required_growth"]
            rec["req_growth_pe"] = 0.60 if rg is None else rg
            rec["headroom_best"] = rec["lbo"][best]["headroom"]
        rec["excluded_reason"] = "; ".join(reasons)
        rec["price_fin"] = r["price_fin"]
        rec["shares_m"] = r["shares_m"]
        rec["lease_principal_est_m"] = r["est_lease_principal_m"]
        rec["profile_vals"] = {f: (None if pd.isna(r[FEATURES[f][0]]) else float(r[FEATURES[f][0]])) for f in FEATURES}
        rec["profile_pct"] = {f: (None if pd.isna(r[FEATURES[f][0]]) else float(pct_rank([r[FEATURES[f][0]]], m[FEATURES[f][0]])[0])) for f in FEATURES}
        rows.append(rec)

    df = pd.DataFrame(rows)
    ok = df["excluded_reason"] == ""
    df["p_breach"] = df["mc"].map(lambda d: d.get("p_breach") if isinstance(d, dict) else np.nan)
    lbo_pct = (pct_rank(-df["req_growth_pe"], -df.loc[ok, "req_growth_pe"]) +
               pct_rank(df["headroom_best"].fillna(-1), df.loc[ok, "headroom_best"].fillna(-1)) +
               pct_rank(-df["p_breach"], -df.loc[ok, "p_breach"])) / 3
    df["lbo_component"] = np.where(ok, lbo_pct, np.nan)
    df["profile_component"] = df["profile_raw"]
    df["sector_component"] = pct_rank(df["sector_lift"], df.loc[ok, "sector_lift"])
    comp = W_LBO * df["lbo_component"] + W_PROFILE * df["profile_component"].fillna(0.5) + \
        W_SECTOR * df["sector_component"].fillna(0.5)
    df["score"] = np.where(ok, 100 * df["feasibility"] * comp, np.nan)
    df["rank"] = df["score"].rank(ascending=False, method="min")
    df = df.sort_values(["score"], ascending=False, na_position="last")

    meta = dict(generated_at=pd.Timestamp.now(tz="America/Toronto").isoformat(timespec="minutes"), credit=credit, median_premium=med_prem, n_arm_deals=int(len(arm)),
                required_growth_benchmark=req_bench, weights=dict(lbo=W_LBO, profile=W_PROFILE, sector=W_SECTOR),
                profile_features=weights, sector_lifts=lifts, base_growth=BASE_GROWTH, mc_growth=MC_GROWTH,
                feasibility=dict(full=FEAS_FULL, zero=FEAS_ZERO), buyers=config.BUYERS,
                regimes=config.CREDIT_REGIMES, fx_usdcad=fx_last, n_universe=int(len(u)),
                n_in_model=int(len(m)), n_ranked=int(ok.sum()),
                excluded_counts=u["excluded_reason"].fillna("").value_counts().to_dict())
    write_json("radar.json", dict(meta=meta, companies=df.to_dict(orient="records")))
    bt = backtest(e, arm, u, m, df, ok)
    write_json("backtest.json", bt)
    return df, meta, bt


def backtest(e, arm, u, m, df, ok):
    """Approximate backtest: each past arm's-length target, scored with its own pre-deal numbers,
    cost of debt on its date and leave-one-out profile weights and sector rates, then ranked
    against today's universe scores. Approximation: the universe is today's, not the one at the time."""
    hy, baa = market_series("hy_yield"), market_series("baa_yield")
    oas = market_series("hy_oas")
    med_prem = float(arm["premium"].median())
    ref = df.loc[ok]
    out = []
    for _, r in arm.iterrows():
        rec = dict(deal_id=r["deal_id"], ticker=r["ticker"], company=r["company"], year=int(r["announce_date"].year))
        need = ["ebitda_m", "capex_m", "total_debt_m", "cash_m", "shares_out_m", "undisturbed_price"]
        if r[need].isna().any() or pd.isna(r["fx_to_fin"]) or r["ebitda_m"] <= 0:
            rec["status"] = "insufficient data"
            out.append(rec)
            continue
        kd, _ = deal_analytics.cost_of_debt_on(r["announce_date"], hy, baa)
        o = deal_analytics.asof(oas, r["announce_date"])
        regime = "normal" if o is None else ("tight" if o > config.HY_TIGHT_ABOVE else "easy" if o < config.HY_EASY_BELOW else "normal")
        kd += config.CREDIT_REGIMES[regime]["spread_adj"]
        price = r["undisturbed_price"] * r["fx_to_fin"]
        co = lbo.Company(ebitda=r["ebitda_m"], capex=r["capex_m"], net_debt=r["total_debt_m"] - r["cash_m"],
                         shares=r["shares_out_m"], price=price,
                         lease_principal=r["lease_principal_m"] if pd.notna(r["lease_principal_m"]) else 0.0, growth=BASE_GROWTH)
        co.exit_cap = (price * (1 + med_prem) * co.shares + co.net_debt) / co.ebitda
        blk = lbo_block(co, kd, regime, price * (1 + med_prem))
        elig = ["PE"] + (["Pension", "Infrastructure"] if r["gics_sector"] == "Utilities" else [])
        best = max(elig, key=lambda a: blk[a]["headroom"] if blk[a]["headroom"] is not None else -9)
        rg = blk["PE"]["required_growth"]
        rg = 0.60 if rg is None else rg
        co.growth = MC_GROWTH
        # Delisted names have no market data: use today's median de-levered volatility for the same sector,
        # the same estimator the live companies get, so the backtest is not flattered by a softer assumption.
        sec_vol = ref.loc[ref["sector"] == r["gics_sector"], "asset_vol"].median()
        sigma = float(np.clip(sec_vol if pd.notna(sec_vol) else ref["asset_vol"].median(), 0.05, 0.35))
        pb = montecarlo.simulate(co, lbo.Buyer.from_archetype(best, regime=regime), price * (1 + med_prem), kd, sigma=sigma)["p_breach"]
        lbo_c = (float(pct_rank([-rg], -ref["req_growth_pe"])[0]) +
                 float(pct_rank([blk[best]["headroom"] if blk[best]["headroom"] is not None else -1], ref["headroom_best"].fillna(-1))[0]) +
                 float(pct_rank([-pb], -ref["p_breach"])[0])) / 3
        w = profile_weights(arm, u, exclude_id=r["deal_id"])
        vals = {f: r[FEATURES[f][1]] for f in FEATURES}
        prof = profile_score(vals, m, w)
        lifts = sector_lift(arm, u, exclude_id=r["deal_id"])
        lift = lifts.get(r["gics_sector"], {}).get("lift", np.nan)
        sec = float(pct_rank([lift], ref["sector_lift"])[0]) if not np.isnan(lift) else 0.5
        feas = feasibility(r["ev_cad_m"])
        score = 100 * feas * (W_LBO * lbo_c + W_PROFILE * (0.5 if np.isnan(prof) else prof) + W_SECTOR * sec)
        pctile = float((ref["score"] < score).mean())
        cheap_pct = float((ref["ev_ebitda"] > r["ev_ebitda_std_undisturbed"]).mean()) if pd.notna(r["ev_ebitda_std_undisturbed"]) else np.nan
        rec.update(status="ok", score=score, percentile=pctile, lbo_component=lbo_c, profile_component=prof,
                   sector_component=sec, feasibility=feas, req_growth_pe=rg, regime=regime, cost_of_debt=kd,
                   cheapness_percentile=cheap_pct)
        out.append(rec)
    res = pd.DataFrame(out)
    okr = res[res["status"] == "ok"]
    summ = dict(n_scored=int(len(okr)), n_total=int(len(res)))
    if len(okr):
        summ.update(median_percentile=float(okr["percentile"].median()),
                    top_quintile_share=float((okr["percentile"] >= 0.8).mean()),
                    top_half_share=float((okr["percentile"] >= 0.5).mean()),
                    cheapest_rule_top_quintile_share=float((okr["cheapness_percentile"] >= 0.8).mean()),
                    cheapest_rule_median_percentile=float(okr["cheapness_percentile"].median()),
                    random_top_quintile_share=0.2)
    return dict(summary=summ, deals=res.to_dict(orient="records"))


if __name__ == "__main__":
    df, meta, bt = run()
    pd.set_option("display.width", 230)
    print("credit:", {k: meta["credit"][k] for k in ("as_of", "hy_yield", "hy_oas", "regime", "cost_of_debt")})
    print("median premium", round(meta["median_premium"], 3), "| ranked", meta["n_ranked"], "of", meta["n_in_model"])
    print("\nprofile features:")
    for f, v in meta["profile_features"].items():
        print(f"  {v['label']:26s} AUC={v['auc']:.2f} n={v['n_targets']:2d} weight={v['weight']:.2f} target med={v['target_median']} univ med={v['universe_median']:.3f}")
    cols = ["rank", "ticker", "name", "sector", "score", "lbo_component", "profile_component", "sector_component",
            "feasibility", "req_growth_pe", "headroom_best", "p_breach", "best_buyer", "ev_ebitda", "net_leverage"]
    print(df[cols].head(25).round(3).to_string(index=False))
    print("\nexcluded:", df[df.excluded_reason != ""][["ticker", "excluded_reason"]].to_string(index=False))
    print("\nbacktest:", {k: round(v, 3) if isinstance(v, float) else v for k, v in bt["summary"].items()})
    for d in bt["deals"]:
        if d["status"] == "ok":
            print(f"  {d['ticker']:6s} {d['year']} score={d['score']:.1f} pctile={d['percentile']:.2f} lbo={d['lbo_component']:.2f} prof={d['profile_component']:.2f} sec={d['sector_component']:.2f} cheap_pct={d['cheapness_percentile']:.2f}")
