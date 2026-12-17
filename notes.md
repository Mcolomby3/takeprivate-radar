# Take-Private Radar — Research Design & Hypotheses

## Goal
Estimate the probability that each TSX-listed company is taken private by a
financial buyer within the next 12 months, and how much a buyer could afford
to pay. Test whether the model would have predicted real deals it never saw.

## What counts as a take-private
- A publicly announced deal where a financial buyer acquires the whole company
  and delists it.
- Financial buyers: private equity firms, Canadian pension funds,
  infrastructure funds, and alternative asset managers.
- Not included: acquisitions by operating companies (strategic buyers). They
  pay for synergies, not cash-flow-and-debt math, so they follow different logic.
- Date of record = announcement date, not closing date.

## Universe
- Companies listed on the TSX (not TSX Venture).
- Excluded:
  - Banks, insurers, asset managers: their balance sheets ARE the business,
    so EBITDA and leverage ratios don't mean the same thing.
  - REITs: often taken private, but valued on asset value, not cash flow.
    Separate model later.
  - Companies with negative EBITDA: no capacity to carry buyout debt.

## Core logic
A buyout is mostly funded with borrowed money that the company's own cash
flow must repay within about five years. The buyer earns its return from
three sources: paying down debt, growing EBITDA, and selling at a higher
multiple. Every hypothesis below follows from what makes those three
things easier or harder.

## Hypotheses

### 1. Free cash flow yield (FCF ÷ EV)
- Expect: higher → more likely
- Why: more cash per dollar of price means faster debt paydown.
- Measure: trailing 12-month FCF. Under IFRS 16, subtract lease principal
  payments so FCF isn't overstated for lease-heavy companies.

### 2. Net debt ÷ EBITDA
- Expect: lower → more likely
- Why: lenders cap total debt at several times EBITDA. Existing debt uses
  up capacity the buyer needs for its own financing.
- Measure: include lease liabilities in debt, consistently for every company.

### 3. EV/EBITDA relative to sector
- Expect: lower → more likely
- Why: a cheap entry multiple makes target returns reachable and leaves
  room to sell at a higher multiple.
- Measure: company multiple ÷ sector median, so cheap sectors don't
  dominate the ranking.

### 4. Margin stability
- Expect: more stable → more likely
- Why: lenders lend against predictable profits. Volatile margins mean
  lower debt capacity and higher risk of breaking debt limits.
- Measure: standard deviation of EBITDA margin over 5 years.

### 5. Size (EV)
- Expect: inverted U, peaking around $250M–$5B
- Why: too small isn't worth a fund's time and fees; too large needs an
  equity cheque only a few buyers can write.
- Measure: log of EV, plus a squared term to capture the curve.

### 6. Drawdown from 52-week high
- Expect: bigger drawdown → more likely
- Why: the board and shareholders accept a premium more easily when the
  stock has fallen, and the buyer's entry price is lower.

### 7. Insider / founder / family ownership
- Expect: non-linear
- Why: a significant owner can make a deal easier (a partner who rolls
  their stake into the new company) or block it entirely if they won't
  sell. Canadian deals usually need about two-thirds of votes cast, and
  minority-approval rules can apply when insiders roll over.
- Measure: insider % from the latest management information circular;
  flag dual-class share structures separately.

### 8. Capital intensity (capex ÷ revenue)
- Expect: lower → more likely
- Why: less spending to stay in business means more EBITDA converts to
  cash that can repay debt.

### 9. Revenue cyclicality
- Expect: less cyclical → more likely
- Why: a recession in the middle of the hold period is the classic way
  leveraged buyouts fail.
- Measure: volatility of annual revenue growth over 5–10 years.

### 10. Analyst coverage
- Expect: fewer analysts → more likely
- Why: under-followed companies are more likely to be mispriced and get
  less benefit from being public.

### 11. Trading liquidity
- Expect: lower average daily trading value → more likely
- Why: if the stock barely trades, the public listing costs money without
  giving shareholders much in return.

### 12. Sector
- Expect: business services, software, healthcare services, consumer and
  industrial niches more likely; mining and oil & gas producers less likely.
- Why: commodity prices make cash flows unpredictable, which lenders avoid.
  The TSX is heavy in resources, so this matters more in Canada than in the US.

### 13. Credit conditions (market-wide)
- Expect: cheaper credit (tighter high-yield spreads) → more deals
- Why: buyouts depend on borrowing. Same company, cheaper debt = higher
  affordable price.
- Measure: high-yield spread at each snapshot date; affects all companies.

## Overlaps to watch
- Net debt already includes cash, so cash isn't a separate factor.
- FCF yield and EV/EBITDA move together (both get better when the price
  is low). Check correlation before using both.
- With a limited number of deals, keep the final model to the factors
  that add real information. Too many factors = a model that memorizes
  the past instead of predicting.

## How the model will be tested
- Each observation = one company at one date, using ONLY information
  public at that date (no look-ahead bias).
- Outcome = 1 if a financial-buyer take-private is announced within 12
  months, otherwise 0.
- Train on 2015–2021, test on 2022–2026 (years the model never saw).
- Model: logistic regression first, because every factor's effect is
  readable and explainable.
- Compare against two baselines:
  1. Picking the cheapest stocks by EV/EBITDA
  2. The base rate (the fraction of companies taken private in a year)
- Main result: of the top 20 companies ranked each year, how many were
  actually taken private within 12 months, compared with the baselines.

## Known pitfalls
- Survivorship bias: taken-private companies disappear from free data
  sources, but they are exactly the cases that matter. Collect their
  financials by hand from SEDAR+.
- Small sample: the number of Canadian deals is limited, so results come
  with real uncertainty. Report it honestly.
- IFRS 16: lease treatment must be identical across every company.
- Some targets attract competing bids from strategic buyers. Record  
the deal as a financial-buyer announcement even if a strategic buyer  
later wins.


## Data rules (v1)

- Snapshot date = the unaffected date from the deal documents: the last trading day before the first media report, strategic review announcement, or deal announcement, whichever came first.

- Financials = the latest ANNUAL report filed before the snapshot date. No quarterly trailing-12-month figures in v1. Known cost: data can be up to ~15 months old.

- EBITDA = IFRS operating profit + depreciation (incl. right-of-use assets) + amortization of intangibles. Excludes amortization of contract or contract-acquisition assets. Company "adjusted EBITDA" goes in notes only.

- FCF = operating cash flow - capex (PP&E + intangibles) - lease principal payments. Left blank if lease principal isn't disclosed separately.

- Debt excludes leases. Leases go in lease_liabilities_m.

- Cash = cash and equivalents only. Excludes restricted, segregated or merchant funds and short-term investments.

- deal_financials currency "USD/CAD" = financials in USD, share price in CAD.

- Undisturbed prices calculated from a stated (rounded) premium are marked "derived" in notes.

- Blank = not found. Never guess.


- IFRS 16 took effect in 2019. Snapshots using pre-2019 financials expense operating leases above EBITDA, so their EBITDA and debt are not directly comparable with later deals. Flagged in notes; where the lease expense is disclosed it is recorded so EBITDAR can be compared.
- Controlling-holder deals (the buyer already owned or controlled the company before the deal) are flagged. They behave differently: smaller premiums, squeeze-outs, repricing.
- ebitda_basis column: "standardized" = built from IFRS/GAAP operating profit + D&A per the rule above; "reported" = the company's own EBITDA figure used only when the components were not available (flagged so analytics can exclude it).
- pre_announce_close column: last close before the definitive announcement. Filled only when stated in deal documents or when the documented unaffected date is the trading day right before the announcement. The gap between undisturbed price and pre-announcement close measures how much of the premium leaked or was priced in early.
- adj_ebitda_m column: company-adjusted EBITDA as disclosed (non-IFRS), kept separately so the site can show standardized vs adjusted multiples side by side.
- buyer_prior_stake_pct: share of the target the buyer group already owned before the deal (blank = none or not disclosed). Above 50% = controlling-holder deal.
- Recent deals (2026) and the live universe use Yahoo Finance's standardized annual statements, put through the same EBITDA/debt/cash rules; the source column says so.
