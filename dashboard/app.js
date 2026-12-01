// Token Radar — dashboard.
//
// Renders window.RADAR (written by main.ts into data.js): the ranked
// board, the live-token comparison set, the not-ranked list, the model
// sandbox, and the per-row detail view with its farm plan.
//
// The detail view's farm plan comes from board.json, which this page
// fetches in the background once it loads: board.json is the same record
// main.ts wrote, so the plan on the page always matches the board. If
// board.json cannot be fetched (the dashboard served on its own), the
// detail view falls back to a plan built from the row's own figures.
//
// No network call here is needed for the board itself: every number on
// the page comes from data.js, and every recomputation (sandbox, detail)
// uses the model constants in window.RADAR.model.
(function () {
  "use strict";

  var RADAR = window.RADAR;
  if (!RADAR || !RADAR.rows) {
    document.getElementById("boardBody").innerHTML =
      '<tr><td colspan="10" class="empty">Board data failed to load.</td></tr>';
    return;
  }

  var MODEL = RADAR.model;
  var ROWS = RADAR.rows;
  var LIVE = RADAR.live || [];
  var EXCLUDED = RADAR.excluded || [];

  /* ---------------- formatting ---------------- */

  // Money as the board shows it: always one decimal for millions, two
  // for billions — $395.0M, $376.0M, $1.80B. The ".0" stays.
  function money(value) {
    if (value == null || !isFinite(value)) return "—";
    if (value >= 1e9) return "$" + (value / 1e9).toFixed(2) + "B";
    if (value >= 1e6) return "$" + (value / 1e6).toFixed(1) + "M";
    if (value >= 1e3) return "$" + (value / 1e3).toFixed(1) + "K";
    return "$" + Math.round(value);
  }

  // The compact form the sandbox top 10 and the snapshot floor use:
  // the same figures, but a trailing ".0" is dropped ($395M, $50M).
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

  function clamp(value, low, high) {
    return Math.min(high, Math.max(low, value));
  }

  function el(id) {
    return document.getElementById(id);
  }

  function textCell(text, className) {
    var td = document.createElement("td");
    if (className) td.className = className;
    td.textContent = text;
    return td;
  }

  // A protocol cell: bold name, slug underneath, WATCHLIST badge when the
  // snapshot watchlist carries it.
  function protocolCell(row) {
    var td = document.createElement("td");
    var name = document.createElement("div");
    name.className = "proto-name";
    name.textContent = row.name;
    td.appendChild(name);
    var slug = document.createElement("div");
    slug.className = "proto-slug";
    slug.textContent = row.slug;
    if (row.on_watchlist) {
      var badge = document.createElement("span");
      badge.className = "badge-watch";
      badge.textContent = "WATCHLIST";
      slug.appendChild(badge);
    }
    td.appendChild(slug);
    return td;
  }

  /* ---------------- the model, in the browser ---------------- */

  // Recompute one row's implied value from its own figures and a set of
  // constants — the same arithmetic main.ts runs, so the sandbox and the
  // board agree at the model's constants.
  function impliedValue(row, constants) {
    var growth =
      1 +
      constants.growth *
        clamp(row.change_7d, MODEL.growth_floor, MODEL.growth_cap) /
        100;
    var age = row.age_days == null ? MODEL.unknown_age_days : row.age_days;
    var maturityDays = constants.matYears * 365;
    var maturity =
      MODEL.maturity_floor +
      MODEL.maturity_range * (Math.min(age, maturityDays) / maturityDays);
    var chains =
      1 + constants.chain * Math.min(row.chains.length, MODEL.chain_cap);
    var discount = row.discounted ? row.derivative_discount : 1;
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

  /* ---------------- header, stats, footer ---------------- */

  function renderHeader() {
    el("snap").textContent =
      "Snapshot " +
      RADAR.as_of +
      " · " +
      RADAR.source +
      " · floor " +
      moneyShort(RADAR.floor_usd) +
      " TVL";
    el("pill").textContent =
      "Model " + RADAR.model_version + " · TVL × " + MODEL.base_multiple.toFixed(2);
  }

  function renderStats() {
    var top = ROWS[0];
    el("statTopValue").textContent = money(top.implied_value_usd);
    el("statTopNote").textContent = "Top implied value — " + top.name;
    el("statAccountedValue").textContent = String(RADAR.total_protocols);
    el("statAccountedNote").textContent =
      ROWS.length + " ranked · " + RADAR.live_size + " live · " + RADAR.excluded_size + " not ranked";
    var sortedEv = ROWS.map(function (r) {
      return r.expected_value_usd;
    }).sort(function (a, b) {
      return a - b;
    });
    el("statEvValue").textContent = money(sortedEv[Math.floor(sortedEv.length / 2)]);
    el("statEvNote").textContent = "Median expected value";
    var sortedOdds = ROWS.map(function (r) {
      return r.odds;
    }).sort(function (a, b) {
      return a - b;
    });
    el("statOddsValue").textContent = pct(sortedOdds[Math.floor(sortedOdds.length / 2)]);
    el("statOddsNote").textContent = "Median launch odds";
    el("accountTotal").textContent = String(RADAR.total_protocols);
    el("accountBoard").textContent = String(ROWS.length);
    el("accountLive").textContent = String(RADAR.live_size);
    el("accountExcluded").textContent = String(RADAR.excluded_size);
  }

  function renderMethod() {
    var v = RADAR.validation;
    el("covWatch").textContent = String(RADAR.watchlist_size);
    el("covEarly").textContent = String(RADAR.early_size);
    el("covBoard").textContent = String(ROWS.length);
    el("covBoard2").textContent = String(ROWS.length);
    el("covLive").textContent = String(RADAR.live_size);
    el("covLive2").textContent = String(RADAR.live_size);
    el("covExcluded").textContent = String(RADAR.excluded_size);
    el("covExcluded2").textContent = String(RADAR.excluded_size);
    el("covTotal").textContent = String(RADAR.total_protocols);
    var fallback = 0;
    ROWS.forEach(function (r) {
      if (r.odds_fallback) fallback += 1;
    });
    el("oddsCounts").textContent =
      String(RADAR.total_protocols - (ROWS.length + RADAR.excluded_size)) +
      " of " + RADAR.total_protocols;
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
    var host = RADAR.source.match(/https?:\/\/([^,\s]+)/);
    el("foot").textContent =
      "Token Radar · model " +
      RADAR.model_version +
      " · snapshot " +
      RADAR.as_of +
      " · source: DefiLlama (" +
      (host ? host[1] : "api.llama.fi/protocols") +
      ") · board.json carries " +
      ROWS.length +
      " rows.";
  }

  /* ---------------- the board ---------------- */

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
    var out = rows.filter(function (row) {
      if (f.q && row.name.toLowerCase().indexOf(f.q) === -1 && row.slug.toLowerCase().indexOf(f.q) === -1) return false;
      if (f.cat && row.category !== f.cat) return false;
      if (f.chain && row.chains.indexOf(f.chain) === -1) return false;
      if (f.minTvl && row.tvl_usd < f.minTvl) return false;
      if (f.watchOnly && !row.on_watchlist) return false;
      return true;
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      ev: function (a, b) { return b.expected_value_usd - a.expected_value_usd; },
      odds: function (a, b) { return b.odds - a.odds; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return b.change_7d - a.change_7d; },
      age: function (a, b) {
        if (a.age_days == null) return 1;
        if (b.age_days == null) return -1;
        return b.age_days - a.age_days;
      },
      name: function (a, b) { return a.name.localeCompare(b.name); },
    }[f.sort] || function (a, b) { return a.rank - b.rank; };
    return out.slice().sort(by);
  }

  function renderBoard() {
    var f = currentFilters();
    var rows = applyFilters(ROWS, f);
    var body = el("boardBody");
    body.innerHTML = "";
    if (rows.length === 0) {
      var empty = document.createElement("tr");
      var cell = document.createElement("td");
      cell.colSpan = 10;
      cell.className = "empty";
      cell.textContent = "No protocols match these filters.";
      empty.appendChild(cell);
      body.appendChild(empty);
    }
    rows.forEach(function (row) {
      var tr = document.createElement("tr");
      tr.dataset.slug = row.slug;
      tr.appendChild(textCell(String(row.rank), "num"));
      tr.appendChild(protocolCell(row));
      tr.appendChild(textCell(row.category));
      tr.appendChild(textCell(chainList(row.chains)));
      tr.appendChild(textCell(money(row.tvl_usd), "num"));
      var change = textCell(signedPct(row.change_7d), "num");
      if (row.change_7d != null) change.classList.add(row.change_7d >= 0 ? "up" : "down");
      tr.appendChild(change);
      tr.appendChild(textCell(ageText(row.age_days), "num"));
      tr.appendChild(textCell(pct(row.odds), "num"));
      tr.appendChild(textCell(money(row.expected_value_usd), "num"));
      var implied = textCell(money(row.implied_value_usd), "num");
      implied.style.fontWeight = "700";
      tr.appendChild(implied);
      body.appendChild(tr);
    });
    el("boardCount").textContent =
      rows.length + " of " + ROWS.length + " rows shown";
    el("boardNote").textContent =
      "Click a row to open its detail view." +
      (rows.length < ROWS.length ? " Showing " + rows.length + " rows." : "");
  }

  /* ---------------- live set & not ranked ---------------- */

  function renderLive() {
    var body = el("liveBody");
    LIVE.forEach(function (row) {
      var tr = document.createElement("tr");
      tr.appendChild(protocolCell(row));
      tr.appendChild(textCell(row.category));
      tr.appendChild(textCell(money(row.tvl_usd), "num"));
      tr.appendChild(textCell(money(row.mcap_usd), "num"));
      var ratio =
        row.mcap_usd != null && row.tvl_usd
          ? (row.mcap_usd / row.tvl_usd).toFixed(2) + "×"
          : "—";
      tr.appendChild(textCell(ratio, "num"));
      var change = textCell(signedPct(row.change_7d), "num");
      if (row.change_7d != null) change.classList.add(row.change_7d >= 0 ? "up" : "down");
      tr.appendChild(change);
      body.appendChild(tr);
    });
    el("liveCount").textContent =
      LIVE.length + " protocols — every one in the snapshot that records a token.";
    el("liveTotal").textContent = String(LIVE.length);
  }

  function renderExcluded() {
    var body = el("excludedBody");
    EXCLUDED.forEach(function (row) {
      var tr = document.createElement("tr");
      tr.appendChild(protocolCell(row));
      tr.appendChild(textCell(row.category));
      tr.appendChild(textCell(money(row.tvl_usd), "num"));
      tr.appendChild(textCell(row.reason));
      body.appendChild(tr);
    });
    el("excludedCount").textContent =
      EXCLUDED.length + " protocols — every pre-token protocol the board leaves out.";
  }

  /* ---------------- model sandbox ---------------- */

  function sandboxConstants() {
    return {
      base: Number(el("sBase").value),
      growth: Number(el("sGrowth").value),
      matYears: Number(el("sMat").value),
      chain: Number(el("sChain").value),
    };
  }

  function renderSandbox() {
    var c = sandboxConstants();
    el("sBaseVal").textContent = c.base.toFixed(2);
    el("sGrowthVal").textContent = c.growth.toFixed(2);
    el("sMatVal").textContent = c.matYears.toFixed(1);
    el("sChainVal").textContent = c.chain.toFixed(2);
    var scored = ROWS.map(function (row) {
      return { row: row, value: impliedValue(row, c) };
    }).sort(function (a, b) {
      return b.value - a.value;
    });
    var list = el("sandboxTop");
    list.innerHTML = "";
    scored.slice(0, 10).forEach(function (item) {
      var li = document.createElement("li");
      var label = document.createElement("span");
      label.textContent = item.row.name + " ";
      var rank = document.createElement("span");
      rank.className = "board-rank";
      rank.textContent = "(board #" + item.row.rank + ")";
      label.appendChild(rank);
      var value = document.createElement("span");
      value.className = "sandbox-value";
      value.textContent = moneyShort(item.value);
      li.appendChild(label);
      li.appendChild(value);
      list.appendChild(li);
    });
  }

  /* ---------------- detail view ---------------- */

  // The full board record, fetched once in the background. Its farm
  // steps are the same strings main.ts wrote to board.json.
  var boardBySlug = null;
  var boardFetch = fetch("../board.json")
    .then(function (res) {
      return res.ok ? res.json() : null;
    })
    .then(function (doc) {
      if (!doc || !doc.rows) return null;
      var map = {};
      doc.rows.forEach(function (row) {
        map[row.slug] = row;
      });
      boardBySlug = map;
      return map;
    })
    .catch(function () {
      return null;
    });

  // The plan used only when board.json cannot be fetched: the same six
  // steps, built from the row's own name and first chain.
  function fallbackPlan(row) {
    var chain = row.chains && row.chains[0] ? row.chains[0] : "its main chain";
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
    var base = row.tvl_usd * MODEL.base_multiple;
    var lines = [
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
    var row = null;
    for (var i = 0; i < ROWS.length; i += 1) {
      if (ROWS[i].slug === slug) {
        row = ROWS[i];
        break;
      }
    }
    if (!row) return;
    boardFetch.then(function () {
      var full = boardBySlug ? boardBySlug[slug] : null;
      var steps = full && full.farm_steps ? full.farm_steps : fallbackPlan(row);
      renderDetail(row, steps);
    });
  }

  function renderDetail(row, steps) {
    var card = el("detailCard");
    card.innerHTML = "";

    var head = document.createElement("div");
    head.className = "detail-head";
    var title = document.createElement("h3");
    title.textContent = "#" + row.rank + " — " + row.name;
    var close = document.createElement("button");
    close.className = "close-btn";
    close.type = "button";
    close.textContent = "Close ×";
    close.addEventListener("click", function () {
      el("detail").hidden = true;
    });
    head.appendChild(title);
    head.appendChild(close);
    card.appendChild(head);

    var cols = document.createElement("div");
    cols.className = "detail-cols";

    var facts = document.createElement("div");
    var factsTitle = document.createElement("div");
    factsTitle.className = "facts-title";
    factsTitle.textContent = "Facts";
    facts.appendChild(factsTitle);
    var factRows = [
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
    factRows.forEach(function (fact) {
      var line = document.createElement("div");
      line.className = "fact-row";
      var label = document.createElement("span");
      label.className = "fact-label";
      label.textContent = fact[0];
      var value = document.createElement("span");
      value.className = "fact-value" + (fact[2] ? " strong" : "");
      value.textContent = fact[1];
      line.appendChild(label);
      line.appendChild(value);
      facts.appendChild(line);
    });
    cols.appendChild(facts);

    var model = document.createElement("div");
    var modelTitle = document.createElement("div");
    modelTitle.className = "model-title";
    modelTitle.textContent = "The model, step by step";
    model.appendChild(modelTitle);
    var box = document.createElement("div");
    box.className = "model-box";
    box.textContent = modelBlock(row);
    model.appendChild(box);
    cols.appendChild(model);

    card.appendChild(cols);

    var farmTitle = document.createElement("h3");
    farmTitle.textContent = "How to farm it";
    card.appendChild(farmTitle);

    var verdict = document.createElement("p");
    verdict.className = "why";
    var verdictStrong = document.createElement("strong");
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

    var farm = document.createElement("ol");
    farm.className = "farm";
    steps.forEach(function (step) {
      var li = document.createElement("li");
      li.textContent = step;
      farm.appendChild(li);
    });
    card.appendChild(farm);

    var below = ROWS.length - row.rank;
    var why = document.createElement("p");
    why.className = "why";
    var ageClause =
      row.age_days == null
        ? ""
        : " and " + ageText(row.age_days) + " of listing age";
    why.innerHTML = "";
    var whyStrong = document.createElement("strong");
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

  /* ---------------- filter options & wiring ---------------- */

  function fillOptions() {
    var cats = [];
    var chains = [];
    ROWS.forEach(function (row) {
      if (cats.indexOf(row.category) === -1) cats.push(row.category);
      row.chains.forEach(function (chain) {
        if (chains.indexOf(chain) === -1) chains.push(chain);
      });
    });
    cats.sort();
    chains.sort();
    var catSel = el("cat");
    cats.forEach(function (cat) {
      var opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      catSel.appendChild(opt);
    });
    var chainSel = el("chain");
    chains.forEach(function (chain) {
      var opt = document.createElement("option");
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

  ["q", "cat", "chain", "minTvl", "watchOnly", "sort"].forEach(function (id) {
    var input = el(id);
    input.addEventListener("input", renderBoard);
    input.addEventListener("change", renderBoard);
  });
  ["sBase", "sGrowth", "sMat", "sChain"].forEach(function (id) {
    el(id).addEventListener("input", renderSandbox);
  });
  el("boardBody").addEventListener("click", function (event) {
    var tr = event.target.closest("tr");
    if (tr && tr.dataset.slug) openDetail(tr.dataset.slug);
  });
})();
