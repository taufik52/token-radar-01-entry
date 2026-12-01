# token-radar-01-entry

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/taufik52/token-radar-01-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/taufik52/token-radar-01-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Every protocol that records no token — ranked by what its launch would be
worth.

Token Radar reads a DefiLlama protocol snapshot and prices each pre-token
protocol by the implied value of its launch: the market capitalisation its
token would carry if the market priced it the way it prices the live tokens
in the same snapshot. Every row also carries launch odds from its own
category's peer record, an expected value (implied value × odds), and a
costed farm verdict — total cost and active hours, with expected value per
active hour. The build writes a ranked board (`board.json`), a slim dataset
for the dashboard (`data.js`), a submission dossier (`dossier.json`), and
the dashboard itself, which renders the board, the live-token comparison
set, the not-ranked list, a model sandbox, and a six-step farm plan per
row. The dashboard accounts for every one of the snapshot's 758 protocols:
203 ranked, 416 already trading, 139 not ranked, each with the reason it
is left out.

## The model

```
implied = TVL × base × growth × maturity × chains × discount
expected = implied × odds
```

- **base** — the base multiple, `0.25`. It is not asserted: it is the live
  market's own pricing, recomputed from the snapshot. The median
  market-cap-to-TVL ratio across the 119 live-token protocols that carry
  both figures is `0.25×`, so a launch is priced at `0.25×` TVL — the same
  multiple live tokens actually trade at. The mean is useless here (a few
  tokens trade at hundreds of times TVL); the median is the market.
- **growth** — the 7-day TVL change, clamped to `[-50%, +50%]` and
  weighted `0.7`: `1 + 0.7 × clamp(change_7d, -50, 50) / 100`. One week is
  a momentum signal, not a valuation event: the clamp stops at `+50%`, so
  the snapshot's largest 7-day print (`+4,448%`) can add at most `+35%`
  to a protocol instead of doubling it.
- **maturity** — listing age, running `0.5 → 1.0` over two years:
  `0.5 + 0.5 × min(age_days, 730) / 730`. A protocol with no listing date
  counts as 365 days old.
- **chains** — reach: `1 + 0.03` per chain, up to five chains (`×1.15`).
- **discount** — derivative products (a wrapped, staked or bridged form
  of a token that already trades) are discounted `×0.5`; everything else
  carries `×1`. Wrapped, staked and bridged products are never ranked at
  all — they sit in the "Not ranked" list instead.
- **odds** — the launch odds, from the protocol's own category's peer
  record: the share of that category's protocols that already record a
  token. Across the snapshot 416 of 758 protocols record a token, so the
  global odds are `54.9%`; a category with fewer than 10 protocols falls
  back to that global share (38 of the 203 rows). No protocol name is ever
  special-cased: the odds are fitted from the snapshot itself.
- **expected value** — `implied × odds`: the launch's value weighted by
  whether one ever happens. The board is ranked by implied value; sorting
  by expected value re-ranks it by the odds-weighted claim.

Rankable means the record carries no token: no market cap, no CoinGecko
id, no symbol, not a CEX, and not a versioned pool. The board ranks every
protocol on the snapshot watchlist (40) plus every other rankable
pre-token protocol below the floor (163 early rows): 203 rows in total.
Live-token protocols are never ranked — they are the comparison set, all
416 of them. The 139 pre-token protocols the board leaves out are listed
with their reason: 86 wrapped / staked / bridged products, 42 centralised
exchanges, 11 versioned pools. 203 + 416 + 139 = 758.

## Held-out validation

The calibration is tested held-out, twice, at build time
(`validateModel` in `lib/model.ts`): the 119 live protocols are split in
two by slug; the median multiple fitted on one half predicts the other
half's market caps from TVL alone with a median error of 90.1% one way
(fitted multiple 0.29) and 90.9% the other (fitted multiple 0.25) — the
multiple is a market anchor for a ranking, not a precise price. The noise
control repeats the prediction with the 7-day growth term: with the real
growth the held-out error is 86.8% and 86.8%; with the growth shuffled
inside the test half it is 87.2% and 86.0% — shuffled growth predicts
about as well as real growth, so the growth term carries no signal of its
own and stays clamped to ±50% and weighted 0.7. The dashboard prints the
numbers the run produces; nothing here is a hand-written claim.

## Farm plans

Each row carries six steps derived from its own record. The category
decides the action, the TVL decides the capital (`$50–$300`), the age
decides the hold (30–90 days), and the protocol's own 7-day TVL move
decides whether the hold step says to stay in through the next snapshots.
Every step carries a cost and a time. The dashboard regenerates the same
steps from the board record, so the plan on the page always matches
`board.json`.

Each row also carries a farm verdict, derived from the same figures as
the steps: the total cost (capital plus all gas — funding, setup, and one
weekly touch a week) and the total active hours (wallet setup, position
setup, weekly touches, claim and logging). Passive hold days cost no
active time and are not counted. The verdict divides the expected value
by those hours, so a reader can compare farms by expected value per
active hour.

## Running it

```sh
node main.ts --input <snapshot.json | directory>
MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

With no `--input` the sealed grader mount is used (`/input/snapshot.json`).
`--input` takes a snapshot file or a directory holding `snapshot.json`.
The output directory comes from `MAKEFUN_OUTPUT_DIR` (default `out`).

Outputs, all under the output directory:

- `board.json` — the full ranked board (203 rows, one object per protocol
  with the model breakdown, launch odds, expected value, farm verdict and
  the six farm steps).
- `data.js` — `window.RADAR`, the slim rows, the live set (416) and the
  not-ranked list (139) the dashboard renders, plus the held-out
  validation numbers.
- `dossier.json` — the submission dossier (dashboard source + screenshots).
- `dashboard/` — the dashboard (3 files), copied verbatim.
- `screenshots/` — the dashboard screenshots (3 images), copied verbatim.

Node `>= 22.18` is required (TypeScript is run directly, no build step).

## The dashboard

`dashboard/index.html` renders `data.js`:

- **The board** — all ranked rows, filterable by search, category, chain,
  minimum TVL and watchlist, sortable by rank, expected value, launch
  odds, TVL, 7-day growth, age or name. Click a row for its detail view:
  the facts, the model step by step (including odds and expected value),
  the six-step farm plan with its costed verdict, and why it sits at its
  rank.
- **Already trading — the live set** — all 416 live-token protocols, with
  market cap and MCAP/TVL, so a pre-token implied value can be read next
  to what live tokens actually fetch.
- **Not ranked** — all 139 pre-token protocols the board leaves out, each
  with its reason: wrapped / staked / bridged product, centralised
  exchange, or versioned pool.
- **Model sandbox** — the same arithmetic, recomputed in the browser from
  the snapshot figures. Move a slider (base multiple, growth weight,
  maturity years, chain step) and the top 10 re-ranks by the new constants.
- **Method & limits** — the formula, the calibration, the coverage, and
  what the numbers do not claim.

## Limits

Implied value is the entry's own claim from the snapshot's figures, never
make.fun's. A protocol that "records no token" may still have one that its
DefiLlama record does not carry. Nothing here predicts whether or when a
token launches, and no step is financial advice.

## Run it

```sh
node main.ts --input <snapshot.json | directory>
MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
