# Token Radar — pre-token protocols ranked by implied launch value

Entry for make.fun's **"Build the best token launch radar"**
(`token-radar-01`) bounty.

A program (`main.ts`, Node 22, standard library only) reads the sealed
DefiLlama snapshot, scores every rankable pre-token protocol with the
**radar-3** model, and writes a ranked board, a static dashboard, three
screenshots and a dossier.

## The model (radar-3)

```
implied = TVL × 0.25 × growth × maturity × chains
```

- **base multiple 0.25 — calibrated, not asserted**: the median
  market-cap-to-TVL ratio of the snapshot's own 119 live-token protocols
  (median 0.25×), recomputed from the snapshot at run time. A launch is
  priced at the multiple live tokens actually trade at.
- **growth**: the 7-day TVL change clamped to [-50%, +50%], weighted 0.70 —
  one week is a momentum signal, not a valuation event, so the snapshot's
  largest print (+4,448%) can add at most +35% instead of doubling a
  protocol's value.
- **maturity**: 0.5 → 1.0 over 2 years of listing age (unknown age = 365 days).
- **chains**: +0.03 per chain, up to 5 chains.
- **not ranked**: wrapped / staked / bridged products (Bridge, Canonical
  Bridge, Liquid Staking, Liquid Restaking, Restaked BTC) are never ranked —
  their token already trades in another form. They are listed, with the
  reason, in the dashboard's "Not ranked" section instead of topping the
  board (WBTC and Binance staked ETH would otherwise sit at #1–#3 on TVL
  alone).

The board ranks **every** rankable pre-token protocol (all 40 watchlist
protocols plus every other rankable one below the floor), never a top-N cut.
Live-token protocols are never ranked; they appear in the dashboard's live
set at the market's own values.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Outputs: `board.json`, `data.js`, `dashboard/`, `screenshots/`,
`dossier.json`. Two runs on the same snapshot write identical bytes.

## Dashboard

`dashboard/` is a static page (no network, no framework): a sortable,
filterable board, a detail view for every protocol with the model's step by
step arithmetic and a six-step farm plan, the live-token comparison set, a
"Not ranked" list of wrapped / staked / bridged products with their reasons,
and a model sandbox that re-ranks the top 10 in the browser. The farm plan's
weekly step is written for the protocol's own category, and the hold step
says what its own 7-day TVL move means for staying in.

Deep links: `#detail=<slug>` opens a protocol; `#cat=<category>&watch=1`
filters the board.

## Files

- `main.ts` — the program (entrypoint).
- `lib/model.ts` — the radar-2 model, farm plans, board validation.
- `vendor/makefun-board.ts` — the kit's dossier library, as shipped.
- `dashboard/` — `index.html`, `app.css`, `app.js`.
- `screenshots/` — board, detail view, filtered view.

## License

MIT — see `LICENSE`.
