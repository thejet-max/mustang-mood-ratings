/* Mustang Mood Ratings: College Football Playoff predictor.
 *
 * Reads the bracket from data/playoff.json and the ratings the app has
 * already loaded. It never changes the model: each game's win chance is
 * the same formula as the Matchup tab (rating gap, plus the host's home
 * field when a game is on campus, through the model's normal curve).
 * Title odds are exact: every game's chance is combined through the
 * bracket, no simulation noise.
 */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const KEY = "tmm.playoffPicks";
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = p => p >= 0.9995 ? "100%" : p >= 0.995 ? (p * 100).toFixed(1) + "%"
                 : p < 0.005 ? "<1%" : Math.round(p * 100) + "%";

  let D, h, B, games, byId, seedOf, teamOf, picks = {}, model = null;

  window.TMMPlayoff = { init };

  let startHash = "";
  async function init(data, helpers) {
    D = data; h = helpers;
    startHash = location.hash;          // read now: the tab code rewrites the hash once it starts
    try {
      const r = await fetch("data/playoff.json");
      if (!r.ok) throw new Error("HTTP " + r.status);
      B = await r.json();
    } catch (e) {
      $("po-champ").textContent = "The playoff bracket couldn't be loaded. Open the app once with a connection.";
      return;
    }
    teamOf = {}; seedOf = {};
    for (const [s, name] of Object.entries(B.seeds)) { teamOf[s] = name; seedOf[name] = +s; }
    const missing = Object.values(B.seeds).filter(n => !h.byName.has(n));
    if (missing.length) {
      $("po-champ").textContent = "These bracket teams aren't in the ratings: " + missing.join(", ");
      return;
    }
    games = B.games; byId = new Map(games.map(g => [g.id, g]));
    $("po-hint").textContent = B.title;
    $("po-note").textContent = B.asOf + " " + B.note;
    loadPicks();
    wire();
    h.hooks.playoffHash = hash;
    h.hooks.applyPlayoffHash = () => { startHash = ""; if (loadPicks(true)) render(); };
    render();
  }

  // ---- model: win chance for x over y in game g (same formula as Matchup)
  function pWin(x, y, g) {
    const X = h.byName.get(x), Y = h.byName.get(y);
    let hfa = 0;
    if (g.campus) hfa = seedOf[x] < seedOf[y] ? X.hfa : -Y.hfa;
    return h.cdf((X.rating - Y.rating + hfa) / D.sigma);
  }

  const sideTeam = (s, pk) => s.seed ? teamOf[s.seed] : (pk[s.from] || null);
  const players = (g, pk) => [sideTeam(g.a, pk), sideTeam(g.b, pk)];

  // exact chance each team wins each game
  function distributions() {
    const dist = {};
    const side = s => s.seed ? { [teamOf[s.seed]]: 1 } : dist[s.from];
    for (const g of games) {
      const A = side(g.a), Bd = side(g.b), out = {};
      for (const [x, px] of Object.entries(A)) for (const [y, py] of Object.entries(Bd)) {
        const w = px * py, p = pWin(x, y, g);
        out[x] = (out[x] || 0) + w * p;
        out[y] = (out[y] || 0) + w * (1 - p);
      }
      dist[g.id] = out;
    }
    return dist;
  }

  // the model's favourite in every game, walking the bracket forward
  function modelPicks() {
    const pk = {};
    for (const g of games) {
      const [x, y] = players(g, pk);
      const p = pWin(x, y, g);
      pk[g.id] = p > 0.5 || (p === 0.5 && seedOf[x] < seedOf[y]) ? x : y;
    }
    return pk;
  }

  // ---- picks: keep only picks that are still possible
  function clean() {
    for (const g of games) {
      if (picks[g.id] && !players(g, picks).includes(picks[g.id])) delete picks[g.id];
    }
  }
  function loadPicks(fromHash) {
    const m = (fromHash ? location.hash : startHash).replace(/^#/, "").match(/^playoff\?(.*)$/);
    let next = null;
    if (m) {
      const p = new URLSearchParams(m[1]).get("p");
      if (p) {
        next = {};
        p.split(".").forEach((v, i) => { if (games[i] && +v > 0 && teamOf[+v]) next[games[i].id] = teamOf[+v]; });
      }
    }
    if (!next && !fromHash) {
      try { next = JSON.parse(store.get(KEY) || "null"); } catch (e) { next = null; }
    }
    if (!next) return false;
    picks = next; clean(); return true;
  }
  function hash() {
    if (!Object.keys(picks).length) return "#playoff";
    return "#playoff?p=" + games.map(g => picks[g.id] ? seedOf[picks[g.id]] : 0).join(".");
  }
  function save() {
    store.set(KEY, JSON.stringify(picks));
    if (document.body.dataset.tab === "playoff" && location.hash !== hash()) history.replaceState(null, "", hash());
  }

  // ---- drawing
  function render() {
    model = modelPicks();
    const dist = distributions();
    const odds = Object.entries(dist.f).sort((a, b) => b[1] - a[1]);

    // champion banner
    const mine = picks.f;
    const [top, topP] = odds[0];
    const diff = games.filter(g => picks[g.id] && picks[g.id] !== model[g.id]).length;
    const done = Object.keys(picks).length;
    $("po-champ").innerHTML =
      `<div class="po-c"><div class="k">Model’s champion</div>
         <div class="po-name">${esc(top)}</div>
         <div class="po-sub num">#${seedOf[top]} seed · ${pct(topP)} to win it all</div></div>
       <div class="po-c mine"><div class="k">Your champion</div>
         <div class="po-name">${mine ? esc(mine) : "—"}</div>
         <div class="po-sub">${mine
           ? `${done} of ${games.length} games picked${diff ? ` · you differ from the model in ${diff}` : " · matches the model"}`
           : `Tap a team to pick it · ${done} of ${games.length} games picked`}</div></div>`;

    // bracket
    const cols = B.rounds.map((name, r) => `<div class="po-colh" style="grid-column:${r + 1};grid-row:1">${esc(name)}</div>`).join("");
    const perRound = B.rounds.map((_, r) => games.filter(g => g.round === r));
    const cards = games.map(g => {
      const r = g.round, i = perRound[r].indexOf(g), span = 2 ** r;
      const [x, y] = players(g, picks);
      const known = x && y;
      const px = known ? pWin(x, y, g) : null;
      const row = (t, side, p) => {
        if (!t) {
          const f = byId.get(side.from);
          return `<div class="pt empty">Winner of ${esc(f.label || `${f.a.seed} v ${f.b.seed}`)}</div>`;
        }
        const fav = known && ((p > 0.5) || (p === 0.5 && seedOf[t] < seedOf[x === t ? y : x]));
        return `<button type="button" class="pt${picks[g.id] === t ? " sel" : ""}${fav ? " fav" : ""}" data-g="${g.id}" data-t="${esc(t)}" aria-pressed="${picks[g.id] === t}">
            <span class="seed num">${seedOf[t]}</span><span class="nm">${esc(t)}</span>
            <span class="pc num">${known ? pct(p) : ""}</span></button>`;
      };
      const head = g.campus
        ? `${esc(g.when)} · at ${esc(teamOf[Math.min(seedOf[x], seedOf[y])])}`
        : `${esc(g.label)} · ${esc(g.when)}`;
      return `<div class="pg" id="pg-${g.id}" style="grid-column:${r + 1};grid-row:${i * span + 2} / span ${span}">
          <div class="pg-h">${head}</div>
          ${row(x, g.a, px)}${row(y, g.b, known ? 1 - px : null)}</div>`;
    }).join("");
    $("bracket").innerHTML = `<svg class="po-lines" aria-hidden="true"></svg>${cols}${cards}`;
    requestAnimationFrame(lines);

    // odds table
    const reach = (team, r) => {                 // chance team is in round r's field
      if (r === 0) return seedOf[team] >= 5 ? 1 : 0;
      if (r === 1) {
        if (seedOf[team] <= 4) return 1;
        const g1 = games.find(g => g.round === 0 && (g.a.seed === seedOf[team] || g.b.seed === seedOf[team]));
        return dist[g1.id][team] || 0;
      }
      const feeders = games.filter(g => g.round === r - 1);
      for (const g of feeders) if (dist[g.id][team] != null) return dist[g.id][team];
      return 0;
    };
    $("po-odds").innerHTML =
      `<thead><tr><th class="r">Seed</th><th>Team</th><th class="r">Quarters</th>
         <th class="r">Semis</th><th class="r">Final</th><th class="r">Champion</th></tr></thead>
       <tbody>${odds.map(([t, p]) => `<tr>
          <td class="r num">${seedOf[t]}</td><td><strong>${esc(t)}</strong></td>
          <td class="r num">${pct(reach(t, 1))}</td><td class="r num">${pct(reach(t, 2))}</td>
          <td class="r num">${pct(reach(t, 3))}</td><td class="r num"><strong>${pct(p)}</strong></td></tr>`).join("")}</tbody>`;
    $("po-share-note").textContent = "";
  }

  // elbow connectors from each feeder card to the game it feeds
  function lines() {
    const box = $("bracket"), svg = box.querySelector(".po-lines");
    if (!svg || !box.offsetWidth) return;
    const b = box.getBoundingClientRect();
    svg.setAttribute("width", box.scrollWidth); svg.setAttribute("height", box.scrollHeight);
    let d = "";
    for (const g of games) for (const s of [g.a, g.b]) {
      if (!s.from) continue;
      const f = $("pg-" + s.from).getBoundingClientRect(), t = $("pg-" + g.id).getBoundingClientRect();
      const x1 = f.right - b.left, y1 = f.top + f.height / 2 - b.top;
      const x2 = t.left - b.left, y2 = t.top + t.height / 2 - b.top, xm = (x1 + x2) / 2;
      d += `M${x1} ${y1}H${xm}V${y2}H${x2}`;
    }
    svg.innerHTML = `<path d="${d}"/>`;
  }

  // ---- buttons
  function pick(gid, team) {
    picks[gid] = team;
    clean();                                    // a changed pick clears what depended on it
    save(); render();
  }
  function wire() {
    $("bracket").addEventListener("click", e => {
      const b = e.target.closest("button.pt");
      if (b) pick(b.dataset.g, b.dataset.t);
    });
    $("po-model").addEventListener("click", () => { picks = Object.assign({}, model); save(); render(); });
    $("po-clear").addEventListener("click", () => { picks = {}; save(); render(); });
    if ("ResizeObserver" in window) new ResizeObserver(lines).observe($("bracket"));
    window.addEventListener("resize", lines);
    $("po-share").addEventListener("click", async () => {
      const note = $("po-share-note");
      const url = location.origin + location.pathname + hash();
      const champ = picks.f, [a, b2] = players(byId.get("f"), picks);
      const runner = champ && a && b2 ? (champ === a ? b2 : a) : null;
      const [top, topP] = Object.entries(distributions().f).sort((x, y) => y[1] - x[1])[0];
      const text = champ
        ? `My Mustang Mood playoff bracket: ${champ}${runner ? " over " + runner : ""} for the title. The model likes ${top} (${pct(topP)}).`
        : `Mustang Mood Ratings playoff predictor: the model has ${top} winning it all (${pct(topP)}).`;
      note.textContent = "";
      if (navigator.share) {
        try { await navigator.share({ title: "Mustang Mood Ratings", text, url }); return; }
        catch (err) { if (err && err.name === "AbortError") return; }
      }
      try { await navigator.clipboard.writeText(`${text} ${url}`); note.textContent = "Link copied."; }
      catch (err) { note.textContent = url; }
    });
  }
})();
