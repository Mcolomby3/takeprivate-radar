# TakePrivate Radar

**Live site: https://takeprivate-radar.vercel.app**

Which TSX-listed companies could a private equity, pension or infrastructure fund take private, and at what price?

The radar scores every non-financial company in the S&P/TSX Composite on the same buyout math financial buyers use, and checks the method against a hand-built database of Canadian take-privates from 2017 to 2026.

## What's on the site

- **Radar and ranking**: every ranked company scored 0 to 100, with the EBITDA growth a PE buyer would need at a typical premium, how far above today's price the best-fit buyer could go, and how often the debt breaks a covenant in a Monte Carlo simulation.
- **Company pages**: a live LBO you can change (buyer type, premium, growth, credit conditions, exit multiple), a 10,000-path Monte Carlo of the equity IRR, and a comparison with past targets.
- **Deal database**: 31 Canadian take-privates (including one called off before the vote and one pending) with terms from the deal documents and the target's last annual report before the news broke.
- **Findings**: what the deals show, including the growth buyers had to underwrite, reported vs adjusted EBITDA multiples, premiums, pre-signing run-ups and an approximate backtest.
- **Method**: every assumption, data rule and limitation.

## Findings (as of December 2026)

- At the prices they paid, PE buyers needed EBITDA to grow a median **14.8% a year** (12 deals) to earn 20%, under a plain LBO with margins held flat and an exit at the multiple paid. Infrastructure and pension buyers, with lower hurdles and longer holds, needed far less.
- Buyers paid a median **13.8x** EBITDA built from the financial statements, but **13.0x** on the companies' own adjusted EBITDA.
- Median premium to the unaffected price: **36%**.
- Approximate backtest: past targets, scored with their pre-deal numbers, rank at a median **80th percentile** of today's universe; ranking by cheapest EV/EBITDA puts them at the 52nd. 47% land in the top fifth, against 20% by chance. Small sample (17 deals) and not point-in-time; see the Method page.

## How it works

```
pipeline/fetch_all.py       pulls the TSX Composite list, Yahoo Finance statements and prices,
                            ICE BofA high-yield yields and spreads and Moody's Baa (FRED),
                            USD/CAD and the overnight rate (Bank of Canada)
pipeline/universe.py        standardizes every company: EBITDA = operating profit + D&A,
                            debt excludes leases, data-quality checks
pipeline/deal_analytics.py  premiums, leakage, multiples, implied IRRs and the reverse LBO
                            (growth a buyer had to believe) for every deal
pipeline/lbo.py             the LBO engine: debt capacity, cash sweep, taxes, max price,
                            required growth
pipeline/montecarlo.py      persistent-shock EBITDA paths, IRR distribution, covenant breaches
pipeline/score.py           the radar score, buyer eligibility, approximate backtest
site/                       static website; site/js/lbo.js is a line-for-line port of the
                            Python engine so the sliders match the precomputed numbers
tests/                      engine tests and a Python-vs-JavaScript parity test
data/deals.csv              the deal database (sources in every row)
data/deal_financials.csv    pre-deal financials for each target
notes.md                    research design, hypotheses and data rules
```

## Run it

```
pip3 install -r requirements.txt
python3 -m pipeline.fetch_all     # live data (needs internet)
python3 -m pipeline.build         # rebuild site/data/*.json
python3 -m tests.test_lbo && node tests/parity.mjs
cd site && python3 -m http.server # open http://localhost:8000
```

## Limits

Public data only. The model can't see private approaches, founder intentions, regulatory limits such as foreign-ownership rules, or a buyer's operating plan, which is why it reports the growth a buyer would need rather than a single price. A high score is a model output, not a prediction that a deal will happen, and nothing here is investment advice.

Built by [Max Colomby](https://www.linkedin.com/in/max-colomby-993001381).
