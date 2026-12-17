"""Shared paths, loaders and helpers."""
import json, math
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
MKT = DATA / "market"
SITE_DATA = ROOT / "site" / "data"

NUM_DEAL = ["offer_price", "undisturbed_price", "pre_announce_close", "premium_pct", "equity_value_m",
            "enterprise_value_m", "ev_ebitda_paid", "buyer_prior_stake_pct"]
NUM_FIN = ["revenue_m", "ebitda_m", "adj_ebitda_m", "operating_cash_flow_m", "capex_m", "lease_principal_m",
           "fcf_m", "total_debt_m", "lease_liabilities_m", "cash_m", "shares_out_m", "share_price_snapshot",
           "price_52w_high", "insider_pct", "analyst_count"]


def load_deals():
    d = pd.read_csv(DATA / "deals.csv", dtype=str, keep_default_na=False)
    f = pd.read_csv(DATA / "deal_financials.csv", dtype=str, keep_default_na=False)
    f = f.drop(columns=["ticker"]).rename(columns={"source_url": "fin_source_url", "currency": "fin_currency"})
    df = d.merge(f, on="deal_id", how="left")
    for c in NUM_DEAL + NUM_FIN:
        if c in df:
            df[c] = pd.to_numeric(df[c].replace("", None), errors="coerce")
    for c in ["announce_date", "close_date", "snapshot_date", "fiscal_period_end", "filing_date"]:
        df[c] = pd.to_datetime(df[c].replace("", None), errors="coerce")
    return df


def market_series(name):
    """Load a fetched market series (date,value); None if not fetched yet."""
    p = MKT / f"{name}.csv"
    if not p.exists():
        return None
    s = pd.read_csv(p, parse_dates=["date"]).set_index("date")["value"].sort_index()
    return s


def asof(series, date):
    if series is None or pd.isna(date):
        return None
    s = series.loc[:date]
    return None if s.empty else float(s.iloc[-1])


def clean(o):
    """Make an object JSON-safe (NaN/inf -> None, numpy -> python)."""
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if o is pd.NaT or o is None:
        return None
    if isinstance(o, pd.Timestamp):
        return o.date().isoformat()
    if hasattr(o, "item"):
        o = o.item()
    if isinstance(o, float) and (math.isnan(o) or math.isinf(o)):
        return None
    if isinstance(o, pd.Timestamp):
        return None if pd.isna(o) else o.date().isoformat()
    return o


def write_json(name, obj):
    SITE_DATA.mkdir(parents=True, exist_ok=True)
    (SITE_DATA / name).write_text(json.dumps(clean(obj), separators=(",", ":"), ensure_ascii=False))
