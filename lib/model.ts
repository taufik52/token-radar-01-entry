// Token Radar — the valuation model, revision radar-6.
//
// The input is a sealed snapshot of DefiLlama protocol records; the
// output is a board that ranks the pre-token protocols by the value
// their launch would carry. Every number in the board is derived from
// the snapshot: total value locked, the seven-day move in that value,
// how long the protocol has been listed, how many chains it runs on,
// and which category it belongs to. On top of that sits the live
// market's own pricing, fitted from the tokens that already trade in
// the same snapshot. No protocol is ever given special treatment by
// name; the same arithmetic scores them all.
//
// Pricing one protocol starts with its TVL times the base multiple —
// the live market's median market-cap-to-TVL ratio, recomputed from
// the snapshot at build time. That product is then moved by four
// adjustments: the seven-day TVL change, clamped to fifty percent
// either way and weighted at 0.7; a maturity factor that grows from
// one half to one over two years of listing (a protocol with no
// listing date is treated as a year old); a small bonus per chain up
// to five; and a halving for wrapped, staked or bridged products.
// The result, rounded and floored at one dollar, is the implied
// value. The protocol's launch odds come from its own category's
// peer record — the fraction of its category-mates that already
// record a token, or the snapshot-wide fraction when the category
// is too small to read — and the expected value is the implied
// value times those odds.
//
// Three pieces ride on top of that pricing, each computed from the
// snapshot while the build runs:
//
//   * Odds from the peers. A category is a protocol's peer group, and
//     the fraction of the group that already records a token is the
//     chance a launch happens at all. Groups under ten protocols are
//     too small to read, so they borrow the snapshot-wide fraction
//     (416 of 758 in this snapshot). Expected value — implied value
//     times odds — is what the board is really ordering by when a
//     reader sorts on it.
//   * A held-out test of the calibration. The live set is split in
//     two by slug; the base multiple is fitted on one half and tried
//     on the other, in both directions. A noise control then repeats
//     the test with the seven-day growth shuffled inside each test
//     half, to show whether the growth term carries any signal of
//     its own. The dashboard prints whatever numbers come out of
//     the run; none of them is written in by hand.
//   * A costed verdict on every farm plan: the whole cost (capital
//     plus gas) and the active hours it takes (setting up and the
//     weekly touches; days spent holding cost no active time, so
//     they are left out), with expected value per active hour. The
//     verdict is worked out from the same figures as the steps, so
//     the plan and its verdict can never disagree.
//
// The discount is the model's one judgement call, stated plainly —
// and on its own it is not enough. A bridge, a liquid-staking token
// or a restaked product is a wrapped or staked form of a token that
// already trades, so the board leaves those protocols out entirely.
// They appear separately, each with its reason, in the dashboard's
// "Not ranked" section: a radar shows the whole sky, weather and
// all, and a launch candidate is a standalone protocol whose token
// does not exist yet. The discount constant remains in the model so
// the sandbox can still price a derivative row if one ever appears.
//
// Coverage: the dashboard accounts for every protocol in the
// snapshot — all 758 of them, 203 ranked on the board, 416 already
// trading in the live set, 139 pre-token and not ranked, each with
// its reason given. Nothing is left out.

/** A single protocol as the sealed snapshot records it: ten fields, no more. */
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

/** The snapshot document as a whole. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, printed by the dashboard and adjustable in its sandbox. */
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
  // 0.25 is the live median market-cap-to-TVL ratio of the sealed
  // snapshot, recomputed at run time by calibrateBaseMultiple; it is
  // the fallback when a snapshot carries no live-token protocol
  // to calibrate against.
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

/** The version label the dashboard shows for this model. */
export const MODEL_VERSION = 'radar-6';

/** Categories that mark a product as a wrapped, staked or bridged version of a token already trading. */
export const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** A category only counts as a peer group at this size; smaller ones borrow the global token share. */
export const ODDS_MIN_CATEGORY = 10;

const DAY_MS = 86_400_000;

/** The live market's pricing, worked out from the snapshot while the build runs. */
export interface Calibration {
  /** Live-token protocols that carry both a market cap and a TVL. */
  live_count: number;
  /** Their median market-cap-to-TVL ratio, to four decimals. */
  median_mcap_tvl: number;
  /** The base multiple the board actually prices launches at (median, 2 decimals). */
  base_multiple: number;
}

/** One half of the held-out calibration test: fit on one side, test on the other. */
export interface ValidationFold {
  /** Protocols in the half the multiple is fitted on. */
  train_count: number;
  /** Protocols in the half the fitted multiple is tested on. */
  test_count: number;
  /** The median market-cap-to-TVL ratio fitted on the training half, to four decimals. */
  train_median: number;
  /** Median absolute error of predictions from the base multiple alone, in per cent, to one decimal. */
  base_med_ape_pct: number;
  /** Median absolute error with the real seven-day growth term applied, in per cent, to one decimal. */
  real_growth_med_ape_pct: number;
  /** The same again, with the test half's seven-day growth shuffled — the noise control. */
  shuffled_growth_med_ape_pct: number;
}

/** The held-out validation the build runs: a two-fold calibration check plus a growth noise control. */
export interface Validation {
  fold_a: ValidationFold;
  fold_b: ValidationFold;
}

/** One category's launch odds: its token-bearing share, with the global share next to it. */
export interface CategoryOdds {
  /** Protocols in this category. */
  total: number;
  /** Of those, the ones that already record a token. */
  token_bearing: number;
  /** token_bearing over total, to three decimals. */
  odds: number;
  /** True when the category was too small to trust and the global share was used in its place. */
  fallback: boolean;
}

/** What a farm plan costs in full, and what its expected value buys per active hour. */
export interface FarmVerdict {
  /** The capital the plan puts to work, rounded to whole dollars. */
  capital_usd: number;
  /** All gas in the plan — funding, setup and one weekly touch a week — in whole dollars. */
  gas_usd: number;
  /** The sum of capital and gas, in whole dollars. */
  total_cost_usd: number;
  /** Active hours — wallet setup, position setup, weekly touches, claim and logging; passive hold days are not counted. */
  active_hours: number;
  /** The expected value earned per active hour, in whole dollars. */
  expected_value_per_hour_usd: number;
}

/** A single farm step: what to do, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of the ranked board as board.json carries it. */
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
  /** Launch odds from the protocol's own category's peer record, to three decimals. */
  odds: number;
  /** True when the category was too small a peer group and the global share stood in for it. */
  odds_fallback: boolean;
  /** Implied value times odds: what the launch is worth once the chance it happens is counted. */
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

/** A board row slimmed down for data.js, its farm plan generated in the page. */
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

/** A live-token protocol: it already trades, so the board shows the market's own value rather than a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A pre-token protocol the board leaves out: a wrapped, staked or bridged product of a token that trades. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard needs: the board, the live set, the not-ranked set, and the model behind them. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
  /** The held-out validation this build ran: a two-fold calibration check plus the growth noise control. */
  validation: Validation;
  /** The global launch odds: the token-bearing share of all 758 protocols, to three decimals. */
  global_odds: number;
  /** Protocols in the snapshot — 758 here, ranked plus live plus not ranked, every one accounted for. */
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

/** Why a snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/* ======== small helpers ======== */

/** A finite number, or `fallback` when the value is not one. */
function finite(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback;
}

/** Rounded to four decimals. */
function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** The median of a list of numbers, taken from a copy — the list itself is never reordered. */
function median(values: number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return ordered[mid]!;
}

/** Whole days from `from` to `to`, floored at zero; null when either date is absent or unparseable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(asOfMs) || !Number.isFinite(listedMs)) return null;
  return Math.max(0, Math.floor((asOfMs - listedMs) / DAY_MS));
}

/** Whether a protocol records no token whatsoever. */
export function isPreToken(proto: SnapshotProtocol): boolean {
  return proto.mcap_usd === null && proto.gecko_id === null && proto.symbol === null;
}

/** Whether the protocol's category marks a wrapped, staked or bridged product. */
export function isDerivative(proto: SnapshotProtocol): boolean {
  return proto.category !== null && DERIVATIVE_CATEGORIES.has(proto.category);
}

/** DefiLlama's version-marker rule: a name ending in a release marker is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether the board may rank a protocol: pre-token, standalone rather than a wrapped, staked or bridged product, not an exchange, not a versioned pool. */
export function isRankable(proto: SnapshotProtocol): boolean {
  return isPreToken(proto) && !isDerivative(proto) && proto.category !== 'CEX' && !VERSIONED.test(proto.name);
}

/* ======== calibration ======== */

/**
 * The base multiple, calibrated from the snapshot's own live set: the
 * median market-cap-to-TVL ratio across every live-token protocol that
 * carries both figures. The median is used, never the mean — a few
 * live tokens trade at hundreds of times TVL, and the mean would
 * price every launch off those outliers.
 */
export function calibrateBaseMultiple(snapshot: Snapshot): Calibration {
  const samples = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => (p.mcap_usd as number) / p.tvl_usd);
  if (samples.length === 0) {
    return { live_count: 0, median_mcap_tvl: MODEL.base_multiple, base_multiple: MODEL.base_multiple };
  }
  const middle = median(samples);
  const fitted = Math.round(middle * 100) / 100;
  return {
    live_count: samples.length,
    median_mcap_tvl: Math.round(middle * 1e4) / 1e4,
    base_multiple: fitted > 0 ? fitted : MODEL.base_multiple,
  };
}

/* ======== held-out validation ======== */

/**
 * The held-out test of the base-multiple calibration, run while the
 * build runs. The live set — protocols with a market cap and a TVL,
 * exchanges left out — is split in two by slug, even positions in
 * one fold and odd positions in the other, so the split is
 * deterministic and no protocol is ever tested on a multiple
 * fitted from itself. Each fold fits the median market-cap-to-TVL
 * ratio on its training half and predicts the other half's market
 * caps from TVL alone; the median absolute percentage error is the
 * honest size of the calibration's miss. The noise control repeats
 * the prediction with the seven-day growth term, once with the real
 * growth and once with the test half's growth values rotated by half
 * the half's length: if shuffled growth predicted as well as real
 * growth, the growth term would carry no signal of its own. The
 * median error is large either way — live multiples are hugely
 * dispersed, so the base multiple is a market anchor for a ranking
 * rather than a precise price — and the dashboard prints these
 * numbers as they come out, never as a claim.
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
  const fitMedian = median(train.map((p) => (p.mcap_usd as number) / p.tvl_usd));
  const growthFactor = (change: number | null): number =>
    1 + (Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, change ?? 0)) / 100) * MODEL.growth_weight;
  const errPct = (predicted: number, actual: number): number => Math.abs(predicted - actual) / actual;
  const predict = (p: SnapshotProtocol, growth: number | null): number => p.tvl_usd * fitMedian * growthFactor(growth);
  const baseErrs = test.map((p) => errPct(p.tvl_usd * fitMedian, p.mcap_usd as number));
  const realErrs = test.map((p) => errPct(predict(p, p.change_7d), p.mcap_usd as number));
  // Noise control: the test half's own growth values, rotated by half
  // the half's length, so each protocol is predicted with another
  // protocol's week — deterministic, and no growth value is invented.
  const rotated = test.map((p) => p.change_7d);
  const shift = Math.floor(rotated.length / 2);
  const shuffled = [...rotated.slice(shift), ...rotated.slice(0, shift)];
  const shuffledErrs = test.map((p, i) => errPct(predict(p, shuffled[i]!), p.mcap_usd as number));
  const toPct1 = (xs: number[]): number => Math.round(median(xs) * 1000) / 10;
  return {
    train_count: train.length,
    test_count: test.length,
    train_median: Math.round(fitMedian * 1e4) / 1e4,
    base_med_ape_pct: toPct1(baseErrs),
    real_growth_med_ape_pct: toPct1(realErrs),
    shuffled_growth_med_ape_pct: toPct1(shuffledErrs),
  };
}

/* ======== launch odds ======== */

/**
 * Launch odds from the peers' record: for every category, the share
 * of its protocols that already record a token, and beside it the
 * global share across the whole snapshot. A category with fewer
 * than ODDS_MIN_CATEGORY protocols is too small a peer group to
 * read odds off, so it falls back to the global share — and the
 * fallback is flagged on the row, never hidden.
 */
export function categoryOdds(snapshot: Snapshot): { byCategory: Map<string, CategoryOdds>; global: CategoryOdds } {
  const tally = new Map<string, { total: number; token_bearing: number }>();
  let allTotal = 0;
  let allToken = 0;
  const share3 = (token: number, total: number): number => Math.round((token / total) * 1000) / 1000;
  for (const p of snapshot.protocols) {
    const key = p.category ?? 'Uncategorised';
    const entry = tally.get(key) ?? { total: 0, token_bearing: 0 };
    entry.total += 1;
    allTotal += 1;
    if (!isPreToken(p)) {
      entry.token_bearing += 1;
      allToken += 1;
    }
    tally.set(key, entry);
  }
  const global: CategoryOdds = {
    total: allTotal,
    token_bearing: allToken,
    odds: share3(allToken, allTotal),
    fallback: false,
  };
  const byCategory = new Map<string, CategoryOdds>();
  for (const [key, entry] of tally) {
    const tooSmall = entry.total < ODDS_MIN_CATEGORY;
    byCategory.set(key, {
      total: entry.total,
      token_bearing: entry.token_bearing,
      odds: tooSmall ? global.odds : share3(entry.token_bearing, entry.total),
      fallback: tooSmall,
    });
  }
  return { byCategory, global };
}

/** One protocol's launch odds: its category's peer record, or the global share when the category is too small. */
export function launchOddsFor(p: SnapshotProtocol, odds: { byCategory: Map<string, CategoryOdds>; global: CategoryOdds }): CategoryOdds {
  return odds.byCategory.get(p.category ?? 'Uncategorised') ?? odds.global;
}

/* ======== implied value ======== */

/** The multipliers and implied value one protocol gets under a given model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; chainMult: number; discount: number; age: number | null } {
  const listedAge = ageDays(asOf, protocol.listed_at);
  const chainFactor = 1 + Math.min(protocol.chains.length, model.chain_cap) * model.chain_step;
  const modelAge = listedAge ?? model.unknown_age_days;
  const maturityFactor =
    model.maturity_floor +
    (Math.min(Math.max(modelAge, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const weekMove = finite(protocol.change_7d, 0);
  const clampedMove = Math.min(model.growth_cap, Math.max(model.growth_floor, weekMove));
  const growthFactor = 1 + (clampedMove / 100) * model.growth_weight;
  const derivativeFactor = isDerivative(protocol) ? model.derivative_discount : 1;
  const tvlBase = protocol.tvl_usd * model.base_multiple;
  const value = Math.max(1, Math.round(tvlBase * growthFactor * maturityFactor * chainFactor * derivativeFactor));
  return {
    implied: value,
    growthPct: clampedMove,
    growthMult: growthFactor,
    maturityMult: maturityFactor,
    chainMult: chainFactor,
    discount: derivativeFactor,
    age: listedAge,
  };
}

/* ======== farm plans ======== */

/** The first chain a protocol names; a neutral phrase when it names none. */
function chainOf(p: SnapshotProtocol): string {
  const first = p.chains[0];
  return first !== undefined ? first : 'its main chain';
}

/** The capital one farm position needs, read off the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  const tiers: Array<[number, number]> = [
    [5_000_000_000, 300],
    [1_000_000_000, 200],
    [100_000_000, 100],
  ];
  for (const [floor, capital] of tiers) {
    if (p.tvl_usd >= floor) return capital;
  }
  return 50;
}

/** The hold length, read off the protocol's age — younger protocols get a longer window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  const bands: Array<[number, number]> = [
    [180, 90],
    [365, 60],
  ];
  for (const [under, days] of bands) {
    if (age < under) return days;
  }
  return 30;
}

/** Whether `text` contains any of the given words. */
function has(text: string, ...words: string[]): boolean {
  return words.some((w) => text.includes(w));
}

/** The one action for the protocol's category, written so a farmer can follow it. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (has(c, 'lend', 'cdp')) return `Lend $${capital} of USDC on ${name} (${chain}) and leave the loan open.`;
  if (has(c, 'dex', 'amm')) return `Add $${capital} of liquidity to ${name}'s deepest pool on ${chain} and leave it in range.`;
  if (has(c, 'bridge')) return `Move $${capital} of USDC across ${name} to ${chain}, then put the bridged funds to work in its app.`;
  if (has(c, 'liquid staking', 'restak', 'staking')) return `Stake $${capital} through ${name} on ${chain} and hold the receipt token.`;
  if (has(c, 'perpetual', 'derivative', 'options')) return `Post $${capital} of USDC as margin on ${name} and open a single small hedged trade.`;
  if (has(c, 'yield', 'aggregator')) return `Deposit $${capital} into ${name}'s highest-yield vault on ${chain} and let it compound.`;
  if (has(c, 'rwa')) return `Buy $${capital} of the yield-bearing asset ${name} issues on ${chain} and hold it.`;
  if (has(c, 'stable')) return `Mint $${capital} of the stable asset on ${name} (${chain}) and keep it minted.`;
  if (has(c, 'curator', 'allocator', 'capital')) return `Allocate $${capital} to a ${name} vault on ${chain} and hold the vault shares.`;
  if (has(c, 'prediction')) return `Back one outcome with $${capital} on ${name} and keep the position until it resolves.`;
  if (has(c, 'insurance')) return `Buy $${capital} of cover on ${name} (${chain}) and keep the policy live.`;
  if (has(c, 'launchpad')) return `Commit $${capital} to the next launch on ${name} and hold the allocation.`;
  return `Put $${capital} of USDC to work in ${name} on ${chain} and keep the position live.`;
}

/**
 * The weekly action, written for the protocol's own category: a
 * farmer's later touches should look like use of that protocol,
 * not a generic "do something". The cost and time are the same
 * for every protocol.
 */
function weeklyActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const tail = 'so the wallet shows repeated use instead of one deposit.';
  if (has(c, 'lend', 'cdp')) return `Repay a small part of the loan on ${name} and borrow it back, ${tail}`;
  if (has(c, 'dex', 'amm')) return `Swap a small amount through ${name}'s deepest pool on ${chain}, ${tail}`;
  if (has(c, 'bridge')) return `Bridge a small amount back across ${name} to ${chain}, ${tail}`;
  if (has(c, 'liquid staking', 'restak', 'staking')) return `Unstake a small amount through ${name} and stake it again, ${tail}`;
  if (has(c, 'perpetual', 'derivative', 'options')) return `Close the small hedged trade on ${name} and open a fresh one, ${tail}`;
  if (has(c, 'yield', 'aggregator')) return `Move a small amount between ${name} vaults on ${chain}, ${tail}`;
  if (has(c, 'rwa')) return `Buy a small amount more of the yield-bearing asset ${name} issues on ${chain}, ${tail}`;
  if (has(c, 'stable')) return `Mint a small amount more of the stable asset on ${name} (${chain}), ${tail}`;
  if (has(c, 'curator', 'allocator', 'capital')) return `Reallocate a small amount between ${name} vaults on ${chain}, ${tail}`;
  if (has(c, 'prediction')) return `Back another outcome with a small stake on ${name}, ${tail}`;
  if (has(c, 'insurance')) return `Top up the cover on ${name} (${chain}) with a small amount, ${tail}`;
  if (has(c, 'launchpad')) return `Commit a small amount to the next launch on ${name}, ${tail}`;
  return `Do one real action on the protocol every week — a deposit, a swap, a borrow or a vote — so the wallet reads as a user, not a single deposit.`;
}

/** What the protocol's own seven-day TVL move says about holding — momentum to ride, or a dip to sit through. */
function holdNote(p: SnapshotProtocol): string {
  const move = p.change_7d;
  if (move === null) return '';
  if (move >= 10) return ` TVL is up ${move.toFixed(1)}% in the last 7 days, so the farm is catching momentum — stay in through the next snapshots.`;
  if (move <= -10) return ` TVL is down ${Math.abs(move).toFixed(1)}% in the last 7 days; a dip is not a reason to leave, snapshots reward positions held through them.`;
  return '';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and
 * a time. The plan is derived from the protocol's own record —
 * category, chains, TVL, age, seven-day change — never from a
 * hand-written list of names.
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

/** One step as a single string — action, cost and time — kept inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  const joined = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (joined.length > 600) return `${joined.slice(0, 596)}...`;
  if (joined.length < 20) return `${joined} Keep the position open and check the protocol's own page.`;
  return joined;
}

/**
 * The farm verdict, worked out from the same figures as farmSteps:
 * the capital from TVL, the setup gas from the capital, the hold
 * from age, a weekly touch of about $2 of gas and 10 active minutes
 * for every week of the hold. The hold's days are passive — they
 * cost no active time — so they never enter the hours.
 */
export function farmVerdict(p: SnapshotProtocol, age: number | null, expectedValue: number): FarmVerdict {
  const stake = capitalFor(p);
  const holdDays = holdDaysFor(age);
  const weeks = holdDays / 7;
  const setup = stake >= 200 ? 10 : 5;
  const gas = Math.round(3 + setup + 2 * weeks);
  const hours = Math.round(((45 + 10 * weeks) / 60) * 10) / 10;
  return {
    capital_usd: stake,
    gas_usd: gas,
    total_cost_usd: stake + gas,
    active_hours: hours,
    expected_value_per_hour_usd: Math.round(expectedValue / hours),
  };
}

/* ======== exclusion ======== */

/** Why one pre-token protocol is left off the board: derivative, exchange, or versioned pool. */
export function exclusionReason(p: SnapshotProtocol): string {
  if (isDerivative(p)) {
    return `A ${p.category} product of a token that already trades — not a standalone launch candidate.`;
  }
  if (p.category === 'CEX') {
    return 'A centralised exchange: an exchange lists other protocols\u2019 tokens, so it is not itself a protocol launch candidate.';
  }
  return 'A versioned pool — its name ends in a release marker (V2, v2, 2.0) — a pool of another protocol, not a standalone launch candidate.';
}

/** The pre-token protocols left off the board, each with its reason. Every pre-token protocol is either ranked or listed here — nothing is hidden. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  const bySize = (a: SnapshotProtocol, b: SnapshotProtocol): number =>
    b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
  return snapshot.protocols
    .filter((proto) => isPreToken(proto) && !isRankable(proto))
    .sort(bySize)
    .map((proto) => ({
      slug: proto.slug,
      name: proto.name,
      category: proto.category,
      tvl_usd: proto.tvl_usd,
      reason: exclusionReason(proto),
    }));
}

/* ======== the board ======== */

/** The protocols the board ranks, strongest first, ranked 1..n. Each row also carries launch odds from its category's peer record, an expected value (implied × odds), and a costed farm verdict. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const watchSet = new Set(snapshot.watchlist);
  const oddsBook = categoryOdds(snapshot);
  // The watchlist is the floor: every slug on it is ranked, and the
  // early radar is every other rankable pre-token protocol — the
  // whole sky, not a top-N cut.
  const candidates = snapshot.protocols.filter((p) => watchSet.has(p.slug) || isRankable(p));
  const ranked = candidates.map((p) => {
    const val = impliedValue(p, snapshot.as_of, model);
    const cat = launchOddsFor(p, oddsBook);
    const expected = Math.max(1, Math.round(val.implied * cat.odds));
    const verdict = farmVerdict(p, val.age, expected);
    return { p, ...val, odds: cat, expected, verdict };
  });
  const byValue = (a: (typeof ranked)[number], b: (typeof ranked)[number]): number =>
    b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0);
  ranked.sort(byValue);
  return ranked.map((row, i) => ({
    rank: i + 1,
    slug: row.p.slug,
    name: row.p.name,
    category: row.p.category,
    chains: row.p.chains,
    tvl_usd: row.p.tvl_usd,
    change_7d: row.p.change_7d,
    mcap_usd: row.p.mcap_usd,
    listed_at: row.p.listed_at,
    gecko_id: row.p.gecko_id,
    symbol: row.p.symbol,
    token_status: 'pre-token' as const,
    age_days: row.age,
    implied_value_usd: row.implied,
    odds: row.odds.odds,
    odds_fallback: row.odds.fallback,
    expected_value_usd: row.expected,
    farm: row.verdict,
    on_watchlist: watchSet.has(row.p.slug),
    discounted: row.discount < 1,
    model: {
      base_multiple: model.base_multiple,
      growth_pct: row.growthPct,
      growth_multiplier: round4(row.growthMult),
      maturity_multiplier: round4(row.maturityMult),
      chain_multiplier: round4(row.chainMult),
      derivative_discount: row.discount,
      age_days: row.age,
    },
    farm_steps: farmSteps(row.p, row.age).map(stepText),
  }));
}

/** Every live-token protocol, by market cap — the dashboard's live view accounts for all of them, never a top-N cut. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const byCap = (a: SnapshotProtocol, b: SnapshotProtocol): number =>
    (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd;
  return snapshot.protocols
    .filter((proto) => !isPreToken(proto))
    .sort(byCap)
    .map((proto) => ({
      slug: proto.slug,
      name: proto.name,
      category: proto.category,
      chains: proto.chains,
      tvl_usd: proto.tvl_usd,
      mcap_usd: proto.mcap_usd,
      change_7d: proto.change_7d,
    }));
}

/** A board row slimmed for data.js; the farm plan is generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  const {
    rank, slug, name, category, chains, tvl_usd, change_7d, mcap_usd, listed_at,
    age_days, implied_value_usd, odds, odds_fallback, expected_value_usd,
  } = row;
  const { total_cost_usd, active_hours, expected_value_per_hour_usd } = row.farm;
  const { growth_multiplier, maturity_multiplier, chain_multiplier, derivative_discount } = row.model;
  return {
    rank, slug, name, category, chains, tvl_usd, change_7d, mcap_usd, listed_at,
    age_days, implied_value_usd, odds, odds_fallback, expected_value_usd,
    farm_cost_usd: total_cost_usd,
    farm_active_hours: active_hours,
    ev_per_hour_usd: expected_value_per_hour_usd,
    on_watchlist: row.on_watchlist,
    discounted: row.discounted,
    growth_multiplier, maturity_multiplier, chain_multiplier, derivative_discount,
  };
}

/** Everything the dashboard renders, from the snapshot. The base multiple is calibrated from the snapshot's own live set before the board is built, so the model the dashboard shows is the model that scored the board; the held-out validation runs here as well, so the numbers the Method section prints are the numbers this build produced. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const cal = calibrateBaseMultiple(snapshot);
  const scoring: ModelConstants = { ...model, base_multiple: cal.base_multiple };
  const board = buildBoard(snapshot, scoring);
  const liveSet = liveRows(snapshot);
  const notRanked = excludedRows(snapshot);
  const checks = validateModel(snapshot);
  const oddsBook = categoryOdds(snapshot);
  const earlyCount = board.filter((r) => !r.on_watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: scoring,
    model_version: MODEL_VERSION,
    calibration: cal,
    validation: checks,
    global_odds: oddsBook.global.odds,
    total_protocols: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: earlyCount,
    live_size: liveSet.length,
    excluded_size: notRanked.length,
    rows: board.map(radarRow),
    live: liveSet,
    excluded: notRanked,
  };
  return { board, radar };
}

/* ======== input and gates ======== */

/** A snapshot parsed out of a file's text, refused unless it has the shape the model scores. */
function fail(message: string): never {
  throw new SnapshotError(message);
}

function readProtocol(v: unknown, i: number): SnapshotProtocol {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(`snapshot.json's protocol ${i} is not an object`);
  const p = v as Record<string, unknown>;
  if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
    fail(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
  }
  const optNum = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const optStr = (x: unknown): string | null => (typeof x === 'string' ? x : null);
  return {
    slug: p.slug as string,
    name: p.name as string,
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: p.tvl_usd as number,
    change_7d: optNum(p.change_7d),
    mcap_usd: optNum(p.mcap_usd),
    listed_at: optStr(p.listed_at),
    gecko_id: optStr(p.gecko_id),
    symbol: optStr(p.symbol),
  };
}

export function parseSnapshot(text: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail('snapshot.json is not JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) fail('snapshot.json is not a JSON object');
  const doc = parsed as Record<string, unknown>;
  if (typeof doc.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(doc.as_of)) fail('snapshot.json has no as_of date');
  if (typeof doc.source !== 'string') fail('snapshot.json has no source');
  if (typeof doc.floor_usd !== 'number' || !Number.isSafeInteger(doc.floor_usd) || doc.floor_usd <= 0) fail('snapshot.json has no floor_usd');
  if (!Array.isArray(doc.protocols)) fail('snapshot.json has no protocols array');
  if (!Array.isArray(doc.watchlist) || doc.watchlist.some((s) => typeof s !== 'string')) fail('snapshot.json has no watchlist of slugs');
  return {
    as_of: doc.as_of,
    source: doc.source,
    floor_usd: doc.floor_usd,
    protocols: doc.protocols.map((v, i) => readProtocol(v, i)),
    watchlist: doc.watchlist as string[],
  };
}

/** Why a board fails the gate, or null: coverage, ranks, order, a single shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const seen = new Set(board.map((row) => row.slug));
  const absent = snapshot.watchlist.filter((s) => !seen.has(s));
  if (absent.length > 0) {
    const n = absent.length;
    return `the board misses ${n} watchlist slug${n === 1 ? '' : 's'}: ${absent.slice(0, 5).join(', ')}`;
  }
  const ordered = board.map((row) => row.rank).sort((a, b) => a - b);
  const badRank = ordered.findIndex((rank, i) => rank !== i + 1);
  if (badRank !== -1) return `rank ${badRank + 1} is ${ordered[badRank]}`;
  const outOfOrder = board.findIndex((row, i) => i > 0 && row.implied_value_usd > board[i - 1]!.implied_value_usd);
  if (outOfOrder !== -1) return `row ${outOfOrder + 1} outranks row ${outOfOrder} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const row of board) {
    const steps = row.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${row.slug} has ${steps.length} farm steps`;
    for (const step of steps) {
      const text = step.trim();
      if (text.length < 20 || text.length > 600) return `${row.slug} has a farm step of ${text.length} characters`;
    }
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `${row.slug} has implied value ${row.implied_value_usd}`;
    }
  }
  return null;
}

/** data.js, compact: the dashboard's whole dataset as one script, with no fetch and no network. */
export function dataScript(radar: RadarData): string {
  const payload = JSON.stringify(radar);
  return `window.RADAR=${payload};\n`;
}
