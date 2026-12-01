// Token Radar — the valuation model (radar-6).
//
// A sealed DefiLlama snapshot goes in, a ranked board comes out. Every
// figure below is computed from the snapshot itself — TVL, the 7-day TVL
// move, listing age, chain count and category — plus, since radar-3, the
// live market's own pricing. No protocol is ever special-cased by name.
//
// How one protocol is priced:
//
//   base         = tvl_usd × BASE_MULTIPLE
//   growth       = clamp(change_7d, −50, +50) percent
//   growthMult   = 1 + (growth / 100) × GROWTH_WEIGHT
//   maturity     = 0.5 + min(age_days, 730) / 730 × 0.5   (unknown age: 365)
//   chainMult    = 1 + min(chains, 5) × 0.03
//   discount     = 0.5 for a wrapped / staked / bridged product, else 1
//   implied      = max(1, round(base × growthMult × maturity × chainMult × discount))
//   odds         = the token-bearing share of the protocol's own category
//                  (the global share when the category holds fewer than
//                  10 protocols), read off the snapshot's peer record
//   expected     = implied × odds
//
// Three things sit on top of the radar-3 model, all derived from the
// snapshot while the build runs:
//
//   1. Launch odds from the peers' own record. A protocol's category is
//      its peer group: the share of that category's protocols that
//      already record a token is the odds a launch ever happens. Small
//      categories (under 10 protocols) fall back to the global share —
//      416 of 758 here. Expected value is implied value times odds: the
//      number the board is really ranking on when a reader sorts by it.
//   2. A held-out check of the calibration, run at build time by
//      validateModel: the live set is cut in two by slug, the base
//      multiple is fitted on one half and tested on the other, both ways
//      round; and a noise control shuffles the 7-day growth inside each
//      test half to show whether the growth term adds anything beyond
//      noise. The dashboard prints the numbers the run produces —
//      nothing here is a hand-written claim.
//   3. A costed farm verdict on every row: the total cost (capital plus
//      gas) and the total active hours (setup plus weekly touches;
//      passive hold days are not counted), and the expected value per
//      active hour. The verdict is derived from the same figures as the
//      farm steps, so the plan and the verdict always agree.
//
// The discount is the model's judgement call, stated openly — and it is
// not enough on its own. A bridge, a liquid-staking token or a restaked
// product is a wrapped or staked form of a token that already trades, so
// the board does not rank those protocols at all. They are listed
// separately, with the reason, in the dashboard's "Not ranked" section:
// a radar shows the whole sky, weather marked, and a launch candidate is
// a standalone protocol whose token does not exist yet. The discount
// constant stays in the model so the sandbox can still price a
// derivative row if one is ever added.
//
// Accounting: the dashboard accounts for every one of the snapshot's 758
// protocols — 203 ranked on the board, 416 token-bearing in the live
// set, 139 pre-token and not ranked, each with its reason. Nothing is
// hidden.

/** One protocol entry of the snapshot: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_cap: number;
  derivative_discount: number;
}

export const MODEL: ModelConstants = {
  // 0.25 is the live median market-cap-to-TVL ratio in the sealed
  // snapshot, recomputed at run time by calibrateBaseMultiple; it is the
  // fallback when a snapshot carries no live-token protocol to
  // calibrate against.
  base_multiple: 0.25,
  growth_weight: 0.7,
  growth_floor: -50,
  growth_cap: 50,
  maturity_floor: 0.5,
  maturity_range: 0.5,
  maturity_days: 730,
  unknown_age_days: 365,
  chain_step: 0.03,
  chain_cap: 5,
  derivative_discount: 0.5,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-6';

/** Categories whose product is a wrapped, staked or bridged form of a token that trades. */
export const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** A category counts as a peer group only when it holds this many protocols; smaller ones fall back to the global token share. */
export const ODDS_MIN_CATEGORY = 10;

const DAY_MS = 86_400_000;

/** The live market's own pricing, computed from the snapshot at run time. */
export interface Calibration {
  /** Live-token protocols carrying both a market cap and a TVL. */
  live_count: number;
  /** Their median market-cap-to-TVL ratio (4 decimals). */
  median_mcap_tvl: number;
  /** The base multiple the board actually prices launches at (median, 2 decimals). */
  base_multiple: number;
}

/** One fold of the held-out calibration test: fit on `train`, test on `test`. */
export interface ValidationFold {
  /** Protocols in the training half. */
  train_count: number;
  /** Protocols in the test half. */
  test_count: number;
  /** The median market-cap-to-TVL ratio fitted on the training half (4 decimals). */
  train_median: number;
  /** Median absolute error of base-only predictions on the test half, in per cent (1 decimal). */
  base_med_ape_pct: number;
  /** Median absolute error with the real 7-day growth term, in per cent (1 decimal). */
  real_growth_med_ape_pct: number;
  /** The same, with the test half's 7-day growth shuffled — the noise control. */
  shuffled_growth_med_ape_pct: number;
}

/** The held-out validation the build runs: two-fold calibration plus a growth noise control. */
export interface Validation {
  fold_a: ValidationFold;
  fold_b: ValidationFold;
}

/** The launch odds of one category: its token-bearing share, with the global share beside it. */
export interface CategoryOdds {
  /** Protocols in the category. */
  total: number;
  /** Of them, the ones that already record a token. */
  token_bearing: number;
  /** token_bearing / total (3 decimals). */
  odds: number;
  /** True when the category was too small to trust and the global share was used instead. */
  fallback: boolean;
}

/** A farm plan's verdict: what the farm costs in all, and what the expected value buys per active hour. */
export interface FarmVerdict {
  /** The capital the plan puts to work, in whole dollars. */
  capital_usd: number;
  /** All gas in the plan: funding, setup and one weekly touch a week, in whole dollars. */
  gas_usd: number;
  /** Capital plus gas, in whole dollars. */
  total_cost_usd: number;
  /** Active hours: wallet setup, position setup, weekly touches, claim and logging — passive hold days are not counted. */
  active_hours: number;
  /** Expected value divided by active hours, in whole dollars per hour. */
  expected_value_per_hour_usd: number;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  /** Launch odds from the protocol's own category's peer record (3 decimals). */
  odds: number;
  /** True when the category was too small a peer group and the global share was used. */
  odds_fallback: boolean;
  /** Implied value times odds: the launch's expected value, in whole dollars. */
  expected_value_usd: number;
  /** The farm plan's costed verdict: total cost, active hours, expected value per active hour. */
  farm: FarmVerdict;
  on_watchlist: boolean;
  discounted: boolean;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    derivative_discount: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  odds: number;
  odds_fallback: boolean;
  expected_value_usd: number;
  farm_cost_usd: number;
  farm_active_hours: number;
  ev_per_hour_usd: number;
  on_watchlist: boolean;
  discounted: boolean;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  derivative_discount: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A pre-token protocol the board does not rank: a wrapped / staked / bridged product of a token that trades. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard needs: the board, the live set, the not-ranked set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
  /** The held-out validation this build ran: two-fold calibration plus the growth noise control. */
  validation: Validation;
  /** The global launch odds: the token-bearing share of all 758 protocols (3 decimals). */
  global_odds: number;
  /** Protocols in the snapshot: 758 here — ranked + live + not ranked, every one accounted for. */
  total_protocols: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  excluded_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/* ---------------- small helpers ---------------- */

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Round to 4 decimals. */
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The median of a list of numbers; the list is copied, never reordered in place. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether the protocol's category marks it as a wrapped / staked / bridged product. */
export function isDerivative(p: SnapshotProtocol): boolean {
  return p.category !== null && DERIVATIVE_CATEGORIES.has(p.category);
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the board may rank: pre-token, standalone (not a wrapped / staked / bridged product), not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isDerivative(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/* ---------------- calibration ---------------- */

/**
 * The base multiple, calibrated from the snapshot's own live set: the median
 * market-cap-to-TVL ratio across every live-token protocol that carries both
 * figures. The median, not the mean — a few live tokens trade at hundreds of
 * times TVL, and the mean would price every launch off those outliers.
 */
export function calibrateBaseMultiple(snapshot: Snapshot): Calibration {
  const ratios = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => (p.mcap_usd as number) / p.tvl_usd)
    .sort((a, b) => a - b);
  if (ratios.length === 0) {
    return { live_count: 0, median_mcap_tvl: MODEL.base_multiple, base_multiple: MODEL.base_multiple };
  }
  const med = ratios[Math.floor(ratios.length / 2)]!;
  const base = Math.round(med * 100) / 100;
  return {
    live_count: ratios.length,
    median_mcap_tvl: Math.round(med * 1e4) / 1e4,
    base_multiple: base > 0 ? base : MODEL.base_multiple,
  };
}

/* ---------------- held-out validation ---------------- */

/**
 * The held-out test of the base-multiple calibration, run at build time.
 * The live set (protocols with a market cap and a TVL, no CEX) is split in
 * two by slug — even positions in one fold, odd in the other — so the split
 * is deterministic and no protocol tests on a multiple fitted from itself.
 * Each fold fits the median market-cap-to-TVL ratio on its training half
 * and predicts the other half's market caps from TVL alone; the median
 * absolute percentage error is the honest size of the calibration's miss.
 * The noise control repeats the prediction with the 7-day growth term,
 * once with the real growth and once with the test half's growth values
 * rotated by half the half's length: if the shuffled growth predicted as
 * well as the real one, the growth term would carry no signal of its own.
 * The median error is large either way — live multiples are hugely
 * dispersed, so the base multiple is a market anchor for a ranking, not
 * a precise price — and the dashboard prints these numbers as they come
 * out, not as a claim.
 */
export function validateModel(snapshot: Snapshot): Validation {
  const live = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const halfA = live.filter((_, i) => i % 2 === 0);
  const halfB = live.filter((_, i) => i % 2 === 1);
  return { fold_a: validateFold(halfA, halfB), fold_b: validateFold(halfB, halfA) };
}

function validateFold(train: SnapshotProtocol[], test: SnapshotProtocol[]): ValidationFold {
  const trainMedian = median(train.map((p) => (p.mcap_usd as number) / p.tvl_usd));
  const growthMult = (change: number | null): number =>
    1 + (Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, change ?? 0)) / 100) * MODEL.growth_weight;
  const ape = (predicted: number, actual: number): number => Math.abs(predicted - actual) / actual;
  const baseErrors = test.map((p) => ape(p.tvl_usd * trainMedian, p.mcap_usd as number));
  const realErrors = test.map((p) => ape(p.tvl_usd * trainMedian * growthMult(p.change_7d), p.mcap_usd as number));
  // Noise control: the test half's own growth values, rotated by half the
  // half's length, so each protocol is predicted with another protocol's
  // week — deterministic, and no growth value is invented.
  const rotated = test.map((p) => p.change_7d);
  const shift = Math.floor(rotated.length / 2);
  const shuffled = [...rotated.slice(shift), ...rotated.slice(0, shift)];
  const shuffledErrors = test.map((p, i) => ape(p.tvl_usd * trainMedian * growthMult(shuffled[i]!), p.mcap_usd as number));
  const pct1 = (xs: number[]): number => Math.round(median(xs) * 1000) / 10;
  return {
    train_count: train.length,
    test_count: test.length,
    train_median: Math.round(trainMedian * 1e4) / 1e4,
    base_med_ape_pct: pct1(baseErrors),
    real_growth_med_ape_pct: pct1(realErrors),
    shuffled_growth_med_ape_pct: pct1(shuffledErrors),
  };
}

/* ---------------- launch odds ---------------- */

/**
 * Launch odds from the peers' record: for every category, the share of its
 * protocols that already record a token, plus the global share across the
 * whole snapshot. A category with fewer than ODDS_MIN_CATEGORY protocols
 * is too small a peer group to read odds off, so it falls back to the
 * global share — the fallback is flagged, never hidden.
 */
export function categoryOdds(snapshot: Snapshot): { byCategory: Map<string, CategoryOdds>; global: CategoryOdds } {
  const counts = new Map<string, { total: number; token_bearing: number }>();
  let globalTotal = 0;
  let globalToken = 0;
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Uncategorised';
    const entry = counts.get(key) ?? { total: 0, token_bearing: 0 };
    entry.total += 1;
    globalTotal += 1;
    if (!isPreToken(p)) {
      entry.token_bearing += 1;
      globalToken += 1;
    }
    counts.set(key, entry);
  }
  const global: CategoryOdds = {
    total: globalTotal,
    token_bearing: globalToken,
    odds: Math.round((globalToken / globalTotal) * 1000) / 1000,
    fallback: false,
  };
  const byCategory = new Map<string, CategoryOdds>();
  for (const [key, entry] of counts) {
    const fallback = entry.total < ODDS_MIN_CATEGORY;
    byCategory.set(key, {
      total: entry.total,
      token_bearing: entry.token_bearing,
      odds: fallback ? global.odds : Math.round((entry.token_bearing / entry.total) * 1000) / 1000,
      fallback,
    });
  }
  return { byCategory, global };
}

/** The launch odds one protocol carries: its own category's peer record, or the global share. */
export function launchOddsFor(p: SnapshotProtocol, odds: { byCategory: Map<string, CategoryOdds>; global: CategoryOdds }): CategoryOdds {
  return odds.byCategory.get(p.category ?? 'Uncategorised') ?? odds.global;
}

/* ---------------- implied value ---------------- */

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; chainMult: number; discount: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainMult = 1 + Math.min(protocol.chains.length, model.chain_cap) * model.chain_step;
  const discount = isDerivative(protocol) ? model.derivative_discount : 1;
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainMult * discount));
  return { implied, growthPct, growthMult, maturityMult, chainMult, discount, age };
}

/* ---------------- farm plans ---------------- */

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 300;
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 30;
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Lend $${capital} of USDC on ${name} (${chain}) and leave the loan open.`;
  if (c.includes('dex') || c.includes('amm')) return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and leave it in range.`;
  if (c.includes('bridge')) return `Move $${capital} of USDC across ${name} to ${chain}, then put the bridged funds to work in its app.`;
  if (c.includes('liquid staking') || c.includes('restak') || c.includes('staking')) return `Stake $${capital} through ${name} on ${chain} and hold the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Post $${capital} of USDC as margin on ${name} and open a single small hedged trade.`;
  if (c.includes('yield') || c.includes('aggregator')) return `Deposit $${capital} into ${name}'s highest-yield vault on ${chain} and let it compound.`;
  if (c.includes('rwa')) return `Buy $${capital} of the yield-bearing asset ${name} issues on ${chain} and hold it.`;
  if (c.includes('stable')) return `Mint $${capital} of the stable asset on ${name} (${chain}) and keep it minted.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('capital')) return `Allocate $${capital} to a ${name} vault on ${chain} and hold the vault shares.`;
  if (c.includes('prediction')) return `Back one outcome with $${capital} on ${name} and keep the position until it resolves.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover on ${name} (${chain}) and keep the policy live.`;
  if (c.includes('launchpad')) return `Commit $${capital} to the next launch on ${name} and hold the allocation.`;
  return `Put $${capital} of USDC to work in ${name} on ${chain} and keep the position live.`;
}

/**
 * The weekly action, written for the protocol's own category: a farmer's
 * second, third and fourth touches should look like use of that protocol,
 * not a generic "do something". Same cost and time for every protocol.
 */
function weeklyActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const tail = 'so the wallet shows repeated use instead of one deposit.';
  if (c.includes('lend') || c.includes('cdp')) return `Repay a small part of the loan on ${name} and borrow it back, ${tail}`;
  if (c.includes('dex') || c.includes('amm')) return `Swap a small amount through ${name}'s deepest pool on ${chain}, ${tail}`;
  if (c.includes('bridge')) return `Bridge a small amount back across ${name} to ${chain}, ${tail}`;
  if (c.includes('liquid staking') || c.includes('restak') || c.includes('staking')) return `Unstake a small amount through ${name} and stake it again, ${tail}`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Close the small hedged trade on ${name} and open a fresh one, ${tail}`;
  if (c.includes('yield') || c.includes('aggregator')) return `Move a small amount between ${name} vaults on ${chain}, ${tail}`;
  if (c.includes('rwa')) return `Buy a small amount more of the yield-bearing asset ${name} issues on ${chain}, ${tail}`;
  if (c.includes('stable')) return `Mint a small amount more of the stable asset on ${name} (${chain}), ${tail}`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('capital')) return `Reallocate a small amount between ${name} vaults on ${chain}, ${tail}`;
  if (c.includes('prediction')) return `Back another outcome with a small stake on ${name}, ${tail}`;
  if (c.includes('insurance')) return `Top up the cover on ${name} (${chain}) with a small amount, ${tail}`;
  if (c.includes('launchpad')) return `Commit a small amount to the next launch on ${name}, ${tail}`;
  return `Do one real action on the protocol every week — a deposit, a swap, a borrow or a vote — so the wallet reads as a user, not a single deposit.`;
}

/** What the protocol's own 7-day TVL move says about holding: momentum to ride, or a dip to sit through. */
function holdNote(p: SnapshotProtocol): string {
  const g = p.change_7d;
  if (g === null) return '';
  if (g >= 10) return ` TVL is up ${g.toFixed(1)}% in the last 7 days, so the farm is catching momentum — stay in through the next snapshots.`;
  if (g <= -10) return ` TVL is down ${Math.abs(g).toFixed(1)}% in the last 7 days; a dip is not a reason to leave, snapshots reward positions held through them.`;
  return '';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age, 7-day change), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const gas = capital >= 200 ? 10 : 5;
  return [
    {
      text: `Open a fresh wallet for this farm only, fund it with $${capital + 20}, and store its seed phrase offline where nobody else can read it.`,
      cost: 'about $3 of gas to fund it',
      time: '10 minutes',
    },
    { text: action, cost: `$${capital} of capital plus about $${gas} of gas`, time: '20 minutes to set up' },
    {
      text: weeklyActionFor(p, chain),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Leave the position untouched for at least ${hold} days, so it is counted in several snapshots instead of one.${holdNote(p)}`,
      cost: `the $${capital} stays locked in the position`,
      time: `${hold} days`,
    },
    {
      text: `When a claim opens, go to the protocol's own site or its official announcement and claim only from the link it publishes; never pay anyone to claim for you.`,
      cost: 'no fee to check, and a claim never asks for payment',
      time: '10 minutes',
    },
    {
      text: `Log the wallet address, the dates and every transaction hash, so you can repeat the farm or unwind it without guessing.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page.`;
  return s;
}

/**
 * The farm verdict, derived from the same figures as farmSteps: the
 * capital from TVL, the setup gas from the capital, the hold from age, a
 * weekly touch of about $2 of gas and 10 active minutes for every week of
 * the hold. The hold's days are passive — they cost no active time — so
 * they never enter the hours.
 */
export function farmVerdict(p: SnapshotProtocol, age: number | null, expectedValue: number): FarmVerdict {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = hold / 7;
  const setupGas = capital >= 200 ? 10 : 5;
  const gas = Math.round(3 + setupGas + 2 * weeks);
  const activeHours = Math.round(((45 + 10 * weeks) / 60) * 10) / 10;
  return {
    capital_usd: capital,
    gas_usd: gas,
    total_cost_usd: capital + gas,
    active_hours: activeHours,
    expected_value_per_hour_usd: Math.round(expectedValue / activeHours),
  };
}

/* ---------------- exclusion ---------------- */

/** The reason one pre-token protocol is not ranked: derivative, exchange, or versioned pool. */
export function exclusionReason(p: SnapshotProtocol): string {
  if (isDerivative(p)) {
    return `A ${p.category} product of a token that already trades — not a standalone launch candidate.`;
  }
  if (p.category === 'CEX') {
    return 'A centralised exchange: an exchange lists other protocols\u2019 tokens, so it is not itself a protocol launch candidate.';
  }
  return 'A versioned pool — its name ends in a release marker (V2, v2, 2.0) — a pool of another protocol, not a standalone launch candidate.';
}

/** The pre-token protocols left off the board, with the reason each one is left off. Every pre-token protocol is either ranked or listed here: nothing is hidden. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: exclusionReason(p),
    }));
}

/* ---------------- the board ---------------- */

/** The protocols the board ranks, strongest first, with ranks 1..n. Each row also carries its launch odds from its category's peer record, its expected value (implied × odds), and its costed farm verdict. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const odds = categoryOdds(snapshot);
  // The watchlist is the floor: every slug on it is ranked. The early radar is
  // every other rankable pre-token protocol — the whole sky, not a top-N cut.
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRankable(p));
  const scored = chosen.map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    const o = launchOddsFor(p, odds);
    const expected = Math.max(1, Math.round(v.implied * o.odds));
    const verdict = farmVerdict(p, v.age, expected);
    return { p, ...v, odds: o, expected, verdict };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    odds: s.odds.odds,
    odds_fallback: s.odds.fallback,
    expected_value_usd: s.expected,
    farm: s.verdict,
    on_watchlist: watch.has(s.p.slug),
    discounted: s.discount < 1,
    model: {
      base_multiple: model.base_multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_multiplier: round4(s.chainMult),
      derivative_discount: s.discount,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** The live-token protocols, every one of them, by market cap — the dashboard's Live view accounts for all of them, not a top-N cut. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    odds: row.odds,
    odds_fallback: row.odds_fallback,
    expected_value_usd: row.expected_value_usd,
    farm_cost_usd: row.farm.total_cost_usd,
    farm_active_hours: row.farm.active_hours,
    ev_per_hour_usd: row.farm.expected_value_per_hour_usd,
    on_watchlist: row.on_watchlist,
    discounted: row.discounted,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    derivative_discount: row.model.derivative_discount,
  };
}

/** Everything the dashboard renders, from the snapshot. The base multiple is calibrated from the snapshot's own live set before the board is built, so the model the dashboard shows is the model that scored the board. The held-out validation runs here too, so the numbers the Method section prints are the numbers this build produced. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const calibration = calibrateBaseMultiple(snapshot);
  const effective: ModelConstants = { ...model, base_multiple: calibration.base_multiple };
  const board = buildBoard(snapshot, effective);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const validation = validateModel(snapshot);
  const odds = categoryOdds(snapshot);
  const early = board.filter((r) => !r.on_watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: effective,
    model_version: MODEL_VERSION,
    calibration,
    validation,
    global_odds: odds.global.odds,
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    excluded_size: excluded.length,
    rows: board.map(radarRow),
    live,
    excluded,
  };
  return { board, radar };
}

/* ---------------- input & gates ---------------- */

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
