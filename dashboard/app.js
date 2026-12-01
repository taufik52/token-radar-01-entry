// Token Radar — dashboard (radar-6).
//
// This page renders window.RADAR, the dataset main.ts writes into
// data.js: the ranked board, the live-token comparison set, the
// not-ranked list, the model sandbox, and the detail view with its farm
// plan for the clicked row.
//
// The farm plan in the detail view comes from board.json, fetched once
// in the background — board.json is the same record main.ts wrote, so
// the plan on the page always matches the board. If board.json cannot
// be fetched (the dashboard served on its own), the detail view falls
// back to a plan built from the row's own figures.
//
// The board itself needs no network: every number on the page comes
// from data.js, and every recomputation (the sandbox, the detail view)
// uses the model constants in window.RADAR.model.
(function () {
  "use strict";

  const RADAR = window.RADAR;
  if (!RADAR || !RADAR.rows) {
    document.getElementById("boardBody").innerHTML =
      '<tr><td colspan="10" class="empty">Board data failed to load.</td></tr>';
    return;
  }

  const MODEL = RADAR.model;
  const ROWS = RADAR.rows;
  const LIVE = RADAR.live || [];
  const EXCLUDED = RADAR.excluded || [];

  const el = (id) => document.getElementById(id);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  /* ---------- how numbers read on the page ---------- */

  // Money as the board shows it: one decimal for millions, two for
  // billions — $395.0M, $1.80B. The ".0" stays.
  function money(value) {
    if (value == null || !isFinite(value)) return "—";
    if (value >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (value >= 1e6) return "$" + (value / 1e6).toFixed(1) + "M";
    if (value >= 1e3) return "$" + (value / 1e3).toFixed(1) + "K";
    return "$" + Math.round(value);
  }

  // The short form the sandbox top 10 and the snapshot floor use: the
  // same figures, but a trailing ".0" is dropped ($395M, $50M).
  function moneyShort(value) {
    return money(value).replace(/\.0([BMK])$/, "$1");
  }

  function signedPct(value) {
    if (value == null || !isFinite(value)) return "—";
    return (value >= 0 ? "+" : "") + value.toFixed(1) + "%";
  }

  // Launch odds as a percentage: 0.128 reads as 12.8%.
  function pct(value) {
    if (value == null || !isFinite(value)) return "—";
    return (value * 100).toFixed(1) + "%";
  }

  // 543 days reads as 1.5y; anything under a year reads as days.
  function ageText(days) {
    if (days == null) return "—";
    if (days >= 365) return (days / 365).toFixed(1) + "y";
    return days + "d";
  }

  function chainList(chains) {
    if (!chains || chains.length === 0) return "—";
    if (chains.length <= 3) return chains.join(", ");
    return chains.slice(0, 3).join(", ") + " +" + (chains.length - 3);
  }

  function textCell(text, className) {
    const td = document.createElement("td");
    if (className) td.className = className;
    td.textContent = text;
    return td;
  }

  // A protocol cell: bold name, slug underneath, and a WATCHLIST badge
  // when the snapshot watchlist carries the row.
  function protocolCell(row) {
    const td = document.createElement("td");
    const name = document.createElement("div");
    name.className = "proto-name";
    name.textContent = row.name;
    td.appendChild(name);
    const slug = document.createElement("div");
    slug.className = "proto-slug";
    slug.textContent = row.slug;
    if (row.on_watchlist) {
      const badge = document.createElement("span");
      badge.className = "badge-watch";
      badge.textContent = "WATCHLIST";
      slug.appendChild(badge);
    }
    td.appendChild(slug);
    return td;
  }

  /* ---------- the model, recomputed in the browser ---------- */

  // One row's implied value from its own figures and a set of
  // constants — the same arithmetic main.ts runs, so the sandbox and the
  // board agree at the model's constants.
  function impliedValue(row, constants) {
    const growth =
      1 +
      (constants.growth *
        clamp(row.change_7d, MODEL.growth_floor, MODEL.growth_cap)) /
        100;
    const age = row.age_days == null ? MODEL.unknown_age_days : row.age_days;
    const maturityDays = constants.matYears * 365;
    const maturity =
      MODEL.maturity_floor +
      MODEL.maturity_range * (Math.min(age, maturityDays) / maturityDays);
    const chains =
      1 + constants.chain * Math.min(row.chains.length, MODEL.chain_cap);
    const discount = row.discounted ? row.derivative_discount : 1;
    return (
      row.tvl_usd * constants.base * growth * maturity * chains * discount
    );
  }

  function boardConstants() {
    return {
      base: MODEL.base_multiple,
      growth: MODEL.growth_weight,
      matYears: MODEL.maturity_days / 365,
      chain: MODEL.chain_step,
    };
  }

  /* ---------- masthead, stats, method, footer ---------- */

  function renderHeader() {
    el("snap").textContent =
      `Snapshot ${RADAR.as_of} · ${RADAR.source} · floor ${moneyShort(RADAR.floor_usd)} TVL`;
    el("pill").textContent =
      `Model ${RADAR.model_version} · TVL × ${MODEL.base_multiple.toFixed(2)}`;
  }

  function renderStats() {
    const top = ROWS[0];
    el("statTopValue").textContent = money(top.implied_value_usd);
    el("statTopNote").textContent = "Top implied value — " + top.name;
    el("statAccountedValue").textContent = String(RADAR.total_protocols);
    el("statAccountedNote").textContent =
      `${ROWS.length} ranked · ${RADAR.live_size} live · ${RADAR.excluded_size} not ranked`;
    const sortedEv = ROWS.map((r) => r.expected_value_usd).sort((a, b) => a - b);
    el("statEvValue").textContent = money(sortedEv[Math.floor(sortedEv.length / 2)]);
    el("statEvNote").textContent = "Median expected value";
    const sortedOdds = ROWS.map((r) => r.odds).sort((a, b) => a - b);
    el("statOddsValue").textContent = pct(sortedOdds[Math.floor(sortedOdds.length / 2)]);
    el("statOddsNote").textContent = "Median launch odds";
    el("accountTotal").textContent = String(RADAR.total_protocols);
    el("accountBoard").textContent = String(ROWS.length);
    el("accountLive").textContent = String(RADAR.live_size);
    el("accountExcluded").textContent = String(RADAR.excluded_size);
  }

  function renderMethod() {
    const v = RADAR.validation;
    el("covWatch").textContent = String(RADAR.watchlist_size);
    el("covEarly").textContent = String(RADAR.early_size);
    el("covBoard").textContent = String(ROWS.length);
    el("covBoard2").textContent = String(ROWS.length);
    el("covLive").textContent = String(RADAR.live_size);
    el("covLive2").textContent = String(RADAR.live_size);
    el("covExcluded").textContent = String(RADAR.excluded_size);
    el("covExcluded2").textContent = String(RADAR.excluded_size);
    el("covTotal").textContent = String(RADAR.total_protocols);
    let fallback = 0;
    ROWS.forEach((r) => {
      if (r.odds_fallback) fallback += 1;
    });
    el("oddsCounts").textContent =
      `${RADAR.total_protocols - (ROWS.length + RADAR.excluded_size)} of ${RADAR.total_protocols}`;
    el("oddsGlobal").textContent = pct(RADAR.global_odds);
    el("oddsFallback").textContent = String(fallback);
    if (v) {
      el("valBaseA").textContent = v.fold_a.base_med_ape_pct.toFixed(1) + "%";
      el("valBaseB").textContent = v.fold_b.base_med_ape_pct.toFixed(1) + "%";
      el("valMedA").textContent = v.fold_a.train_median.toFixed(2);
      el("valMedB").textContent = v.fold_b.train_median.toFixed(2);
      el("valRealA").textContent = v.fold_a.real_growth_med_ape_pct.toFixed(1) + "%";
      el("valRealB").textContent = v.fold_b.real_growth_med_ape_pct.toFixed(1) + "%";
      el("valShufA").textContent = v.fold_a.shuffled_growth_med_ape_pct.toFixed(1) + "%";
      el("valShufB").textContent = v.fold_b.shuffled_growth_med_ape_pct.toFixed(1) + "%";
    }
  }

  function renderFooter() {
    const host = RADAR.source.match(/https?:\/\/([^,\s]+)/);
    el("foot").textContent =
      `Token Radar · model ${RADAR.model_version} · snapshot ${RADAR.as_of} · source: DefiLlama (${host ? host[1] : "api.llama.fi/protocols"}) · board.json carries ${ROWS.length} rows.`;
  }

  /* ---------- filters, sorting, board rows ---------- */

  function currentFilters() {
    return {
      q: el("q").value.trim().toLowerCase(),
      cat: el("cat").value,
      chain: el("chain").value,
      minTvl: Number(el("minTvl").value) || 0,
      watchOnly: el("watchOnly").checked,
      sort: el("sort").value,
    };
  }

  function applyFilters(rows, f) {
    const out = rows.filter((row) => {
      if (f.q && row.name.toLowerCase().indexOf(f.q) === -1 && row.slug.toLowerCase().indexOf(f.q) === -1) return false;
      if (f.cat && row.category !== f.cat) return false;
      if (f.chain && row.chains.indexOf(f.chain) === -1) return false;
      if (f.minTvl && row.tvl_usd < f.minTvl) return false;
      if (f.watchOnly && !row.on_watchlist) return false;
      return true;
    });
    const by = {
      rank: (a, b) => a.rank - b.rank,
      ev: (a, b) => b.expected_value_usd - a.expected_value_usd,
      odds: (a, b) => b.odds - a.odds,
      tvl: (a, b) => b.tvl_usd - a.tvl_usd,
      growth: (a, b) => b.change_7d - a.change_7d,
      age: (a, b) => {
        if (a.age_days == null) return 1;
        if (b.age_days == null) return -1;
        return b.age_days - a.age_days;
      },
      name: (a, b) => a.name.localeCompare(b.name),
    }[f.sort] || ((a, b) => a.rank - b.rank);
    return out.slice().sort(by);
  }

  function renderBoard() {
    const f = currentFilters();
    const rows = applyFilters(ROWS, f);
    const body = el("boardBody");
    body.innerHTML = "";
    if (rows.length === 0) {
      const empty = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 10;
      cell.className = "empty";
      cell.textContent = "No protocols match these filters.";
      empty.appendChild(cell);
      body.appendChild(empty);
    }
    rows.forEach((row) => {
      const tr = document.createElement("tr");
      tr.dataset.slug = row.slug;
      tr.appendChild(textCell(String(row.rank), "num"));
      tr.appendChild(protocolCell(row));
      tr.appendChild(textCell(row.category));
      tr.appendChild(textCell(chainList(row.chains)));
      tr.appendChild(textCell(money(row.tvl_usd), "num"));
      const change = textCell(signedPct(row.change_7d), "num");
      if (row.change_7d != null) change.classList.add(row.change_7d >= 0 ? "up" : "down");
      tr.appendChild(change);
      tr.appendChild(textCell(ageText(row.age_days), "num"));
      tr.appendChild(textCell(pct(row.odds), "num"));
      tr.appendChild(textCell(money(row.expected_value_usd), "num"));
      const implied = textCell(money(row.implied_value_usd), "num");
      implied.style.fontWeight = "700";
      tr.appendChild(implied);
      body.appendChild(tr);
    });
    el("boardCount").textContent = `${rows.length} of ${ROWS.length} rows shown`;
    el("boardNote").textContent =
      "Click a row to open its detail view." +
      (rows.length < ROWS.length ? ` Showing ${rows.length} rows.` : "");
  }

  /* ---------- the live set and the not-ranked list ---------- */

  function renderLive() {
    const body = el("liveBody");
    LIVE.forEach((row) => {
      const tr = document.createElement("tr");
      tr.appendChild(protocolCell(row));
      tr.appendChild(textCell(row.category));
      tr.appendChild(textCell(money(row.tvl_usd), "num"));
      tr.appendChild(textCell(money(row.mcap_usd), "num"));
      const ratio =
        row.mcap_usd != null && row.tvl_usd
          ? (row.mcap_usd / row.tvl_usd).toFixed(2) + "×"
          : "—";
      tr.appendChild(textCell(ratio, "num"));
      const change = textCell(signedPct(row.change_7d), "num");
      if (row.change_7d != null) change.classList.add(row.change_7d >= 0 ? "up" : "down");
      tr.appendChild(change);
      body.appendChild(tr);
    });
    el("liveCount").textContent =
      LIVE.length + " protocols — every one in the snapshot that records a token.";
    el("liveTotal").textContent = String(LIVE.length);
  }

  function renderExcluded() {
    const body = el("excludedBody");
    EXCLUDED.forEach((row) => {
      const tr = document.createElement("tr");
      tr.appendChild(protocolCell(row));
      tr.appendChild(textCell(row.category));
      tr.appendChild(textCell(money(row.tvl_usd), "num"));
      tr.appendChild(textCell(row.reason));
      body.appendChild(tr);
    });
    el("excludedCount").textContent =
      EXCLUDED.length + " protocols — every pre-token protocol the board leaves out.";
  }

  /* ---------- the model sandbox ---------- */

  function sandboxConstants() {
    return {
      base: Number(el("sBase").value),
      growth: Number(el("sGrowth").value),
      matYears: Number(el("sMat").value),
      chain: Number(el("sChain").value),
    };
  }

  function renderSandbox() {
    const c = sandboxConstants();
    el("sBaseVal").textContent = c.base.toFixed(2);
    el("sGrowthVal").textContent = c.growth.toFixed(2);
    el("sMatVal").textContent = c.matYears.toFixed(1);
    el("sChainVal").textContent = c.chain.toFixed(2);
    const scored = ROWS.map((row) => ({ row, value: impliedValue(row, c) })).sort(
      (a, b) => b.value - a.value,
    );
    const list = el("sandboxTop");
    list.innerHTML = "";
    scored.slice(0, 10).forEach((item) => {
      const li = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = item.row.name + " ";
      const rank = document.createElement("span");
      rank.className = "board-rank";
      rank.textContent = "(board #" + item.row.rank + ")";
      label.appendChild(rank);
      const value = document.createElement("span");
      value.className = "sandbox-value";
      value.textContent = moneyShort(item.value);
      li.appendChild(label);
      li.appendChild(value);
      list.appendChild(li);
    });
  }

  /* ---------- the detail view ---------- */

  // The full board record, fetched once in the background. Its farm
  // steps are the same strings main.ts wrote to board.json.
  let boardBySlug = null;
  const boardFetch = fetch("../board.json")
    .then((res) => (res.ok ? res.json() : null))
    .then((doc) => {
      if (!doc || !doc.rows) return null;
      const map = {};
      doc.rows.forEach((row) => {
        map[row.slug] = row;
      });
      boardBySlug = map;
      return map;
    })
    .catch(() => null);

  // The plan used only when board.json cannot be fetched: the same six
  // steps, built from the row's own name and first chain.
  function fallbackPlan(row) {
    const chain = row.chains && row.chains[0] ? row.chains[0] : "its main chain";
    return [
      "Open a fresh wallet for this farm only, fund it with $220, and store its seed phrase offline where nobody else can read it. Cost: about $3 of gas to fund it. Time: 10 minutes.",
      "Allocate $200 to a " + row.name + " vault on " + chain + " and hold the vault shares. Cost: $200 of capital plus about $10 of gas. Time: 20 minutes to set up.",
      "Reallocate a small amount between " + row.name + " vaults on " + chain + ", so the wallet shows repeated use instead of one deposit. Cost: about $2 of gas a week. Time: 10 minutes a week.",
      "Leave the position untouched for at least 30 days, so it is counted in several snapshots instead of one. Cost: the $200 stays locked in the position. Time: 30 days.",
      "When a claim opens, go to the protocol's own site or its official announcement and claim only from the link it publishes; never pay anyone to claim for you. Cost: no fee to check, and a claim never asks for payment. Time: 10 minutes.",
      "Log the wallet address, the dates and every transaction hash, so you can repeat the farm or unwind it without guessing. Cost: nothing but the log. Time: 5 minutes.",
    ];
  }

  function modelBlock(row) {
    const base = row.tvl_usd * MODEL.base_multiple;
    const lines = [
      "base".padEnd(9) + "= " + money(row.tvl_usd) + " × " + MODEL.base_multiple.toFixed(2) + " = " + money(base),
      "growth".padEnd(9) + "= " + signedPct(row.change_7d) + " → ×" + row.growth_multiplier.toFixed(4),
      "maturity".padEnd(9) + "= " + (row.age_days == null ? "unknown" : row.age_days + "d") + " → ×" + row.maturity_multiplier.toFixed(4),
      "chains".padEnd(9) + "= " + row.chains.length + " → ×" + row.chain_multiplier.toFixed(4),
      "discount".padEnd(9) + "= ×" + row.derivative_discount,
      "implied".padEnd(9) + "= " + money(row.implied_value_usd),
      "odds".padEnd(9) + "= " + pct(row.odds) + " of its category's peers record a token" + (row.odds_fallback ? " (small category — global share)" : ""),
      "expected".padEnd(9) + "= " + money(row.implied_value_usd) + " × " + row.odds.toFixed(3) + " = " + money(row.expected_value_usd),
    ];
    return lines.join("\n");
  }

  function openDetail(slug) {
    let row = null;
    for (let i = 0; i < ROWS.length; i += 1) {
      if (ROWS[i].slug === slug) {
        row = ROWS[i];
        break;
      }
    }
    if (!row) return;
    boardFetch.then(() => {
      const full = boardBySlug ? boardBySlug[slug] : null;
      const steps = full && full.farm_steps ? full.farm_steps : fallbackPlan(row);
      renderDetail(row, steps);
    });
  }

  function renderDetail(row, steps) {
    const card = el("detailCard");
    card.innerHTML = "";

    const head = document.createElement("div");
    head.className = "detail-head";
    const title = document.createElement("h3");
    title.textContent = "#" + row.rank + " — " + row.name;
    const close = document.createElement("button");
    close.className = "close-btn";
    close.type = "button";
    close.textContent = "Close ×";
    close.addEventListener("click", () => {
      el("detail").hidden = true;
    });
    head.appendChild(title);
    head.appendChild(close);
    card.appendChild(head);

    const cols = document.createElement("div");
    cols.className = "detail-cols";

    const facts = document.createElement("div");
    const factsTitle = document.createElement("div");
    factsTitle.className = "facts-title";
    factsTitle.textContent = "Facts";
    facts.appendChild(factsTitle);
    const factRows = [
      ["Implied value", money(row.implied_value_usd), true],
      ["Launch odds", pct(row.odds) + (row.odds_fallback ? " (small category — global share)" : ""), true],
      ["Expected value", money(row.expected_value_usd), true],
      ["TVL", money(row.tvl_usd), false],
      ["7-day TVL change", signedPct(row.change_7d), false],
      ["Category", row.category, false],
      ["Chains", row.chains.join(", "), false],
      ["Listed", row.listed_at ? row.listed_at + " (" + ageText(row.age_days) + ")" : "—", false],
      ["Token status", "Records no token" + (row.on_watchlist ? " · on the watchlist" : ""), false],
    ];
    factRows.forEach((fact) => {
      const line = document.createElement("div");
      line.className = "fact-row";
      const label = document.createElement("span");
      label.className = "fact-label";
      label.textContent = fact[0];
      const value = document.createElement("span");
      value.className = "fact-value" + (fact[2] ? " strong" : "");
      value.textContent = fact[1];
      line.appendChild(label);
      line.appendChild(value);
      facts.appendChild(line);
    });
    cols.appendChild(facts);

    const model = document.createElement("div");
    const modelTitle = document.createElement("div");
    modelTitle.className = "model-title";
    modelTitle.textContent = "The model, step by step";
    model.appendChild(modelTitle);
    const box = document.createElement("div");
    box.className = "model-box";
    box.textContent = modelBlock(row);
    model.appendChild(box);
    cols.appendChild(model);

    card.appendChild(cols);

    const farmTitle = document.createElement("h3");
    farmTitle.textContent = "How to farm it";
    card.appendChild(farmTitle);

    const verdict = document.createElement("p");
    verdict.className = "why";
    const verdictStrong = document.createElement("strong");
    verdictStrong.textContent = "Farm verdict: ";
    verdict.appendChild(verdictStrong);
    verdict.appendChild(
      document.createTextNode(
        "$" +
          row.farm_cost_usd +
          " in all (capital plus gas), " +
          row.farm_active_hours +
          " active hours, " +
          money(row.ev_per_hour_usd) +
          " of expected value per active hour. Hold days are passive and are not counted in the hours.",
      ),
    );
    card.appendChild(verdict);

    const farm = document.createElement("ol");
    farm.className = "farm";
    steps.forEach((step) => {
      const li = document.createElement("li");
      li.textContent = step;
      farm.appendChild(li);
    });
    card.appendChild(farm);

    const below = ROWS.length - row.rank;
    const why = document.createElement("p");
    why.className = "why";
    const ageClause =
      row.age_days == null
        ? ""
        : " and " + ageText(row.age_days) + " of listing age";
    why.innerHTML = "";
    const whyStrong = document.createElement("strong");
    whyStrong.textContent = "Why this rank: ";
    why.appendChild(whyStrong);
    why.appendChild(
      document.createTextNode(
        row.name +
          " sits at #" +
          row.rank +
          " because its TVL of " +
          money(row.tvl_usd) +
          " times the base multiple, adjusted for " +
          signedPct(row.change_7d) +
          " 7-day growth" +
          ageClause +
          ", beats the " +
          below +
          " protocols below it. Its launch odds are " +
          pct(row.odds) +
          " from its category's peer record, so its expected value is " +
          money(row.expected_value_usd) +
          ".",
      ),
    );
    card.appendChild(why);

    el("detail").hidden = false;
    el("detail").scrollIntoView({ block: "start" });
  }

  /* ---------- filter options, sliders, wiring ---------- */

  function fillOptions() {
    const cats = [];
    const chains = [];
    ROWS.forEach((row) => {
      if (cats.indexOf(row.category) === -1) cats.push(row.category);
      row.chains.forEach((chain) => {
        if (chains.indexOf(chain) === -1) chains.push(chain);
      });
    });
    cats.sort();
    chains.sort();
    const catSel = el("cat");
    cats.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      catSel.appendChild(opt);
    });
    const chainSel = el("chain");
    chains.forEach((chain) => {
      const opt = document.createElement("option");
      opt.value = chain;
      opt.textContent = chain;
      chainSel.appendChild(opt);
    });
  }

  function initSliders() {
    el("sBase").value = String(MODEL.base_multiple);
    el("sGrowth").value = String(MODEL.growth_weight);
    el("sMat").value = String(MODEL.maturity_days / 365);
    el("sChain").value = String(MODEL.chain_step);
  }

  renderHeader();
  renderStats();
  renderMethod();
  renderFooter();
  fillOptions();
  initSliders();
  renderBoard();
  renderLive();
  renderExcluded();
  renderSandbox();

  ["q", "cat", "chain", "minTvl", "watchOnly", "sort"].forEach((id) => {
    const input = el(id);
    input.addEventListener("input", renderBoard);
    input.addEventListener("change", renderBoard);
  });
  ["sBase", "sGrowth", "sMat", "sChain"].forEach((id) => {
    el(id).addEventListener("input", renderSandbox);
  });
  el("boardBody").addEventListener("click", (event) => {
    const tr = event.target.closest("tr");
    if (tr && tr.dataset.slug) openDetail(tr.dataset.slug);
  });
})();
