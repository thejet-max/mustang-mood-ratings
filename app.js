/* Mustang Mood Ratings: the installable app.
 *
 * Two layers:
 *   - the app shell (this outer part): loads data/ratings.json, tabs,
 *     offline badge, update prompt, install help, share links;
 *   - the dashboard (boot(D) below): carried over from the Mac's
 *     dashboard template line for line. The projection math in there is
 *     the model's published formula and is not to be edited here.
 *
 * The dashboard section came from pony-up-ratings/web/
 * dashboard_template.html. If that page changes, port the change here.
 */
(function () {
  "use strict";

  const DATA_URL = "data/ratings.json";
  const TABS = ["matchup", "slate", "graded", "polls", "playoff", "teams", "about"];
  const $ = id => document.getElementById(id);

  let current = null;            // the payload on screen
  let swReg = null;
  let wantReload = false;

  // ------------------------------------------------------------ storage
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
  };

  // ------------------------------------------------------------- sheets
  function syncSheets() {
    const any = !$("install-banner").hidden || !$("update-toast").hidden;
    document.body.classList.toggle("has-sheet", any);
  }

  // --------------------------------------------------- freshness stamp
  function fmtDate(iso) {
    if (!iso) return "unknown";
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  function setFresh(D, offline) {
    $("fresh").textContent = `Through ${D.weekLabel} · updated ${fmtDate(D.generatedAt)}`;
    setOffline(offline);
  }
  function setOffline(on) {
    $("offline-badge").hidden = !on;
  }

  // ---------------------------------------------------------- loading
  // The service worker answers network-first and marks a fallback copy
  // with X-TMM-Source: cache, which is what drives the Offline badge.
  async function fetchRatings() {
    const r = await fetch(DATA_URL, { cache: "no-store" });
    if (!r.ok) throw new Error(`ratings.json: HTTP ${r.status}`);
    const D = await r.json();
    return { D, fromCache: r.headers.get("X-TMM-Source") === "cache" };
  }

  function showStatus(text) {
    const el = $("status-msg");
    el.textContent = text;
    el.hidden = false;
  }

  let starting = null;
  function start() {
    if (!starting) starting = load().finally(() => { if (!current) starting = null; });
    return starting;
  }
  async function load() {
    let got;
    try {
      got = await fetchRatings();
    } catch (e) {
      $("fresh").textContent = "No ratings loaded";
      setOffline(!navigator.onLine);
      showStatus(navigator.onLine
        ? "The ratings could not be loaded. Pull down or reopen the app to try again."
        : "You're offline, and no ratings have been saved on this device yet. " +
          "Open the app once with a connection and they'll be here next time.");
      return;
    }
    current = got.D;
    $("status-msg").hidden = true;
    setFresh(current, got.fromCache || !navigator.onLine);
    $("app").hidden = false;
    boot(current);
    initTabs();
  }

  // When the app comes back to the front, or the connection returns,
  // see whether newer ratings have been published.
  async function recheck() {
    if (!current) return start();
    if (swReg) swReg.update().catch(() => {});
    try {
      const { D, fromCache } = await fetchRatings();
      if (fromCache) { setOffline(true); return; }
      setOffline(!navigator.onLine);
      if (D.generatedAt !== current.generatedAt) showUpdate();
    } catch (e) {
      setOffline(true);
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") recheck();
  });
  window.addEventListener("online", recheck);
  window.addEventListener("offline", () => setOffline(true));

  // --------------------------------------------- update ("new ratings")
  function showUpdate() {
    $("update-toast").hidden = false;
    syncSheets();
  }
  $("update-toast").addEventListener("click", () => {
    $("update-toast").textContent = "Refreshing…";
    if (swReg && swReg.waiting) {
      wantReload = true;
      swReg.waiting.postMessage({ type: "SKIP_WAITING" });
      setTimeout(() => location.reload(), 3000);   // belt and braces
    } else {
      location.reload();
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (wantReload) { wantReload = false; location.reload(); }
    });
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js", { scope: "./" }).then(reg => {
        swReg = reg;
        // Only an UPDATE gets the prompt: on a first visit there is no
        // controller yet and nothing old to replace.
        if (reg.waiting && navigator.serviceWorker.controller) showUpdate();
        reg.addEventListener("updatefound", () => {
          const w = reg.installing;
          if (!w) return;
          w.addEventListener("statechange", () => {
            if (w.state === "installed" && navigator.serviceWorker.controller) showUpdate();
          });
        });
      }).catch(() => { /* still works online without it */ });
    });
  }

  // ------------------------------------------------------ install help
  (function installHelp() {
    const ua = navigator.userAgent;
    const iOS = /iPhone|iPod|iPad/.test(ua) ||
                (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const safari = /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|DuckDuckGo/.test(ua);
    const installed = navigator.standalone === true ||
                      window.matchMedia("(display-mode: standalone)").matches;
    if (!iOS || !safari || installed || store.get("tmm.installDismissed") === "1") return;
    $("install-banner").hidden = false;
    syncSheets();
    $("install-close").addEventListener("click", () => {
      $("install-banner").hidden = true;
      store.set("tmm.installDismissed", "1");
      syncSheets();
    });
  })();

  // -------------------------------------------------------------- tabs
  // The hash says which tab is open: #slate, #polls, ... A matchup link
  // carries the matchup too: #matchup?a=SMU&b=TCU&venue=neutral
  function tabFromHash() {
    const name = location.hash.replace(/^#/, "").split("?")[0];
    return TABS.includes(name) ? name : "matchup";
  }

  function setTab(name, { scroll = true } = {}) {
    document.body.dataset.tab = name;
    for (const t of TABS) {
      $("tab-" + t).classList.toggle("active", t === name);
      $("t-" + t).setAttribute("aria-selected", String(t === name));
    }
    const hashFor = hooks[name + "Hash"];
    const hash = hashFor ? hashFor() : "#" + name;
    if (location.hash !== hash) history.replaceState(null, "", hash);
    if (scroll) window.scrollTo(0, 0);
  }

  function initTabs() {
    for (const t of TABS) $("t-" + t).addEventListener("click", () => setTab(t));
    setTab(tabFromHash(), { scroll: false });
    window.addEventListener("hashchange", () => {
      if (hooks.applyMatchupHash) hooks.applyMatchupHash();
      if (hooks.applyPlayoffHash) hooks.applyPlayoffHash();
      setTab(tabFromHash(), { scroll: false });
    });
    hooks.ready = true;
  }

  // Hooks the dashboard fills in, so the shell can read and set the matchup.
  const hooks = {};

  // ---------------------------------------------------------- matchup link
  function parseMatchupHash() {
    const h = location.hash.replace(/^#/, "");
    if (!h.startsWith("matchup?")) return null;
    const q = new URLSearchParams(h.slice("matchup?".length));
    return {
      a: q.get("a"), b: q.get("b"), venue: q.get("venue") || "neutral",
      bumpA: Number(q.get("ba")) || 0, bumpB: Number(q.get("bb")) || 0,
    };
  }

  function boot(D) {
  const byName = new Map(D.teams.map(t => [t.name, t]));
  const step = D.roundTo || 0.5;

  const half = v => Math.round(v / step) * step;
  const signed = v => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(1);
  const ordinal = n => {
    if (n % 100 >= 10 && n % 100 <= 20) return n + "th";
    return n + ({1: "st", 2: "nd", 3: "rd"}[n % 10] || "th");
  };
  // Normal CDF via an Abramowitz-Stegun erf approximation
  function cdf(x) {
    const z = x / Math.SQRT2, s = z < 0 ? -1 : 1, a = Math.abs(z);
    const t = 1 / (1 + 0.3275911 * a);
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t
                    - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
    return 0.5 * (1 + s * y);
  }

  // Opens on the show's team against its next FBS opponent, at the real
  // venue. FCS opponents are skipped on purpose: the model pools every
  // non-FBS team into one replacement-level rating, so that projection
  // is not something to read off a page.
  const DM = D.defaultMatchup || {};
  const HOME_TEAM = DM.team || "SMU";
  const fallback = D.teams.find(t => t.name !== HOME_TEAM)?.name;
  const state = {
    a: byName.has(HOME_TEAM) ? HOME_TEAM : D.teams[0].name,
    b: (DM.opponent && byName.has(DM.opponent)) ? DM.opponent : fallback,
    venue: DM.venue === "home" ? "a" : DM.venue === "away" ? "b" : "neutral",
    bumpA: 0, bumpB: 0,
  };

  // ---- shared links (app): a #matchup?a=..&b=..&venue=.. link opens that matchup
  function applyLink(link) {
    if (!link) return false;
    const find = n => !n ? null : byName.has(n) ? n
      : [...byName.keys()].find(k => k.toLowerCase() === n.toLowerCase()) || null;
    const a = find(link.a), b = find(link.b);
    if (!a || !b) return false;
    state.a = a; state.b = b;
    const v = (link.venue || "").toLowerCase();
    state.venue = v === a.toLowerCase() ? "a" : v === b.toLowerCase() ? "b" : "neutral";
    const clamp = x => Math.max(-14, Math.min(14, Math.round(x / 0.5) * 0.5));
    state.bumpA = clamp(link.bumpA || 0); state.bumpB = clamp(link.bumpB || 0);
    return true;
  }
  applyLink(parseMatchupHash());

  function project() {
    const A = byName.get(state.a), B = byName.get(state.b);
    const ra = A.rating + state.bumpA, rb = B.rating + state.bumpB;
    let hfa = 0, host = null;
    if (state.venue === "a") { hfa = A.hfa; host = A; }
    else if (state.venue === "b") { hfa = -B.hfa; host = B; }
    const margin = ra - rb + hfa;           // positive favours A
    const bump = state.venue === "neutral" ? 0 : D.homeScoringBump;
    const total = (D.leagueAvgPoints + A.offense - B.defense)
                + (D.leagueAvgPoints + B.offense - A.defense) + bump;
    return { A, B, margin: half(margin), total: half(total),
             pA: cdf(margin / D.sigma), hfa: host ? host.hfa : 0, host };
  }

  function render() {
    const r = project();
    const favourite = r.margin >= 0 ? r.A.name : r.B.name;
    const by = Math.abs(r.margin);
    document.getElementById("headline").innerHTML = by < 0.01
      ? '<span class="accent">Pick’em</span>'
      : `<span class="accent">${favourite}</span> by ${by.toFixed(1)}`;

    const pct = Math.round(r.pA * 1000) / 10;
    document.getElementById("wp-fill").style.width = pct + "%";
    document.getElementById("wp-a").textContent = `${r.A.name} ${pct.toFixed(1)}%`;
    document.getElementById("wp-b").textContent = `${r.B.name} ${(100 - pct).toFixed(1)}%`;
    document.getElementById("total").textContent = r.total.toFixed(1);
    document.getElementById("sigma").textContent = "±" + D.sigma.toFixed(1);
    document.getElementById("hfa-used").textContent =
      r.host ? signed(r.host.hfa) + " " + r.host.name : "none · neutral";

    document.getElementById("v-a-name").textContent = r.A.name;
    document.getElementById("v-b-name").textContent = r.B.name;
    document.getElementById("wi-a-name").textContent = r.A.name;
    document.getElementById("wi-b-name").textContent = r.B.name;
    document.getElementById("wi-a-val").textContent = signed(state.bumpA);
    document.getElementById("wi-b-val").textContent = signed(state.bumpB);

    card("card-a", r.A, state.bumpA);
    card("card-b", r.B, state.bumpB);
    syncMatchupHash();
  }

  function card(id, t, bump) {
    const span = 18;
    const unit = (label, value, rank) => {
      const width = Math.min(100, Math.abs(value) / span * 100);
      return `<div class="unit"><span class="lbl">${label}</span>
        <span class="track"><span class="fill" style="left:${value < 0 ? Math.max(0, 50 - width / 2) : 50}%;width:${width / 2}%"></span></span>
        <span class="val num">${signed(value)} <span style="color:var(--ink-3)">${ordinal(rank)}</span></span></div>`;
    };
    const gap = t.epa - t.scoreboard;
    let note = "";
    if (Math.abs(gap) >= step) {
      note = `<div class="note"><strong>${t.name}</strong>’s underlying play rates
        ${Math.abs(gap).toFixed(1)} ${gap > 0 ? "above" : "below"} its scoreboard results
        (EPA ${signed(t.epa)} vs ${signed(t.scoreboard)}).</div>`;
    }
    document.getElementById(id).innerHTML =
      `<h3>${t.name} <span class="pill">${t.conference}</span></h3>
       <div class="unit"><span class="lbl">Rating</span>
         <span class="track"><span class="fill" style="left:${(t.rating + bump) < 0 ? Math.max(0, 50 - Math.min(100, Math.abs(t.rating + bump) / span * 100) / 2) : 50}%;width:${Math.min(100, Math.abs(t.rating + bump) / span * 100) / 2}%"></span></span>
         <span class="val num">${signed(t.rating + bump)} <span style="color:var(--ink-3)">${ordinal(t.rank)}</span></span></div>
       ${unit("Offense", t.offense, t.offRank)}
       ${unit("Defense", t.defense, t.defRank)}
       ${note}`;
  }

  // ---- selects
  const sorted = [...D.teams].sort((x, y) => x.name.localeCompare(y.name));
  for (const [id, key] of [["teamA", "a"], ["teamB", "b"]]) {
    const sel = document.getElementById(id);
    sel.innerHTML = sorted.map(t => `<option value="${t.name}">${t.name}</option>`).join("");
    sel.value = state[key];
    sel.addEventListener("change", () => { state[key] = sel.value; render(); });
  }
  for (const [id, v] of [["v-neutral", "neutral"], ["v-a", "a"], ["v-b", "b"]]) {
    document.getElementById(id).setAttribute("aria-pressed", String(state.venue === v));
    document.getElementById(id).addEventListener("click", () => {
      state.venue = v;
      for (const other of ["v-neutral", "v-a", "v-b"]) {
        document.getElementById(other).setAttribute("aria-pressed", String(other === id));
      }
      render();
    });
  }
  for (const [id, key] of [["wi-a", "bumpA"], ["wi-b", "bumpB"]]) {
    document.getElementById(id).addEventListener("input", e => {
      state[key] = parseFloat(e.target.value); render();
    });
  }

  function syncControls() {
    document.getElementById("teamA").value = state.a;
    document.getElementById("teamB").value = state.b;
    for (const [id, v] of [["v-neutral", "neutral"], ["v-a", "a"], ["v-b", "b"]])
      document.getElementById(id).setAttribute("aria-pressed", String(state.venue === v));
    document.getElementById("wi-a").value = state.bumpA;
    document.getElementById("wi-b").value = state.bumpB;
  }
  syncControls();

  function matchupHash() {
    const p = new URLSearchParams({ a: state.a, b: state.b,
      venue: state.venue === "a" ? state.a : state.venue === "b" ? state.b : "neutral" });
    if (state.bumpA) p.set("ba", String(state.bumpA));
    if (state.bumpB) p.set("bb", String(state.bumpB));
    return "#matchup?" + p.toString();
  }
  function syncMatchupHash() {
    if (!hooks.ready || document.body.dataset.tab !== "matchup") return;
    const h = matchupHash();
    if (location.hash !== h) history.replaceState(null, "", h);
  }
  hooks.matchupHash = matchupHash;
  hooks.applyMatchupHash = () => {
    if (applyLink(parseMatchupHash())) { syncControls(); render(); }
  };

  // ---- share (app): Web Share API, clipboard where it is missing
  function shareText() {
    const r = project();
    const by = Math.abs(r.margin);
    const where = state.venue === "a" ? `at ${r.A.name}`
                : state.venue === "b" ? `at ${r.B.name}` : "neutral";
    let text;
    if (by < 0.01) {
      text = `Mustang Mood Ratings: ${r.A.name} vs ${r.B.name}, pick’em (${where})`;
    } else {
      const favA = r.margin >= 0;
      const fav = favA ? r.A.name : r.B.name, dog = favA ? r.B.name : r.A.name;
      const p = 100 * (favA ? r.pA : 1 - r.pA);
      const pTxt = (p >= 99.5 ? p.toFixed(1) : Math.round(p)) + "%";
      text = `Mustang Mood Ratings: ${fav} by ${by.toFixed(1)} vs ${dog} (${where}), ${pTxt} win probability`;
    }
    const bumps = [[r.A.name, state.bumpA], [r.B.name, state.bumpB]]
      .filter(([, v]) => v).map(([n, v]) => `${n} ${signed(v)}`);
    if (bumps.length) text += ` · what-if: ${bumps.join(", ")}`;
    return text;
  }
  const shareNote = document.getElementById("share-note");
  document.getElementById("share-btn").addEventListener("click", async () => {
    const url = location.origin + location.pathname + matchupHash();
    const text = shareText();
    shareNote.textContent = "";
    if (navigator.share) {
      try { await navigator.share({ title: "Mustang Mood Ratings", text, url }); return; }
      catch (e) { if (e && e.name === "AbortError") return; }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      shareNote.textContent = "Link copied.";
    } catch (e) {
      shareNote.textContent = url;
    }
  });

  // ---- conference averages (display only: a mean of the published ranks)
  (function () {
    const by = new Map();
    D.teams.forEach(t => { (by.get(t.conference) || by.set(t.conference, []).get(t.conference)).push(t); });
    const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
    const rows = [...by].map(([conf, ts]) => ({
      conf, n: ts.length, avgRank: mean(ts.map(t => t.rank)),
      avgRating: mean(ts.map(t => t.rating)),
      best: ts.reduce((b, t) => t.rank < b.rank ? t : b),
    })).sort((x, y) => x.avgRank - y.avgRank);
    document.getElementById("conf-table").innerHTML =
      `<thead><tr><th class="r">#</th><th>Conference</th><th class="r">Avg rank</th>
        <th class="r">Avg rating</th><th class="r">Teams</th><th>Top team</th></tr></thead>
       <tbody>${rows.map((r, i) => `
        <tr><td class="r num">${i + 1}</td>
          <td><strong>${r.conf}</strong></td>
          <td class="r num">${r.avgRank.toFixed(1)}</td>
          <td class="r num">${signed(half(r.avgRating))}</td>
          <td class="r num">${r.n}</td>
          <td>${r.best.name} <span class="num">(#${r.best.rank})</span></td></tr>`).join("")}</tbody>`;
    document.getElementById("conf-hint").textContent = "Lower average rank is stronger";
  })();

  // ---- polls
  function pollTable(elId, names, hintId, hintText) {
    const rows = names.map(n => byName.get(n)).filter(Boolean)
                      .sort((x, y) => y.rating - x.rating);
    const span = Math.max(...rows.map(t => Math.abs(t.rating)), 1);
    document.getElementById(elId).innerHTML =
      `<thead><tr><th class="r">#</th><th>Team</th><th>Conference</th>
        <th class="r">Rating</th><th>Scale</th><th class="r">Nat’l</th></tr></thead>
       <tbody>${rows.map((t, i) => `
        <tr class="${t.name === HOME_TEAM ? "focus" : ""}">
          <td class="r num">${i + 1}</td>
          <td><strong>${t.name}</strong></td>
          <td><span class="pill">${t.conference}</span></td>
          <td class="r num">${signed(half(t.rating))}</td>
          <td><span class="mini" style="width:${Math.max(3, Math.abs(t.rating) / span * 110)}px;background:${t.rating < 0 ? "var(--ink-3)" : (t.name === HOME_TEAM ? "var(--accent)" : "var(--data)")}"></span></td>
          <td class="r num">${t.rank}</td></tr>`).join("")}</tbody>`;
    if (hintId) document.getElementById(hintId).textContent = hintText;
  }
  const avgRank = names => {
    const r = names.map(n => byName.get(n)).filter(Boolean).map(t => t.rank);
    return (r.reduce((s, x) => s + x, 0) / r.length).toFixed(1);
  };
  pollTable("acc-table", D.groups.acc, "acc-hint",
            `${D.groups.acc.length} teams · avg national rank ${avgRank(D.groups.acc)}`);
  const swcConfs = [...new Set(D.groups.swc.map(n => (byName.get(n) || {}).conference).filter(Boolean))].sort();
  pollTable("swc-table", D.groups.swc, "swc-hint",
            `Nine schools, ${swcConfs.length} conferences today: ${swcConfs.join(", ")} · avg national rank ${avgRank(D.groups.swc)}`);

  // ---- full table
  let sortKey = "rank", sortDir = 1;
  function allTable() {
    const q = document.getElementById("search").value.trim().toLowerCase();
    let rows = D.teams.filter(t => !q || t.name.toLowerCase().includes(q)
                                     || t.conference.toLowerCase().includes(q));
    rows.sort((x, y) => {
      const a = x[sortKey], b = y[sortKey];
      return (typeof a === "string" ? a.localeCompare(b) : a - b) * sortDir;
    });
    const cols = [["rank", "#", true], ["name", "Team", false],
                  ["conference", "Conference", false], ["rating", "Rating", true],
                  ["offense", "Offense", true], ["defense", "Defense", true],
                  ["epa", "EPA view", true], ["scoreboard", "Scoreboard", true]];
    document.getElementById("all-table").innerHTML =
      `<thead><tr>${cols.map(([k, label, right]) =>
        `<th class="sortable ${right ? "r" : ""}" data-key="${k}">${label}${sortKey === k ? (sortDir === 1 ? " ↑" : " ↓") : ""}</th>`).join("")}</tr></thead>
       <tbody>${rows.map(t => `
        <tr class="${t.name === HOME_TEAM ? "focus" : ""}">
          <td class="r num">${t.rank}</td>
          <td><strong>${t.name}</strong></td>
          <td><span class="pill">${t.conference}</span></td>
          <td class="r num">${signed(half(t.rating))}</td>
          <td class="r num">${signed(half(t.offense))}</td>
          <td class="r num">${signed(half(t.defense))}</td>
          <td class="r num">${signed(half(t.epa))}</td>
          <td class="r num">${signed(half(t.scoreboard))}</td></tr>`).join("")}
       </tbody>`;
    document.querySelectorAll("#all-table th.sortable").forEach(th => {
      th.addEventListener("click", () => {
        const k = th.dataset.key;
        if (k === sortKey) sortDir *= -1;
        else { sortKey = k; sortDir = (k === "rank" || k === "name" || k === "conference") ? 1 : -1; }
        allTable();
      });
    });
  }
  document.getElementById("search").addEventListener("input", allTable);

  // ---- this week's slate
  // Rendered straight from the payload, so it refreshes with everything
  // else: the Sunday job, the Refresh button, or `ponyup dashboard`.
  const slate = { fbsOnly: true, byGap: false };

  function kickoff(iso) {
    if (!iso) return { day: "TBD", time: "" };
    const d = new Date(iso);
    return {
      day: d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }),
      time: d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
    };
  }

  function gapChip(g) {
    if (g.market === null || g.market === undefined)
      return '<span class="gap none">no line</span>';
    const cls = g.gap >= 3 ? "big" : "small";
    const side = g.margin > g.market ? g.home : g.away;
    const title = `market has ${g.market >= 0 ? g.home : g.away} by ${Math.abs(g.market).toFixed(1)}`;
    return `<span class="gap ${cls}" title="${title}">` +
           (g.gap >= 3 ? `${side} +${g.gap.toFixed(1)} vs market` : `market ±${g.gap.toFixed(1)}`) +
           `</span>`;
  }

  function renderSlate() {
    const note = document.getElementById("slate-note");
    const up = D.upcoming || { games: [] };
    const host = document.getElementById("slate");
    let games = up.games.slice();
    if (slate.fbsOnly) games = games.filter(g => g.fbs);
    document.getElementById("slate-count").textContent =
      up.label ? `${games.length} games · ${up.label}` : "";

    if (!games.length) {
      host.innerHTML = '<p class="empty">No games left to play in this week.</p>';
      return;
    }

    const row = g => {
      const k = kickoff(g.kickoff);
      const fav = g.margin >= 0 ? g.home : g.away;
      const by = Math.abs(g.margin);
      const pick = by < 0.01 ? "pick’em" : `${fav} by ${by.toFixed(1)}`;
      // Never show 100%: margins scatter ~15 points, so nothing is certain.
      const raw = g.margin >= 0 ? g.homeWinProb : 1 - g.homeWinProb;
      const pct = Math.min(0.99, Math.max(0.01, raw));
      const focus = (g.home === HOME_TEAM || g.away === HOME_TEAM) ? " focus" : "";
      const meeting = g.neutral
        ? `${g.away} <span class="at">vs</span> ${g.home}`
        : `${g.away} <span class="at">at</span> ${g.home}`;
      return `<div class="game${focus}">
        <div class="time num">${k.time}</div>
        <div class="teams">${meeting}${gapChip(g)}</div>
        <div class="pick">${pick}<span class="prob num">${(100 * pct).toFixed(0)}% to win</span></div>
        <div class="total num">${g.total === null ? "—" : g.total.toFixed(1)}<span>total</span></div>
      </div>`;
    };

    if (slate.byGap) {
      const ranked = games.filter(g => g.market !== null)
                          .sort((a, b) => b.gap - a.gap);
      const rest = games.filter(g => g.market === null);
      host.innerHTML = `<div class="daygroup">
        <div class="dayhead">Where the model disagrees most with the market</div>
        ${ranked.map(row).join("")}${rest.map(row).join("")}</div>`;
      return;
    }

    const days = new Map();
    for (const g of games) {
      const key = kickoff(g.kickoff).day;
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(g);
    }
    host.innerHTML = [...days].map(([day, list]) =>
      `<div class="daygroup"><div class="dayhead">${day}</div>${list.map(row).join("")}</div>`
    ).join("");

    // Say why totals are blank rather than letting them look broken
    const blanks = games.filter(g => g.total === null).length;
    if (blanks) {
      note.hidden = false;
      note.textContent = `Totals are blank for ${blanks} game${blanks > 1 ? "s" : ""}: ` +
        "the preseason rating is a single number, so offense and defense are not " +
        "separated until a team plays. Spreads are unaffected.";
    } else {
      note.hidden = true;
    }
  }

  for (const [id, key] of [["f-fbs", "fbsOnly"], ["f-gap", "byGap"]]) {
    document.getElementById(id).addEventListener("click", e => {
      slate[key] = !slate[key];
      e.currentTarget.setAttribute("aria-pressed", String(slate[key]));
      renderSlate();
    });
  }
  renderSlate();

  // ---- last week, graded
  // The model line in this table was refit through the week BEFORE these
  // games. Grading against the current ratings would be marking its own
  // homework: those ratings already contain these results.
  const graded = { fbsOnly: true, byMiss: false };

  function renderResults() {
    const R = D.results || { games: [], summary: {} };
    const host = document.getElementById("results");
    const sum = R.summary || {};
    let games = R.games.slice();
    if (graded.fbsOnly) games = games.filter(g => g.fbs);
    document.getElementById("results-count").textContent =
      R.label ? `${games.length} games · ${R.label}` : "";

    if (!games.length) {
      document.getElementById("results-summary").innerHTML = "";
      document.getElementById("results-verdict").textContent = "";
      host.innerHTML = '<p class="empty">No completed games yet this season.</p>';
      return;
    }

    const beat = sum.modelMae !== null && sum.marketMae !== null
                 && sum.modelMae < sum.marketMae;
    const pct = sum.comparedCount
      ? Math.round(100 * sum.closerCount / sum.comparedCount) : null;
    document.getElementById("results-summary").innerHTML = `
      <div class="stat"><div class="k">Model MAE</div>
        <div class="v ${beat ? "good" : "bad"}">${sum.modelMae ?? "—"}</div></div>
      <div class="stat"><div class="k">Market MAE</div>
        <div class="v">${sum.marketMae ?? "—"}</div></div>
      <div class="stat"><div class="k">Model closer</div>
        <div class="v">${pct === null ? "—" : pct + "%"}</div></div>
      <div class="stat"><div class="k">ATS on 3+ gaps</div>
        <div class="v">${sum.atsPlays ? `${sum.atsWins}-${sum.atsPlays - sum.atsWins}` : "—"}</div></div>`;

    const diff = (sum.modelMae !== null && sum.marketMae !== null)
      ? Math.abs(sum.modelMae - sum.marketMae).toFixed(2) : null;
    document.getElementById("results-verdict").textContent = diff === null
      ? "No market lines to compare against."
      : (beat
          ? `The model beat the closing line by ${diff} points a game. Enjoy it — this is the exception, not the trend.`
          : `The market beat the model by ${diff} points a game. That is the normal result: the closing line is the benchmark, not the target.`)
        + " Both numbers are pregame. The model is refit for each game on"
        + " everything that had actually finished by its kickoff — a week is"
        + " not a clean boundary, so cutting on the week would discard results"
        + " the model genuinely had in hand. The market side is the closing"
        + " line, with the opener alongside; the model is closer in spirit to"
        + " an opener than to a close.";

    const row = g => {
      const win = g.away > g.home ? null : null;
      const fav = g.model >= 0 ? g.home : g.away;
      const modelTxt = Math.abs(g.model) < 0.01 ? "pick’em" : `${fav} by ${Math.abs(g.model).toFixed(1)}`;
      const mfav = g.market === null ? null : (g.market >= 0 ? g.home : g.away);
      const marketTxt = g.market === null ? "no line"
        : (Math.abs(g.market) < 0.01 ? "pick’em" : `${mfav} by ${Math.abs(g.market).toFixed(1)}`);
      const winner = g.actual > 0 ? g.home : g.away;
      const cls = g.closer === "model" ? "win" : "lose";
      const focus = (g.home === HOME_TEAM || g.away === HOME_TEAM) ? " focus" : "";
      const atsTag = g.ats ? ` · ATS ${g.ats === "win" ? "✓" : "✗"}` : "";
      const openTxt = (g.marketOpen === null || g.marketOpen === undefined) ? ""
        : ` · opened ${g.marketOpen >= 0 ? g.home : g.away} by ${Math.abs(g.marketOpen).toFixed(1)}`;
      return `<div class="grade${focus}">
        <div>
          <div>${g.away} ${g.awayPoints}–${g.homePoints} ${g.home}</div>
          <div class="final">${winner} by ${Math.abs(g.actual).toFixed(0)}${atsTag}</div>
        </div>
        <div class="gradeline">${modelTxt}<small>off by ${g.modelError.toFixed(1)}${
          g.gamesSeen ? ` · saw ${g.gamesSeen}` : " · preseason"}</small></div>
        <div class="gradeline marketcol">${marketTxt}<small>${g.marketError === null ? "no line" : "off by " + g.marketError.toFixed(1)}${openTxt}</small></div>
        <div class="miss ${cls}">${g.closer === "model" ? "model" : g.closer === "market" ? "market" : "—"}<small></small></div>
      </div>`;
    };

    if (graded.byMiss) games.sort((a, b) => b.modelError - a.modelError);

    host.innerHTML =
      `<div class="grade head"><div>Game</div>` +
      `<div class="gradeline">Model · pregame</div>` +
      `<div class="gradeline marketcol">Market · closing</div>` +
      `<div class="miss">Closer</div></div>` +
      games.map(row).join("");
  }

  for (const [id, key] of [["r-fbs", "fbsOnly"], ["r-miss", "byMiss"]]) {
    document.getElementById(id).addEventListener("click", e => {
      graded[key] = !graded[key];
      e.currentTarget.setAttribute("aria-pressed", String(graded[key]));
      renderResults();
    });
  }
  renderResults();

  // ---- stamps and model card
  document.getElementById("stamp-week").textContent = `${D.season} · ${D.weekLabel}`;
  document.getElementById("stamp-hfa").textContent = signed(D.hfa) + " pts";
  document.getElementById("f-mae").textContent = D.backtest.mae.toFixed(2);
  document.getElementById("f-mkt").textContent = D.backtest.marketMae.toFixed(2);
  document.getElementById("f-held").textContent = D.backtest.heldOutMae.toFixed(2);
  document.getElementById("f-ats").textContent = D.backtest.atsPct.toFixed(1) + "%";

  // Explain the opening pick rather than leaving it unexplained
  if (DM.opponent) {
    const when = DM.kickoff
      ? new Date(DM.kickoff).toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : null;
    const skipped = (DM.skipped || []).map(x => x.opponent).join(", ");
    document.getElementById("matchup-hint").textContent =
      `Opens on ${DM.team}'s next FBS opponent${when ? " · " + when : ""}` +
      (skipped ? ` · ${skipped} comes first but is FCS` : "");
  }

  render();
  allTable();

  // ---- save as PDF
  // The browser's own print dialog does the work, and "Save as PDF" is a
  // destination in it on every desktop browser. Everything prints as it
  // stands right now — the chosen matchup, active filters, any search —
  // and the print stylesheet above turns the page into paper.
  const pdfBtn = document.getElementById("pdf-btn");
  const pdfNote = document.getElementById("pdf-note");
  let printOpened = false;

  function stampPrinted() {
    const now = new Date().toLocaleString(undefined, {
      month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit" });
    document.getElementById("print-meta").textContent =
      `Printed ${now} · ratings through ${D.season} · ${D.weekLabel}`;
  }

  // Also covers ⌘P / Ctrl+P, so a keyboard print is stamped too.
  window.addEventListener("beforeprint", () => {
    printOpened = true;
    pdfNote.hidden = true;
    stampPrinted();
  });

  // One long page instead of many. The page is a fixed width; its height
  // is measured by switching the print sheet on for a moment at that
  // width, then handed to @page so the whole dashboard fits on a single
  // continuous sheet with no page breaks.
  const LONG_WIDTH = 900;                      // CSS px, close to the screen layout
  const longPage = document.createElement("style");
  longPage.id = "long-page";

  function measurePrintHeight() {
    const sheet = document.getElementById("print-css");
    const root = document.documentElement;
    const wasWidth = root.style.width;
    sheet.media = "all";
    root.style.width = LONG_WIDTH + "px";
    longPage.textContent = ".wrap { padding: 28px 32px 36px !important; }";
    document.head.appendChild(longPage);
    const height = Math.ceil(root.scrollHeight);
    root.style.width = wasWidth;
    sheet.media = "print";
    return height;
  }

  function useLongPage() {
    const h = measurePrintHeight() + 8;        // a hair of slack, or a sliver spills onto page 2
    longPage.textContent =
      `@page { size: ${LONG_WIDTH}px ${h}px; margin: 0; }` +
      ` @media print { .wrap { padding: 28px 32px 36px !important; } }`;
  }

  // After printing, ⌘P goes back to ordinary letter-size pages.
  window.addEventListener("afterprint", () => longPage.remove());

  pdfBtn.addEventListener("click", () => {
    printOpened = false;
    stampPrinted();
    useLongPage();
    window.print();
    // Where printing is allowed, print() holds until the dialog closes and
    // beforeprint has already fired. A sandboxed frame that forbids
    // dialogs returns at once and fires nothing — say so, rather than
    // leave a button that silently does nothing.
    setTimeout(() => {
      if (!printOpened) {
        pdfNote.textContent = "This view doesn't allow printing. Open the " +
          "page in Safari or on a computer to save a PDF.";
        pdfNote.hidden = false;
      }
    }, 800);
  });
  if (window.TMMPlayoff) window.TMMPlayoff.init(D, { byName, cdf, hooks });
  }

  start();
})();
