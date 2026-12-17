"""Sanity tests for the LBO engine. Run: python3 -m tests.test_lbo"""
import numpy as np
from pipeline import lbo, montecarlo

co = lbo.Company(ebitda=100.0, capex=20.0, net_debt=200.0, shares=50.0, price=20.0, growth=0.04)
pe = lbo.Buyer.from_archetype("PE")
infra = lbo.Buyer.from_archetype("Infrastructure")
kd = 0.08

# 1. IRR falls as price rises
irrs = [lbo.irr_at_price(co, pe, p, kd) for p in (15, 20, 25, 30, 40)]
assert all(a > b for a, b in zip(irrs, irrs[1:])), irrs

# 2. max price clears the hurdle and a cent more does not
mp = lbo.max_price(co, pe, kd)
assert abs(lbo.irr_at_price(co, pe, mp, kd) - pe.hurdle) < 1e-3, mp
assert lbo.irr_at_price(co, pe, mp * 1.01, kd) < pe.hurdle

# 3. lower-hurdle buyers can pay more
assert lbo.max_price(co, infra, kd) > mp

# 4. tight credit lowers the max price, easy credit raises it
tight = lbo.Buyer.from_archetype("PE", regime="tight")
easy = lbo.Buyer.from_archetype("PE", regime="easy")
assert lbo.max_price(co, tight, kd + 0.015) < mp < lbo.max_price(co, easy, kd - 0.0075)

# 5. debt never breaks the minimum equity cheque
out = lbo.project(co, pe, 30.0, kd)
assert out["debt0"] <= (1 - pe.min_equity) * out["entry_ev"] * (1 + pe.fees) + 1e-9

# 6. deterministic Monte Carlo with sigma ~ 0 reproduces the base case
mc = montecarlo.simulate(co, pe, mp, kd, sigma=1e-9, n=200)
assert abs(mc["irr_median"] - pe.hurdle) < 1e-3, mc["irr_median"]

# 7. more volatility -> more covenant breaches
lo = montecarlo.simulate(co, pe, mp, kd, sigma=0.05)["p_breach"]
hi = montecarlo.simulate(co, pe, mp, kd, sigma=0.30)["p_breach"]
assert hi > lo, (lo, hi)

# 8. negative EBITDA has no LBO price
assert lbo.max_price(lbo.Company(-5, 1, 0, 10, 5), pe, kd) is None
# 9. capping the exit multiple can only lower the max price
capped = lbo.Company(**{**co.__dict__, "exit_cap": co.market_multiple * 1.2})
assert lbo.max_price(capped, infra, kd) <= lbo.max_price(co, infra, kd)
print("all LBO tests passed; PE max price", round(mp, 2), "| infra", round(lbo.max_price(co, infra, kd), 2))
