"""Monte Carlo on the LBO: how often does the deal work, and how often does it break?

EBITDA growth each year is drawn as   g_t = mu + sigma * z_t,  with
z_t = rho * z_{t-1} + sqrt(1 - rho^2) * e_t   (persistent shocks: bad years cluster).
For each path the buyout is run with lbo.project(), giving:
  * P(IRR >= hurdle) at the tested price
  * P(covenant breach): leverage above COVENANT_MAX_LEVERAGE or coverage below
    COVENANT_MIN_COVERAGE in any year of the hold
  * the IRR distribution (percentiles) for the chart.
"""
import numpy as np

from . import config, lbo


def growth_paths(mu, sigma, hold, n=10_000, rho=0.4, seed=7):
    rng = np.random.default_rng(seed)
    e = rng.standard_normal((n, hold))
    z = np.empty_like(e)
    z[:, 0] = e[:, 0]
    for t in range(1, hold):
        z[:, t] = rho * z[:, t - 1] + np.sqrt(1 - rho ** 2) * e[:, t]
    return np.maximum(mu + sigma * z, -0.95)   # EBITDA can fall hard but not below -95% in a year


def simulate(co, buyer, price, cost_of_debt, sigma, n=10_000, seed=7):
    paths = growth_paths(co.growth, sigma, buyer.hold, n=n, seed=seed)
    out = lbo.project(co, buyer, price, cost_of_debt, growth_paths=paths)
    irr = out["irr"]
    breach = (out["max_leverage"] > config.COVENANT_MAX_LEVERAGE) | \
             (out["min_coverage"] < config.COVENANT_MIN_COVERAGE)
    pct = np.percentile(irr, [5, 25, 50, 75, 95])
    hist, edges = np.histogram(np.clip(irr, -0.5, 0.6), bins=44, range=(-0.5, 0.6))
    return dict(
        price=price,
        p_hit_hurdle=float(np.mean(irr >= buyer.hurdle)),
        p_breach=float(np.mean(breach)),
        p_loss=float(np.mean(irr < 0)),
        irr_p5=float(pct[0]), irr_p25=float(pct[1]), irr_median=float(pct[2]),
        irr_p75=float(pct[3]), irr_p95=float(pct[4]),
        hist_counts=hist.tolist(), hist_edges=[round(x, 4) for x in edges.tolist()],
        n_paths=int(n), sigma=float(sigma),
    )


def asset_vol_from_equity(equity_vol, market_cap, net_debt):
    """De-lever equity volatility to an asset (business) volatility: sigma_A ~ sigma_E * E / (E + D).
    Used as the EBITDA growth volatility for live companies."""
    ev = market_cap + max(net_debt, 0)
    return equity_vol * market_cap / ev if ev > 0 else equity_vol
