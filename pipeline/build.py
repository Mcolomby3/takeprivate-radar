"""Rebuild everything the website reads, from the data already on disk:

    python3 -m pipeline.build

(Run `python3 -m pipeline.fetch_all` first when you want fresh prices.)
"""
from . import universe, deal_analytics, score


def main():
    u = universe.build()
    print(f"universe: {len(u)} companies, {int(u['in_model'].sum())} pass data checks")
    e, s = deal_analytics.run(write=True)
    print(f"deals: {s['n_deals']} in database, median premium {s['premium']['median']:.1%}")
    df, meta, bt = score.run()
    print(f"radar: {meta['n_ranked']} ranked; backtest {bt['summary'].get('n_scored')} targets, "
          f"median percentile {bt['summary'].get('median_percentile', float('nan')):.0%}")
    print("site/data/*.json updated")


if __name__ == "__main__":
    main()
