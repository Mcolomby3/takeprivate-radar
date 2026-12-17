"""Leveraged buyout engine.

Given a company's standardized financials and a buyer archetype, it answers:
  * max_price(): the highest price per share at which the buyer still earns
    its hurdle IRR under the debt it could raise.
  * irr_at_price(): the equity IRR a buyer would earn at a given price.
The model is annual, with a 100% cash sweep, cash taxes, capex and lease
principal held at their entry share of EBITDA, and exit at a chosen multiple.
Everything is vectorised over growth paths so montecarlo.py can reuse it.
"""
from dataclasses import dataclass
import numpy as np

from . import config


@dataclass
class Company:
    ebitda: float              # standardized EBITDA, millions (financial currency)
    capex: float               # capex (PP&E + intangibles), millions, positive
    net_debt: float            # debt - cash, excluding leases, millions
    shares: float              # shares outstanding, millions
    price: float               # current or undisturbed price, financial currency
    lease_principal: float = 0.0
    growth: float = 0.03       # base-case annual EBITDA growth
    exit_cap: float = None     # optional ceiling on the exit EV/EBITDA multiple

    @property
    def market_ev(self):
        return self.price * self.shares + self.net_debt

    @property
    def market_multiple(self):
        return self.market_ev / self.ebitda if self.ebitda > 0 else np.nan


@dataclass
class Buyer:
    hurdle: float
    hold: int
    max_lev: float
    min_cov: float
    fees: float
    min_equity: float
    exit_mode: str = "entry"   # "entry" = exit at entry multiple, "market" = at today's trading multiple

    @classmethod
    def from_archetype(cls, name, regime="normal", **overrides):
        b = dict(config.BUYERS[name])
        b.pop("label", None)
        b["max_lev"] += config.CREDIT_REGIMES[regime]["lev_adj"]
        b.update(overrides)
        return cls(**b)


def entry_debt(co, buyer, entry_ev, cost_of_debt):
    """Debt raised at entry: the tightest of the leverage cap, the interest
    coverage cap and the minimum equity cheque."""
    by_leverage = buyer.max_lev * co.ebitda
    by_coverage = co.ebitda / (buyer.min_cov * cost_of_debt)
    by_equity = (1 - buyer.min_equity) * entry_ev * (1 + buyer.fees)
    return max(0.0, min(by_leverage, by_coverage, by_equity))


def project(co, buyer, price, cost_of_debt, growth_paths=None, tax=config.TAX_RATE):
    """Run the buyout at `price` per share.

    growth_paths: array (n_paths, hold) of annual EBITDA growth rates. If None,
    a single path at co.growth is used. Returns a dict of arrays (n_paths,).
    """
    if co.ebitda <= 0:
        raise ValueError("LBO needs positive EBITDA")
    hold = buyer.hold
    if growth_paths is None:
        growth_paths = np.full((1, hold), co.growth)
    growth_paths = np.asarray(growth_paths, dtype=float)
    n = growth_paths.shape[0]

    entry_ev = price * co.shares + co.net_debt
    debt0 = entry_debt(co, buyer, entry_ev, cost_of_debt)
    equity0 = entry_ev * (1 + buyer.fees) - debt0

    capex_ratio = co.capex / co.ebitda
    lease_ratio = co.lease_principal / co.ebitda
    ebitda = np.full(n, co.ebitda)
    debt = np.full(n, debt0)
    max_lev = np.full(n, debt0 / co.ebitda)
    min_cov = np.full(n, np.inf)
    for t in range(hold):
        ebitda = ebitda * (1 + growth_paths[:, t])
        interest = cost_of_debt * np.maximum(debt, 0)
        capex = capex_ratio * np.maximum(ebitda, 0)
        lease = lease_ratio * np.maximum(ebitda, 0)
        taxable = ebitda - capex - interest
        taxes = tax * np.maximum(taxable, 0)
        fcf = ebitda - capex - lease - interest - taxes
        debt = debt - fcf                      # sweep; negative FCF draws the revolver
        with np.errstate(divide="ignore", invalid="ignore"):
            lev_t = np.where(ebitda > 0, debt / ebitda, np.inf)
            cov_t = np.where(interest > 0, ebitda / interest, np.inf)
        max_lev = np.maximum(max_lev, lev_t)
        min_cov = np.minimum(min_cov, cov_t)

    if buyer.exit_mode == "market":
        exit_multiple = co.market_multiple
    else:
        exit_multiple = entry_ev / co.ebitda
        if co.exit_cap is not None:
            # a buyer that pays above a typical offer can't count on reselling at that higher multiple
            exit_multiple = min(exit_multiple, co.exit_cap)
    exit_equity = np.maximum(exit_multiple * ebitda - debt, 0.0)
    with np.errstate(divide="ignore", invalid="ignore"):
        irr = np.where(exit_equity > 0, (exit_equity / equity0) ** (1.0 / hold) - 1.0, -1.0)
    return dict(irr=irr, equity0=equity0, debt0=debt0, entry_ev=entry_ev,
                exit_multiple=exit_multiple, exit_ebitda=ebitda, exit_debt=debt,
                max_leverage=max_lev, min_coverage=min_cov)


def irr_at_price(co, buyer, price, cost_of_debt):
    return float(project(co, buyer, price, cost_of_debt)["irr"][0])


def max_price(co, buyer, cost_of_debt, lo_mult=0.05, hi_mult=10.0, tol=1e-4):
    """Highest price per share that still clears the buyer's hurdle IRR.
    Returns None when no price in [lo, hi] x current price works."""
    if co.ebitda <= 0:
        return None
    lo, hi = lo_mult * co.price, hi_mult * co.price
    f = lambda p: irr_at_price(co, buyer, p, cost_of_debt) - buyer.hurdle
    if f(lo) < 0:
        return None
    if f(hi) >= 0:
        return hi
    for _ in range(100):
        mid = 0.5 * (lo + hi)
        if f(mid) >= 0:
            lo = mid
        else:
            hi = mid
        if hi - lo < tol * co.price:
            break
    return lo


def headroom(co, buyer, cost_of_debt):
    """Max affordable price vs current price: +0.30 means a buyer could pay 30% more."""
    p = max_price(co, buyer, cost_of_debt)
    return None if p is None else p / co.price - 1.0


def required_growth(co, buyer, price, cost_of_debt, lo=-0.20, hi=0.60):
    """Reverse LBO: the constant annual EBITDA growth a buyer must believe to earn
    its hurdle IRR at `price`. None if even `hi` growth is not enough."""
    import copy
    c = copy.copy(co)
    def f(g):
        c.growth = g
        return irr_at_price(c, buyer, price, cost_of_debt) - buyer.hurdle
    if f(hi) < 0:
        return None
    if f(lo) >= 0:
        return lo
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if f(mid) >= 0:
            hi = mid
        else:
            lo = mid
        if hi - lo < 1e-5:
            break
    return hi
