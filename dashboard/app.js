// Token Radar — the dashboard script (radar-6).
//
// window.RADAR is the dataset main.ts writes into data.js: the ranked
// board, the live-token comparison set, the not-ranked list, the model
// constants, and the detail view's farm plan for the clicked row.
//
// The detail view's farm plan comes from board.json, fetched once in
// the background — board.json is the same record main.ts wrote, so the
// plan on the page always matches the board. When board.json cannot be
// fetched (the dashboard served on its own), the detail view falls back
// to a plan built from the row's own figures.
//
// The board itself needs no network: every number on the page comes
// from data.js, and every recomputation (the sandbox, the detail view)
// uses the model constants in window.RADAR.model.
(function () {
  "use strict";

  const DATA = window.RADAR;
  if (!DATA || !DATA.rows) {
    document.getElementById("boardBody").innerHTML =
      '<tr><td colspan="10" class="empty">Board data failed to load.</td></tr>';
    return;
  }

  const PARAMS = DATA.model;
  const BOARD = DATA.rows;
  const LIVE_SET = DATA.live || [];
  const LEFT_OUT = DATA.excluded || [];

  const byId = (id) => document.getElementById(id);
  const bound = (value, low, high) => Math.min(high, Math.max(low, value));
  const medianOf = (values) => {
    const ordered = values.slice().sort((a, b) => a - b);
    return ordered[Math.floor(ordered.length / 2)];
  };

  /* ======== how numbers read on the page ======== */

  // Money as the board shows it: one decimal for millions, two for
  // billions — $395.0M, $1.80B. The ".0" stays.
  function fmtMoney(value) {
    if (value == null || !isFinite(value)) return "—";
    const scales = [
      [1e9, 1e9, "B", 2],
      [1e6, 1e6, "M", 1],
      [1e3, 1e3, "K", 1],
    ];
    for (const [floor, divisor, suffix, digits] of scales) {
      if (value >= floor) return "$" + (value / divisor).toFixed(digits) + suffix;
    }
    return "$" + Math.round(value);
  }

  // The short form the sandbox top 10 and the snapshot floor use: the
  // same figures, but a trailing ".0" is dropped ($395M, $50M).
  function fmtMoneyCompact(value) {
    return fmtMoney(value).replace(/\.0([BMK])$/, "$1");
  }

  function fmtChange(value) {
    if (value == null || !isFinite(value)) return "—";
    return (value >= 0 ? "+" : "") + value.toFixed(1) + "%";
  }

  // Launch odds as a percentage: 0.128 reads as 12.8%.
  function fmtOdds(value) {
    if (value == null || !isFinite(value)) return "—";
    return (value * 100).toFixed(1) + "%";
  }

  // 543 days reads as 1.5y; anything under a year reads as days.
  function fmtAge(days) {
    if (days == null) return "—";
    if (days >= 365) return (days / 365).toFixed(1) + "y";
    return days + "d";
  }

  function fmtChains(chains) {
    if (!chains || chains.length === 0) return "—";
    if (chains.length <= 3) return chains.join(", ");
    return chains.slice(0, 3).join(", ") + " +" + (chains.length - 3);
  }

  function cell(text, className) {
    const td = document.createElement("td");
    if (className) td.className = className;
    td.textContent = text;
    return td;
  }

  // A protocol cell: bold name, slug underneath, and a WATCHLIST badge
  // when the snapshot watchlist carries the row.
  function nameCell(row) {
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

  /* ======== the model, recomputed in the browser ======== */

  // One row's implied value from its own figures and a set of
  // constants — the same arithmetic main.ts runs, so the sandbox and the
  // board agree at the model's constants.
  function valueFor(row, constants) {
    const growth =
      1 +
      (constants.growth *
        bound(row.change_7d, PARAMS.growth_floor, PARAMS.growth_cap)) /
        100;
    const age = row.age_days == null ? PARAMS.unknown_age_days : row.age_days;
    const maturitySpan = constants.matYears * 365;
    const maturity =
      PARAMS.maturity_floor +
      PARAMS.maturity_range * (Math.min(age, maturitySpan) / maturitySpan);
    const chains =
      1 + constants.chain * Math.min(row.chains.length, PARAMS.chain_cap);
    const discount = row.discounted ? row.derivative_discount : 1;
    return (
      row.tvl_usd * constants.base * growth * maturity * chains * discount
    );
  }

  function boardParams() {
    return {
      base: PARAMS.base_multiple,
      growth: PARAMS.growth_weight,
      matYears: PARAMS.maturity_days / 365,
      chain: PARAMS.chain_step,
    };
  }

  /* ======== masthead, stats, method, footer ======== */

  function paintHeader() {
    byId("snap").textContent =
      `Snapshot ${DATA.as_of} · ${DATA.source} · floor ${fmtMoneyCompact(DATA.floor_usd)} TVL`;
    byId("pill").textContent =
      `Model ${DATA.model_version} · TVL × ${PARAMS.base_multiple.toFixed(2)}`;
  }

  function paintStats() {
    const top = BOARD[0];
    byId("statTopValue").textContent = fmtMoney(top.implied_value_usd);
    byId("statTopNote").textContent = "Top implied value — " + top.name;
    byId("statAccountedValue").textContent = String(DATA.total_protocols);
    byId("statAccountedNote").textContent =
      `${BOARD.length} ranked · ${DATA.live_size} live · ${DATA.excluded_size} not ranked`;
    byId("statEvValue").textContent = fmtMoney(medianOf(BOARD.map((r) => r.expected_value_usd)));
    byId("statEvNote").textContent = "Median expected value";
    byId("statOddsValue").textContent = fmtOdds(medianOf(BOARD.map((r) => r.odds)));
    byId("statOddsNote").textContent = "Median launch odds";
    byId("accountTotal").textContent = String(DATA.total_protocols);
    byId("accountBoard").textContent = String(BOARD.length);
    byId("accountLive").textContent = String(DATA.live_size);
    byId("accountExcluded").textContent = String(DATA.excluded_size);
  }

  function paintMethod() {
    const v = DATA.validation;
    byId("covWatch").textContent = String(DATA.watchlist_size);
    byId("covEarly").textContent = String(DATA.early_size);
    byId("covBoard").textContent = String(BOARD.length);
    byId("covBoard2").textContent = String(BOARD.length);
    byId("covLive").textContent = String(DATA.live_size);
    byId("covLive2").textContent = String(DATA.live_size);
    byId("covExcluded").textContent = String(DATA.excluded_size);
    byId("covExcluded2").textContent = String(DATA.excluded_size);
    byId("covTotal").textContent = String(DATA.total_protocols);
    let fallback = 0;
    BOARD.forEach((r) => {
      if (r.odds_fallback) fallback += 1;
    });
    byId("oddsCounts").textContent =
      `${DATA.total_protocols - (BOARD.length + DATA.excluded_size)} of ${DATA.total_protocols}`;
    byId("oddsGlobal").textContent = fmtOdds(DATA.global_odds);
    byId("oddsFallback").textContent = String(fallback);
    if (v) {
      byId("valBaseA").textContent = v.fold_a.base_med_ape_pct.toFixed(1) + "%";
      byId("valBaseB").textContent = v.fold_b.base_med_ape_pct.toFixed(1) + "%";
      byId("valMedA").textContent = v.fold_a.train_median.toFixed(2);
      byId("valMedB").textContent = v.fold_b.train_median.toFixed(2);
      byId("valRealA").textContent = v.fold_a.real_growth_med_ape_pct.toFixed(1) + "%";
      byId("valRealB").textContent = v.fold_b.real_growth_med_ape_pct.toFixed(1) + "%";
      byId("valShufA").textContent = v.fold_a.shuffled_growth_med_ape_pct.toFixed(1) + "%";
      byId("valShufB").textContent = v.fold_b.shuffled_growth_med_ape_pct.toFixed(1) + "%";
    }
  }

  function paintFooter() {
    const host = DATA.source.match(/https?:\/\/([^,\s]+)/);
    byId("foot").textContent =
      `Token Radar · model ${DATA.model_version} · snapshot ${DATA.as_of} · source: DefiLlama (${host ? host[1] : "api.llama.fi/protocols"}) · board.json carries ${BOARD.length} rows.`;
  }

  /* ======== filters, sorting, board rows ======== */

  function readFilters() {
    return {
      q: byId("q").value.trim().toLowerCase(),
      cat: byId("cat").value,
      chain: byId("chain").value,
      minTvl: Number(byId("minTvl").value) || 0,
      watchOnly: byId("watchOnly").checked,
      sort: byId("sort").value,
    };
  }

  function filterSort(rows, f) {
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

  function paintBoard() {
    const f = readFilters();
    const rows = filterSort(BOARD, f);
    const body = byId("boardBody");
    body.innerHTML = "";
    if (rows.length === 0) {
      const empty = document.createElement("tr");
      const emptyCell = document.createElement("td");
      emptyCell.colSpan = 10;
      emptyCell.className = "empty";
      emptyCell.textContent = "No protocols match these filters.";
      empty.appendChild(emptyCell);
      body.appendChild(empty);
    }
    rows.forEach((row) => {
      const tr = document.createElement("tr");
      tr.dataset.slug = row.slug;
      tr.appendChild(cell(String(row.rank), "num"));
      tr.appendChild(nameCell(row));
      tr.appendChild(cell(row.category));
      tr.appendChild(cell(fmtChains(row.chains)));
      tr.appendChild(cell(fmtMoney(row.tvl_usd), "num"));
      const change = cell(fmtChange(row.change_7d), "num");
      if (row.change_7d != null) change.classList.add(row.change_7d >= 0 ? "up" : "down");
      tr.appendChild(change);
      tr.appendChild(cell(fmtAge(row.age_days), "num"));
      tr.appendChild(cell(fmtOdds(row.odds), "num"));
      tr.appendChild(cell(fmtMoney(row.expected_value_usd), "num"));
      const implied = cell(fmtMoney(row.implied_value_usd), "num");
      implied.style.fontWeight = "700";
      tr.appendChild(implied);
      body.appendChild(tr);
    });
    byId("boardCount").textContent = `${rows.length} of ${BOARD.length} rows shown`;
    byId("boardNote").textContent =
      "Click a row to open its detail view." +
      (rows.length < BOARD.length ? ` Showing ${rows.length} rows.` : "");
  }

  /* ======== the live set and the not-ranked list ======== */

  function paintLive() {
    const body = byId("liveBody");
    LIVE_SET.forEach((row) => {
      const tr = document.createElement("tr");
      tr.appendChild(nameCell(row));
      tr.appendChild(cell(row.category));
      tr.appendChild(cell(fmtMoney(row.tvl_usd), "num"));
      tr.appendChild(cell(fmtMoney(row.mcap_usd), "num"));
      const ratio =
        row.mcap_usd != null && row.tvl_usd
          ? (row.mcap_usd / row.tvl_usd).toFixed(2) + "×"
          : "—";
      tr.appendChild(cell(ratio, "num"));
      const change = cell(fmtChange(row.change_7d), "num");
      if (row.change_7d != null) change.classList.add(row.change_7d >= 0 ? "up" : "down");
      tr.appendChild(change);
      body.appendChild(tr);
    });
    byId("liveCount").textContent =
      LIVE_SET.length + " protocols — every one in the snapshot that records a token.";
    byId("liveTotal").textContent = String(LIVE_SET.length);
  }

  function paintExcluded() {
    const body = byId("excludedBody");
    LEFT_OUT.forEach((row) => {
      const tr = document.createElement("tr");
      tr.appendChild(nameCell(row));
      tr.appendChild(cell(row.category));
      tr.appendChild(cell(fmtMoney(row.tvl_usd), "num"));
      tr.appendChild(cell(row.reason));
      body.appendChild(tr);
    });
    byId("excludedCount").textContent =
      LEFT_OUT.length + " protocols — every pre-token protocol the board leaves out.";
  }

  /* ======== the model sandbox ======== */

  function sandboxParams() {
    return {
      base: Number(byId("sBase").value),
      growth: Number(byId("sGrowth").value),
      matYears: Number(byId("sMat").value),
      chain: Number(byId("sChain").value),
    };
  }

  function paintSandbox() {
    const c = sandboxParams();
    byId("sBaseVal").textContent = c.base.toFixed(2);
    byId("sGrowthVal").textContent = c.growth.toFixed(2);
    byId("sMatVal").textContent = c.matYears.toFixed(1);
    byId("sChainVal").textContent = c.chain.toFixed(2);
    const scored = BOARD.map((row) => ({ row, value: valueFor(row, c) })).sort(
      (a, b) => b.value - a.value,
    );
    const list = byId("sandboxTop");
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
      value.textContent = fmtMoneyCompact(item.value);
      li.appendChild(label);
      li.appendChild(value);
      list.appendChild(li);
    });
  }

  /* ======== the detail view ======== */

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
  function defaultPlan(row) {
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

  function modelLines(row) {
    const base = row.tvl_usd * PARAMS.base_multiple;
    const lines = [
      "base".padEnd(9) + "= " + fmtMoney(row.tvl_usd) + " × " + PARAMS.base_multiple.toFixed(2) + " = " + fmtMoney(base),
      "growth".padEnd(9) + "= " + fmtChange(row.change_7d) + " → ×" + row.growth_multiplier.toFixed(4),
      "maturity".padEnd(9) + "= " + (row.age_days == null ? "unknown" : row.age_days + "d") + " → ×" + row.maturity_multiplier.toFixed(4),
      "chains".padEnd(9) + "= " + row.chains.length + " → ×" + row.chain_multiplier.toFixed(4),
      "discount".padEnd(9) + "= ×" + row.derivative_discount,
      "implied".padEnd(9) + "= " + fmtMoney(row.implied_value_usd),
      "odds".padEnd(9) + "= " + fmtOdds(row.odds) + " of its category's peers record a token" + (row.odds_fallback ? " (small category — global share)" : ""),
      "expected".padEnd(9) + "= " + fmtMoney(row.implied_value_usd) + " × " + row.odds.toFixed(3) + " = " + fmtMoney(row.expected_value_usd),
    ];
    return lines.join("\n");
  }

  function showDetail(slug) {
    const row = BOARD.find((r) => r.slug === slug) || null;
    if (!row) return;
    boardFetch.then(() => {
      const full = boardBySlug ? boardBySlug[slug] : null;
      const steps = full && full.farm_steps ? full.farm_steps : defaultPlan(row);
      paintDetail(row, steps);
    });
  }

  function paintDetail(row, steps) {
    const card = byId("detailCard");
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
      byId("detail").hidden = true;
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
      ["Implied value", fmtMoney(row.implied_value_usd), true],
      ["Launch odds", fmtOdds(row.odds) + (row.odds_fallback ? " (small category — global share)" : ""), true],
      ["Expected value", fmtMoney(row.expected_value_usd), true],
      ["TVL", fmtMoney(row.tvl_usd), false],
      ["7-day TVL change", fmtChange(row.change_7d), false],
      ["Category", row.category, false],
      ["Chains", row.chains.join(", "), false],
      ["Listed", row.listed_at ? row.listed_at + " (" + fmtAge(row.age_days) + ")" : "—", false],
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
    box.textContent = modelLines(row);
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
          fmtMoney(row.ev_per_hour_usd) +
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

    const below = BOARD.length - row.rank;
    const why = document.createElement("p");
    why.className = "why";
    const ageClause =
      row.age_days == null
        ? ""
        : " and " + fmtAge(row.age_days) + " of listing age";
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
          fmtMoney(row.tvl_usd) +
          " times the base multiple, adjusted for " +
          fmtChange(row.change_7d) +
          " 7-day growth" +
          ageClause +
          ", beats the " +
          below +
          " protocols below it. Its launch odds are " +
          fmtOdds(row.odds) +
          " from its category's peer record, so its expected value is " +
          fmtMoney(row.expected_value_usd) +
          ".",
      ),
    );
    card.appendChild(why);

    byId("detail").hidden = false;
    byId("detail").scrollIntoView({ block: "start" });
  }

  /* ======== filter options, sliders, wiring ======== */

  function fillSelects() {
    const cats = [];
    const chains = [];
    BOARD.forEach((row) => {
      if (cats.indexOf(row.category) === -1) cats.push(row.category);
      row.chains.forEach((chain) => {
        if (chains.indexOf(chain) === -1) chains.push(chain);
      });
    });
    cats.sort();
    chains.sort();
    const catSel = byId("cat");
    cats.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      catSel.appendChild(opt);
    });
    const chainSel = byId("chain");
    chains.forEach((chain) => {
      const opt = document.createElement("option");
      opt.value = chain;
      opt.textContent = chain;
      chainSel.appendChild(opt);
    });
  }

  function resetSliders() {
    byId("sBase").value = String(PARAMS.base_multiple);
    byId("sGrowth").value = String(PARAMS.growth_weight);
    byId("sMat").value = String(PARAMS.maturity_days / 365);
    byId("sChain").value = String(PARAMS.chain_step);
  }

  paintHeader();
  paintStats();
  paintMethod();
  paintFooter();
  fillSelects();
  resetSliders();
  paintBoard();
  paintLive();
  paintExcluded();
  paintSandbox();

  ["q", "cat", "chain", "minTvl", "watchOnly", "sort"].forEach((id) => {
    const input = byId(id);
    input.addEventListener("input", paintBoard);
    input.addEventListener("change", paintBoard);
  });
  ["sBase", "sGrowth", "sMat", "sChain"].forEach((id) => {
    byId(id).addEventListener("input", paintSandbox);
  });
  byId("boardBody").addEventListener("click", (event) => {
    const tr = event.target.closest("tr");
    if (tr && tr.dataset.slug) showDetail(tr.dataset.slug);
  });
})();
