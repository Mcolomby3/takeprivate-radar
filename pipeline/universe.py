"""Turn cached Yahoo Finance pulls into one standardized row per company.

Uses the same data rules as the deal database (notes.md):
  EBITDA = operating income + depreciation & amortization (latest annual)
  FCF    = operating cash flow - capex - lease principal (if disclosed)
  Debt excludes leases; cash excludes short-term investments.
Prices quoted in CAD for USD reporters are converted with the latest BoC rate.
"""
import json
import numpy as np
import pandas as pd

from .common import DATA, market_series

EXCLUDE_SECTORS = {"Financials", "Real Estate"}
YF_TO_GICS = {"Basic Materials": "Materials", "Consumer Cyclical": "Consumer Discretionary",
              "Consumer Defensive": "Consumer Staples", "Healthcare": "Health Care", "Technology": "Information Technology",
              "Financial Services": "Financials", "Communication Services": "Communication Services",
              "Energy": "Energy", "Industrials": "Industrials", "Utilities": "Utilities", "Real Estate": "Real Estate"}
EBITDA_CHECK_GAP = 0.5      # flag if statement EBITDA differs from Yahoo trailing EBITDA by more than 50%
STALE_DAYS = 10


def latest(stmt, *names):
    for n in names:
        if n in stmt:
            vals = [v for _, v in sorted(stmt[n].items(), reverse=True) if v is not None]
            if vals:
                return vals[0], n
    return None, None


def first_key_containing(stmt, *words):
    for k in stmt:
        lk = k.lower()
        if all(w in lk for w in words):
            v, _ = latest(stmt, k)
            if v is not None:
                return v, k
    return None, None


def standardize(rec, fx_usdcad):
    info, inc, cf, bs = rec["info"], rec.get("income", {}), rec.get("cashflow", {}), rec.get("balance", {})
    px = rec.get("px", {})
    op_inc, _ = latest(inc, "Operating Income", "EBIT")
    da, _ = latest(cf, "Depreciation And Amortization", "Depreciation Amortization Depletion")
    if da is None:
        da, _ = latest(inc, "Reconciled Depreciation")
    ebitda = op_inc + da if op_inc is not None and da is not None else None
    revenue, _ = latest(inc, "Total Revenue", "Operating Revenue")
    ocf, _ = latest(cf, "Operating Cash Flow", "Cash Flow From Continuing Operating Activities")
    capex, _ = latest(cf, "Capital Expenditure")
    capex = -capex if capex is not None and capex < 0 else capex
    lease_pr, lease_key = first_key_containing(cf, "lease", "payment")
    lease_pr = abs(lease_pr) if lease_pr is not None else None
    total_debt_tmp, _ = latest(bs, "Total Debt")
    leases_tmp, _ = latest(bs, "Capital Lease Obligations")
    fcf, fcf_basis = None, None
    if ocf is not None and capex is not None:
        if lease_pr is not None:
            fcf, fcf_basis = ocf - capex - lease_pr, "reported lease principal"
        elif not leases_tmp:
            fcf, fcf_basis = ocf - capex, "no leases reported"
        else:
            # IFRS 16 puts lease principal in financing, so OCF - capex overstates FCF.
            # Estimate annual principal at 15% of the lease liability (flagged on the site).
            fcf, fcf_basis = ocf - capex - 0.15 * leases_tmp, "estimated lease principal"
    total_debt, _ = latest(bs, "Total Debt")
    leases, _ = latest(bs, "Capital Lease Obligations")
    if leases is None:
        a, _ = latest(bs, "Long Term Capital Lease Obligation")
        b, _ = latest(bs, "Current Capital Lease Obligation")
        leases = (a or 0) + (b or 0) if (a is not None or b is not None) else None
    flags = []
    debt = total_debt - (leases or 0.0) if total_debt is not None else None
    if debt is None and not any(k in bs for k in ("Total Debt", "Long Term Debt", "Current Debt")):
        debt, _ = 0.0, flags.append("no debt reported (taken as zero)")
    cash, _ = latest(bs, "Cash And Cash Equivalents", "Cash Financial")
    if cash is None:
        cash, k = latest(bs, "Cash Cash Equivalents And Short Term Investments")
        if cash is not None:
            flags.append("cash includes short-term investments")
        elif "Cash And Cash Equivalents" in bs or "Cash Cash Equivalents And Short Term Investments" in bs:
            cash = 0.0
            flags.append("cash not reported (taken as zero)")

    price_ccy, fin_ccy = info.get("currency") or "CAD", info.get("financialCurrency") or "CAD"
    price = px.get("last") or info.get("currentPrice") or info.get("regularMarketPrice")
    mcap = info.get("marketCap")
    conv = 1.0
    if price_ccy == "CAD" and fin_ccy == "USD" and fx_usdcad:
        conv = 1.0 / fx_usdcad
    elif price_ccy == "USD" and fin_ccy == "CAD" and fx_usdcad:
        conv = fx_usdcad
    m = 1e6
    shares_bs, _ = latest(bs, "Ordinary Shares Number", "Share Issued")
    if not mcap and price and shares_bs:
        mcap = shares_bs * price
        flags.append("market cap from balance-sheet share count")
    elif mcap and price and shares_bs and shares_bs > 1.2 * mcap / price:
        mcap = shares_bs * price
        flags.append("market cap rebuilt from balance-sheet share count (all classes)")
    row = dict(
        yahoo=rec["yahoo"], name=info.get("longName") or info.get("shortName"),
        yf_sector=info.get("sector"), yf_industry=info.get("industry"),
        price_currency=price_ccy, fin_currency=fin_ccy, price=price, price_fin=(price * conv if price else None),
        market_cap_m=(mcap * conv / m if mcap else None),
        shares_m=(mcap / price / m if mcap and price else (info.get("sharesOutstanding") or 0) / m or None),
        revenue_m=revenue / m if revenue is not None else None,
        operating_income_m=op_inc / m if op_inc is not None else None,
        da_m=da / m if da is not None else None,
        ebitda_m=ebitda / m if ebitda is not None else None,
        yf_ebitda_m=(info.get("ebitda") or np.nan) / m,
        ocf_m=ocf / m if ocf is not None else None,
        capex_m=capex / m if capex is not None else None,
        lease_principal_m=lease_pr / m if lease_pr is not None else None,
        lease_principal_field=lease_key,
        fcf_m=fcf / m if fcf is not None else None, fcf_basis=fcf_basis,
        debt_ex_leases_m=debt / m if debt is not None else None,
        lease_liabilities_m=leases / m if leases is not None else None,
        cash_m=cash / m if cash is not None else None,
        insider_pct=(info.get("heldPercentInsiders") or np.nan) * 100,
        institution_pct=(info.get("heldPercentInstitutions") or np.nan) * 100,
        analyst_count=info.get("numberOfAnalystOpinions"),
        high_52w=px.get("high_52w") or info.get("fiftyTwoWeekHigh"),
        vol_1y=px.get("vol_1y"), ret_1y=px.get("ret_1y"), adv_value_m=px.get("adv_value_m"),
        dividend_yield=info.get("dividendYield"), revenue_growth=info.get("revenueGrowth"),
        target_mean_price=info.get("targetMeanPrice"), price_date=px.get("last_date"), pulled=rec.get("pulled"),
        data_flags="; ".join(flags),
    )
    r = row
    if r["market_cap_m"] is not None and r["debt_ex_leases_m"] is not None and r["cash_m"] is not None:
        r["net_debt_m"] = r["debt_ex_leases_m"] - r["cash_m"]
        r["ev_m"] = r["market_cap_m"] + r["net_debt_m"]
    else:
        r["net_debt_m"] = r["ev_m"] = None
    e = r["ebitda_m"]
    r["ev_ebitda"] = r["ev_m"] / e if r["ev_m"] is not None and e and e > 0 else None
    r["net_leverage"] = r["net_debt_m"] / e if r["net_debt_m"] is not None and e and e > 0 else None
    r["fcf_yield"] = r["fcf_m"] / r["market_cap_m"] if r["fcf_m"] is not None and r["market_cap_m"] else None
    r["ebitda_margin"] = e / r["revenue_m"] if e is not None and r["revenue_m"] else None
    r["capex_to_ebitda"] = r["capex_m"] / e if r["capex_m"] is not None and e and e > 0 else None
    r["drawdown_52w"] = r["price"] / r["high_52w"] - 1 if r["price"] and r["high_52w"] else None
    return r


def build():
    fx = market_series("fx_usdcad")
    fx_last = float(fx.iloc[-1]) if fx is not None else None
    cons = pd.read_csv(DATA / "universe_constituents.csv")
    rows = []
    for _, c in cons.iterrows():
        p = DATA / "raw" / "yf" / f"{c['yahoo']}.json"
        if not p.exists():
            continue
        r = standardize(json.loads(p.read_text()), fx_last)
        yf_gics = YF_TO_GICS.get(r.get("yf_sector"))
        r.update(ticker=c["ticker"], company=r.get("name") or c.get("company"),
                 gics_sector=yf_gics or c.get("gics_sector"), gics_industry=r.get("yf_industry") or c.get("gics_industry"),
                 wiki_name=c.get("company"), wiki_sector=c.get("gics_sector"))
        rows.append(r)
    df = pd.DataFrame(rows)
    sector = df["gics_sector"]
    last = pd.to_datetime(df["price_date"]).max()
    stale = (last - pd.to_datetime(df["price_date"])).dt.days > STALE_DAYS
    gap = (df["ebitda_m"] / df["yf_ebitda_m"] - 1).abs()
    bad_ebitda = (df["yf_ebitda_m"] > 0) & (gap > EBITDA_CHECK_GAP)
    df["excluded_reason"] = np.select(
        [sector.isin(EXCLUDE_SECTORS), stale, df["ebitda_m"].isna(), df["ebitda_m"] <= 0, bad_ebitda],
        ["Financial or real estate", "No recent trading (likely acquired or delisted)", "No EBITDA data",
         "Negative EBITDA", "Data check: statement EBITDA differs >50% from trailing EBITDA (business changed since last annual report?)"],
        default="")
    df["in_model"] = df["excluded_reason"] == ""
    df.to_csv(DATA / "universe.csv", index=False)
    return df


if __name__ == "__main__":
    d = build()
    print(len(d), "rows;", int(d["in_model"].sum()), "in model")
