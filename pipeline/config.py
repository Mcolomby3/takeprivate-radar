"""Model assumptions for the take-private radar.

Every number in this file is an assumption, not a fact. The methodology page
prints this file's values so readers can see exactly what drives the output,
and the company pages let readers change the main ones.
"""

# Canadian combined federal + Ontario general corporate income tax rate.
TAX_RATE = 0.265

# Buyer archetypes. Hurdle = target equity IRR; hold = years to exit;
# max_lev = max total debt / EBITDA at entry in normal credit;
# min_cov = minimum EBITDA / cash interest at entry; fees = deal costs as a
# share of entry EV; min_equity = minimum equity cheque as a share of sources.
BUYERS = {
    "PE": dict(label="Private equity", hurdle=0.20, hold=5, max_lev=5.0,
               min_cov=2.0, fees=0.02, min_equity=0.35),
    "Pension": dict(label="Pension fund", hurdle=0.12, hold=7, max_lev=4.5,
                    min_cov=2.5, fees=0.01, min_equity=0.40),
    "Infrastructure": dict(label="Infrastructure fund", hurdle=0.10, hold=10,
                           max_lev=5.5, min_cov=2.25, fees=0.01, min_equity=0.35),
}

# How buyer_type values in deals.csv map onto the archetypes above.
BUYER_TYPE_MAP = {
    "PE": "PE", "Consortium": "PE", "PE + Pension": "PE",
    "Holding company": "Holding company",  # Fairfax-style permanent capital: no fund hurdle, kept out of archetype stats
    "Pension": "Pension", "Infrastructure": "Infrastructure",
}

# Credit regimes, set from the live high-yield spread (credit.py).
# lev_adj is added to every buyer's max leverage; spread_adj changes the
# all-in cost of debt on top of the live base rate + spread.
CREDIT_REGIMES = {
    "tight":  dict(label="Tight credit",  lev_adj=-1.0, spread_adj=0.0150),
    "normal": dict(label="Normal credit", lev_adj=0.0,  spread_adj=0.0),
    "easy":   dict(label="Easy credit",   lev_adj=0.75, spread_adj=-0.0075),
}
# High-yield option-adjusted spread thresholds (decimal) for the regime call.
HY_EASY_BELOW = 0.0350
HY_TIGHT_ABOVE = 0.0500

# Covenant tests used by the Monte Carlo "breach" probability.
COVENANT_MAX_LEVERAGE = 7.0     # total debt / EBITDA in any year
COVENANT_MIN_COVERAGE = 1.5     # EBITDA / interest in any year

# Annual EBITDA growth volatility by sector when no market data is available
# (used for historical deals). Live companies use de-levered equity volatility.
SECTOR_EBITDA_VOL = {
    "default": 0.15, "utilities": 0.06, "renewable": 0.08, "software": 0.14,
    "industrial": 0.16, "consumer": 0.15, "energy": 0.28, "healthcare": 0.10,
    "transport": 0.18, "materials": 0.25,
}

# Which buyer archetypes are realistic for a company.
# PE: any company. Infrastructure funds: essential, long-life assets (by Yahoo industry).
# Pension funds: infrastructure-type assets or stable businesses (de-levered volatility <= PENSION_MAX_ASSET_VOL).
INFRA_INDUSTRIES = {"Oil & Gas Midstream", "Railroads", "Waste Management", "Telecom Services",
                    "Utilities - Diversified", "Utilities - Independent Power Producers", "Utilities - Regulated Electric",
                    "Utilities - Regulated Gas", "Utilities - Renewable", "Utilities - Regulated Water",
                    "Airports & Air Services", "Marine Shipping"}
PENSION_MAX_ASSET_VOL = 0.20
