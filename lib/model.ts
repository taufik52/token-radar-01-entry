// Token Radar — the valuation model (radar-3).
//
// One sealed snapshot in, one ranked board out. Every number below comes from
// the snapshot's own figures: TVL, 7-day TVL change, listing age, chain count,
// category — and, since radar-3, the live market's own pricing. No protocol
// name is ever special-cased.
//
//   base       = tvl_usd x BASE_MULTIPLE
//   growth     = clamp(change_7d, -50, 50) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity   = 0.5 + min(age_days, 730) / 730 x 0.5     (age unknown: 365)
//   chainMult  = 1 + min(chains, 5) x 0.03                (more chains, wider reach)
//   discount   = 0.5 for wrapped / staked / bridged products, else 1
//   implied    = max(1, round(base x growthMult x maturity x chainMult x discount))
//
// Two changes from radar-2, both argued from the snapshot itself:
//
//   1. BASE_MULTIPLE is no longer asserted. It is the median market-cap-to-TVL
//      ratio of the snapshot's own live-token protocols (119 of them carry
//      both figures; the median is 0.25x), recomputed from the snapshot at run
//      time by calibrateBaseMultiple. A launch is priced at the multiple live
//      tokens actually trade at. The mean is useless here — a few tokens trade
//      at hundreds of times TVL — so the median is the market.
//   2. The growth clamp tightens from +150% to +50%. A single week is a
//      momentum signal, not a valuation event: this snapshot's largest 7-day
//      print is +4,448% (a listing artifact, not growth), and under radar-2 it
//      still bought a x2.05 multiplier. Under radar-3 one week can add at most
//      +35% to a protocol's implied value, so the spike-heavy rows (shift-defi,
//      nuva, monolith-market) fall back to where their TVL puts them.
//
// The discount is the model's judgement call, stated openly — and it is not
// enough on its own: a bridge, a liquid-staking token or a restaked product
// is a wrapped or staked form of a token that already trades, so the board
// does not rank those protocols at all. They are listed separately, with the
// reason, in the dashboard's "Not ranked" section: a radar shows the whole
// sky, with the weather marked, and a launch candidate is a standalone
// protocol whose token does not exist yet. The discount constant stays in the
// model so the sandbox can still price a derivative row if one is ever added.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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
  // 0.25 is the live median market-cap-to-TVL ratio in the sealed snapshot,
  // recomputed at run time by calibrateBaseMultiple; it is the fallback when
  // a snapshot carries no live-token protocol to calibrate against.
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
export const MODEL_VERSION = 'radar-3';

/** The live market's own pricing, computed from the snapshot at run time. */
export interface Calibration {
  /** Live-token protocols carrying both a market cap and a TVL. */
  live_count: number;
  /** Their median market-cap-to-TVL ratio (4 decimals). */
  median_mcap_tvl: number;
  /** The base multiple the board actually prices launches at (median, 2 decimals). */
  base_multiple: number;
}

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
  const median = ratios[Math.floor(ratios.length / 2)]!;
  const base = Math.round(median * 100) / 100;
  return {
    live_count: ratios.length,
    median_mcap_tvl: Math.round(median * 1e4) / 1e4,
    base_multiple: base > 0 ? base : MODEL.base_multiple,
  };
}

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Categories whose product is a wrapped, staked or bridged form of a token that trades. */
export const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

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

/** Everything the dashboard needs: the board, the live set, the not-ranked set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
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

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether the protocol's category marks it as a wrapped / staked / bridged product. */
export function isDerivative(p: SnapshotProtocol): boolean {
  return p.category !== null && DERIVATIVE_CATEGORIES.has(p.category);
}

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

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, standalone (not a wrapped / staked / bridged product), not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isDerivative(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** A pre-token protocol the board does not rank: a wrapped / staked / bridged product of a token that trades. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** The pre-token protocols left off the board, with the reason each one is left off. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && isDerivative(p) && p.category !== 'CEX' && !VERSIONED.test(p.name))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      reason: `A ${p.category ?? 'wrapped / staked / bridged'} product of a token that already trades — not a standalone launch candidate.`,
    }));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  // The watchlist is the floor: every slug on it is ranked. The early radar is
  // every other rankable pre-token protocol — the whole sky, not a top-N cut.
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRankable(p));
  const scored = chosen.map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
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

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page.`;
  return s;
}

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

/** The live-token protocols, by market cap, for the dashboard's Live view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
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
    on_watchlist: row.on_watchlist,
    discounted: row.discounted,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    derivative_discount: row.model.derivative_discount,
  };
}

/** Everything the dashboard renders, from the snapshot. The base multiple is calibrated from the snapshot's own live set before the board is built, so the model the dashboard shows is the model that scored the board. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const calibration = calibrateBaseMultiple(snapshot);
  const effective: ModelConstants = { ...model, base_multiple: calibration.base_multiple };
  const board = buildBoard(snapshot, effective);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const early = board.filter((r) => !r.on_watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: effective,
    model_version: MODEL_VERSION,
    calibration,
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
