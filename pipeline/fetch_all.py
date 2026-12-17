"""Pull every live input the radar needs. Run on a computer with internet:

    python3 -m pipeline.fetch_all

Writes (all under data/):
  universe_constituents.csv   S&P/TSX Composite members (from Wikipedia)
  raw/yf/<TICKER>.json        cached Yahoo Finance pulls (re-used for 3 days)
  universe.csv                one standardized row per company
  market/*.csv                credit spreads, yields, FX and policy rate
Safe to re-run: cached tickers are skipped, failures are listed at the end.
"""
import io, json, ssl, sys, time, datetime as dt, urllib.request
import numpy as np
import pandas as pd

from .common import DATA, MKT

RAW = DATA / "raw" / "yf"
UA = {"User-Agent": "Mozilla/5.0 (takeprivate-radar research project)"}

try:  # python.org builds on macOS ship without root certificates; use certifi's bundle
    import certifi
    SSL_CTX = ssl.create_default_context(cafile=certifi.where())
except ImportError:
    SSL_CTX = ssl.create_default_context()
INFO_KEYS = ["shortName", "longName", "sector", "industry", "currency", "financialCurrency", "marketCap",
             "enterpriseValue", "sharesOutstanding", "currentPrice", "regularMarketPrice", "fiftyTwoWeekHigh",
             "heldPercentInsiders", "heldPercentInstitutions", "numberOfAnalystOpinions", "beta",
             "ebitda", "totalDebt", "totalCash", "freeCashflow", "operatingCashflow", "totalRevenue",
             "revenueGrowth", "ebitdaMargins", "recommendationMean", "targetMeanPrice", "dividendYield"]


def http_get(url, tries=3):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40, context=SSL_CTX) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(2 * (i + 1))


# ---------------------------------------------------------------- market data
def fetch_fred(series, fname):
    df = pd.read_csv(io.BytesIO(http_get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}")))
    df.columns = ["date", "value"]
    df["value"] = pd.to_numeric(df["value"], errors="coerce") / 100.0   # percent -> decimal
    df = df.dropna()
    df.to_csv(MKT / fname, index=False)
    return df


def fetch_boc(series, fname, start="2015-01-01", pct=False):
    obs = json.loads(http_get(f"https://www.bankofcanada.ca/valet/observations/{series}/json?start_date={start}"))["observations"]
    rows = [(o["d"], float(o[series]["v"])) for o in obs if o.get(series, {}).get("v") not in (None, "")]
    df = pd.DataFrame(rows, columns=["date", "value"])
    if pct:
        df["value"] /= 100.0
    df.to_csv(MKT / fname, index=False)
    return df


def fetch_market():
    MKT.mkdir(parents=True, exist_ok=True)
    jobs = [
        ("hy_yield", lambda: fetch_fred("BAMLH0A0HYM2EY", "hy_yield.csv")),   # ICE BofA US High Yield effective yield
        ("hy_oas", lambda: fetch_fred("BAMLH0A0HYM2", "hy_oas.csv")),         # ICE BofA US High Yield OAS
        ("baa_yield", lambda: fetch_fred("DBAA", "baa_yield.csv")),           # Moody's Baa corporate yield (long history fallback)
        ("fx_usdcad", lambda: fetch_boc("FXUSDCAD", "fx_usdcad.csv")),         # CAD per USD
        ("boc_overnight", lambda: fetch_boc("V39079", "boc_overnight.csv", pct=True)),
    ]
    for name, job in jobs:
        try:
            df = job()
            print(f"  market  {name:14s} {len(df):6d} rows  {df['date'].iloc[0]} -> {df['date'].iloc[-1]}  last={df['value'].iloc[-1]:.4f}")
        except Exception as e:
            print(f"  market  {name:14s} FAILED: {e}")


# ---------------------------------------------------------------- universe
def yahoo_symbol(t):
    t = str(t).strip().upper().replace("TSX:", "").strip().replace(".", "-")
    return t if t.endswith("-TO") else f"{t}.TO"


def fetch_constituents():
    html = http_get("https://en.wikipedia.org/wiki/S%26P/TSX_Composite_Index").decode("utf-8")
    best = None
    for t in pd.read_html(io.StringIO(html)):
        cols = {str(c).strip().lower(): c for c in t.columns}
        key = next((cols[c] for c in cols if "ticker" in c or "symbol" in c), None)
        if key is not None and len(t) > 150:
            best = t.rename(columns={key: "ticker"})
            break
    if best is None:
        raise RuntimeError("Could not find the constituents table on Wikipedia")
    ren = {}
    for c in best.columns:
        lc = str(c).strip().lower()
        if lc in ("company", "name", "constituent"): ren[c] = "company"
        elif "sector" in lc: ren[c] = "gics_sector"
        elif "industry" in lc: ren[c] = "gics_industry"
    best = best.rename(columns=ren)
    keep = [c for c in ["ticker", "company", "gics_sector", "gics_industry"] if c in best.columns]
    best = best[keep].copy()
    best["yahoo"] = best["ticker"].map(yahoo_symbol)
    best.to_csv(DATA / "universe_constituents.csv", index=False)
    return best


def frame_to_dict(df, ncols=2):
    if df is None or getattr(df, "empty", True):
        return {}
    df = df.iloc[:, :ncols]
    out = {}
    for item, row in df.iterrows():
        out[str(item)] = {str(pd.Timestamp(c).date()): (None if pd.isna(v) else float(v)) for c, v in row.items()}
    return out


def pull_ticker(yt, yf):
    cache = RAW / f"{yt}.json"
    if cache.exists() and time.time() - cache.stat().st_mtime < 3 * 86400:
        return json.loads(cache.read_text())
    tk = yf.Ticker(yt)
    info = tk.info or {}
    rec = dict(yahoo=yt, pulled=dt.date.today().isoformat(),
               info={k: info.get(k) for k in INFO_KEYS},
               income=frame_to_dict(tk.income_stmt), cashflow=frame_to_dict(tk.cashflow),
               balance=frame_to_dict(tk.balance_sheet))
    h = tk.history(period="1y", auto_adjust=False)
    if not h.empty:
        c = h["Close"].dropna()
        r = np.log(c).diff().dropna()
        rec["px"] = dict(last=float(c.iloc[-1]), last_date=str(c.index[-1].date()), high_52w=float(h["High"].max()),
                         low_52w=float(h["Low"].min()), vol_1y=float(r.std() * np.sqrt(252)),
                         ret_1y=float(c.iloc[-1] / c.iloc[0] - 1), n_days=int(len(c)),
                         adv_value_m=float((h["Close"] * h["Volume"]).tail(60).mean() / 1e6))
    cache.write_text(json.dumps(rec))
    time.sleep(0.35)
    return rec


def fetch_universe():
    import yfinance as yf
    RAW.mkdir(parents=True, exist_ok=True)
    cons = fetch_constituents()
    extra = DATA / "extra_tickers.csv"   # optional: small caps outside the Composite
    if extra.exists():
        ex = pd.read_csv(extra)
        ex["yahoo"] = ex["ticker"].map(yahoo_symbol)
        cons = pd.concat([cons, ex], ignore_index=True).drop_duplicates("yahoo")
    print(f"  universe: {len(cons)} tickers")
    failed = []
    for i, yt in enumerate(cons["yahoo"], 1):
        try:
            pull_ticker(yt, yf)
        except Exception as e:
            failed.append((yt, str(e)[:80]))
        if i % 25 == 0:
            print(f"    {i}/{len(cons)} pulled")
    print(f"  universe pulled; {len(failed)} failures")
    for yt, e in failed:
        print(f"    FAILED {yt}: {e}")
    return cons


def main():
    print("Fetching market data (FRED, Bank of Canada)...")
    fetch_market()
    print("Fetching universe (Wikipedia + Yahoo Finance) - takes ~3-5 minutes...")
    fetch_universe()
    from . import universe
    df = universe.build()
    print(f"Built data/universe.csv: {len(df)} companies, {int(df['in_model'].sum())} in the model universe")
    print("\nDone. Tell Claude: pulled")


if __name__ == "__main__":
    sys.exit(main())
