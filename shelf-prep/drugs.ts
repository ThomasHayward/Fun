// Bugs & Drugs: learn antimicrobials through quick games built from the drug data in abx.ts.
// Spectrum Sprint (does X cover Y?), Pimp sets (questions generated from the data, weighted to your
// weak drugs), Empiric Rx cases, a collectible Codex with mastery stars, and a Spectrum Grid.
import { CASES, CATS, COLUMNS, DRUGS, type Column, type Drug, type DrugCat, type RxCase } from './abx.js';
import { save, type Db, type DrugStat } from './store.js';
import type { Rewards } from './rewards.js';
import { esc, LETTERS, plural, shuffle } from './util.js';

export interface DrugHost {
  db: () => Db;
  render: () => void;
  go: (hash: string) => void;
  toast: (msg: string) => void;
  rewards: Rewards;
  /** Extra home-screen cards from the Trainer: `top` goes above the games, `more` after them. */
  hubExtras?: () => { top: string; more: string };
}

type Scope = DrugCat | 'all';

// ---------- tuning ----------
const SET_SIZE = 10;
const PIMP_XP = 8;
const RX_XP = 12;
const BOUNCE_XP = 3;
const SET_BONUS = 15;
const PERFECT_BONUS = 20;
const BOUNCE_GAP = 3;
const SPRINT_SECONDS = 60;
const SPRINT_RIGHT = 1; // seconds gained
const SPRINT_WRONG = 3; // seconds lost
const SPRINT_XP = 1;
const STEWARD_GOAL = 25;
const FORMULARY_GOAL = 25;

const comboMult = (combo: number) => (combo >= 10 ? 3 : combo >= 6 ? 2 : combo >= 3 ? 1.5 : 1);

// ---------- data helpers ----------
const DRUG_BY_ID = new Map(DRUGS.map((d) => [d.id, d]));
export const drugById = (id: string | undefined) => (id ? DRUG_BY_ID.get(id) : undefined);
export const catOf = (id: DrugCat) => CATS.find((c) => c.id === id)!;
const isCat = (s: string | undefined): s is DrugCat => CATS.some((c) => c.id === s);
const inScope = (d: Drug, scope: Scope) => scope === 'all' || d.cats.includes(scope);
const groupOf = (d: Drug) => d.mg ?? d.cls;

export type Cover = 'yes' | 'some' | 'no';
export function coverage(d: Drug, key: string): Cover {
  const tokens = (d.cov ?? '').split(/\s+/);
  if (tokens.includes(key)) return 'yes';
  if (tokens.includes(`~${key}`)) return 'some';
  return 'no';
}
const skips = (d: Drug, key: string) => (d.skip ?? '').split(/\s+/).includes(key);
/** Clear yes/no coverage that's fair to drill (no "sometimes", nothing debatable). */
export const drillable = (d: Drug, key: string) => !skips(d, key) && coverage(d, key) !== 'some';

/** Drugs that belong in a category's coverage grid. */
export function gridDrugs(cat: DrugCat): Drug[] {
  return DRUGS.filter((d) => d.cats.includes(cat) && !d.noGrid && COLUMNS[cat].some((c) => coverage(d, c.key) !== 'no'));
}

// ---------- in-memory sessions ----------
export interface Item {
  kind: 'pimp' | 'rx';
  tag: string; // small label above the question
  prompt: string;
  options: string[];
  answer: number;
  drug?: string; // drug credited for mastery
  optDrugs: (string | undefined)[]; // drug behind each option, for the explanation
  why: string;
  rx?: string; // Rx case id
  bounces: number;
}

interface DrillSet {
  mode: 'pimp' | 'rx';
  scope: Scope;
  label: string;
  focus: string[] | null; // drug ids this set is about (codex "quiz me" or weak list)
  queue: Item[];
  total: number;
  firstTries: number;
  right: number;
  combo: number;
  best: number;
  xp: number;
  bonus: number;
  phase: 'ask' | 'reveal';
  pick: number | null;
  last: { ok: boolean; gain: number; mult: number } | null;
  missed: Item[];
  done: boolean;
}

interface SprintQ { drug: string; cat: DrugCat; col: Column; yes: boolean }
interface Sprint {
  scope: Scope;
  q: SprintQ;
  score: number;
  answered: number;
  misses: SprintQ[];
  endsAt: number;
  locked: boolean;
  flash: { ok: boolean } | null;
  done: boolean;
  newBest: boolean;
  xp: number;
}

export function createDrugs(host: DrugHost) {
  let scope: Scope = 'all';
  let drill: DrillSet | null = null;
  let sprint: Sprint | null = null;
  let gridHidden = false;
  let pendingScroll: 'verdict' | 'top' | null = null;
  let popXp = false;

  const db = () => host.db();
  const prog = () => db().drugs;
  const persist = () => save(db());
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- mastery ----------
  const stat = (id: string): DrugStat | undefined => prog().stats[id];
  function stars(id: string): number {
    const s = stat(id);
    if (!s || !s.right) return 0;
    return s.streak >= 5 ? 3 : s.streak >= 3 ? 2 : 1;
  }
  const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);
  const shaky = (id: string) => { const s = stat(id); return !!s && s.wrong > 0 && s.streak === 0; };

  function record(drugId: string | undefined, ok: boolean) {
    if (!drugId) return;
    const s = prog().stats[drugId] ?? { right: 0, wrong: 0, streak: 0, last: 0 };
    if (ok) { s.right++; s.streak++; } else { s.wrong++; s.streak = 0; }
    s.last = Date.now();
    prog().stats[drugId] = s;
    const mastered = DRUGS.filter((d) => stars(d.id) === 3);
    if (mastered.length >= FORMULARY_GOAL) host.rewards.award('abx-formulary');
    if (CATS.every((c) => mastered.some((d) => d.cats.includes(c.id)))) host.rewards.award('abx-broad');
    if (mastered.length === DRUGS.length) host.rewards.award('abx-all');
  }

  /** Weak and unseen drugs come up more often. */
  function weight(id: string): number {
    if (shaky(id)) return 5;
    const n = stars(id);
    if (!stat(id)) return 2.5;
    return [3, 3, 1.5, 0.6][n];
  }

  function weightedPick<T>(items: T[], w: (t: T) => number): T {
    const total = items.reduce((sum, t) => sum + w(t), 0);
    let r = Math.random() * total;
    for (const t of items) { r -= w(t); if (r <= 0) return t; }
    return items[items.length - 1];
  }

  // ---------- question generators ----------
  /** Drugs that can be wrong answers next to `d` without being arguably right. */
  const distinct = (d: Drug, cat: DrugCat) =>
    DRUGS.filter((x) => x.id !== d.id && x.cats.includes(cat) && x.cls !== d.cls && groupOf(x) !== groupOf(d));

  function build(kind: Item['kind'], tag: string, prompt: string, right: { text: string; drug?: string }, wrong: { text: string; drug?: string }[], drug: string | undefined, why: string): Item | null {
    if (wrong.length < 3) return null;
    const opts = shuffle([right, ...wrong.slice(0, 3)]);
    return {
      kind, tag, prompt, drug, why, bounces: 0,
      options: opts.map((o) => o.text),
      optDrugs: opts.map((o) => o.drug),
      answer: opts.indexOf(right),
    };
  }

  function clueQ(d: Drug, cat: DrugCat): Item | null {
    const clue = shuffle(d.clues)[0];
    const wrong = shuffle(distinct(d, cat)).map((x) => ({ text: x.name, drug: x.id }));
    return build('pimp', `${catOf(cat).icon} Name that drug`, clue, { text: d.name, drug: d.id }, wrong, d.id, d.pearls[0] ?? d.spectrum);
  }

  function mechQ(d: Drug, cat: DrugCat): Item | null {
    const wrong = shuffle(distinct(d, cat)).map((x) => ({ text: x.mech, drug: x.id }));
    return build('pimp', `${catOf(cat).icon} Mechanism`, `How does ${d.name} work?`, { text: d.mech, drug: d.id }, wrong, d.id, `${d.cls}. ${d.mech}`);
  }

  /** "Which covers X?" (target covers) or "Which does NOT cover X?" (target doesn't). */
  function coverQ(d: Drug, cat: DrugCat): Item | null {
    if (d.noGrid) return null;
    const pool = gridDrugs(cat).filter((x) => x.id !== d.id);
    const negative = Math.random() < 0.3;
    const want: Cover = negative ? 'no' : 'yes';
    const other: Cover = negative ? 'yes' : 'no';
    const cols = shuffle(COLUMNS[cat].filter((c) => drillable(d, c.key) && coverage(d, c.key) === want));
    for (const col of cols) {
      const wrong = shuffle(pool.filter((x) => drillable(x, col.key) && coverage(x, col.key) === other)).map((x) => ({ text: x.name, drug: x.id }));
      const prompt = negative ? `Which one does NOT reliably cover ${col.label}?` : `Which one reliably covers ${col.label}?`;
      const item = build('pimp', `${catOf(cat).icon} Coverage`, prompt, { text: d.name, drug: d.id }, wrong, d.id, `${d.name}: ${d.spectrum}`);
      if (item) return item;
    }
    return null;
  }

  function rxItem(c: RxCase): Item {
    const opts = shuffle(c.choices.map((text, i) => ({ text, i })));
    return {
      kind: 'rx', tag: `${catOf(c.cat).icon} Empiric Rx`, prompt: c.stem, drug: c.drug, why: c.why, rx: c.id, bounces: 0,
      options: opts.map((o) => o.text),
      optDrugs: opts.map(() => undefined),
      answer: opts.findIndex((o) => o.i === 0),
    };
  }

  function pimpItem(d: Drug, cat: DrugCat): Item | null {
    const makers = shuffle([clueQ, clueQ, mechQ, coverQ, coverQ]);
    for (const make of makers) { const it = make(d, cat); if (it) return it; }
    return null;
  }

  const catFor = (d: Drug, s: Scope): DrugCat => (s !== 'all' && d.cats.includes(s) ? s : shuffle(d.cats)[0]);

  // ---------- drill sets (Pimp & Empiric Rx) ----------
  function newSet(mode: DrillSet['mode'], label: string, items: Item[], focus: string[] | null) {
    if (!items.length) return host.toast('Nothing to drill there yet.');
    drill = {
      mode, scope, label, focus, queue: items, total: items.length, firstTries: 0, right: 0, combo: 0, best: 0,
      xp: 0, bonus: 0, phase: 'ask', pick: null, last: null, missed: [], done: false,
    };
    pendingScroll = 'top';
    const hash = `drugs/${mode}`;
    if (location.hash === `#${hash}`) host.render(); else host.go(hash);
  }

  function startPimp(focus: string[] | null = null, label?: string) {
    const items: Item[] = [];
    if (focus) {
      for (const id of focus) {
        const d = drugById(id);
        if (!d) continue;
        const cat = catFor(d, scope);
        const own = [clueQ(d, cat), mechQ(d, cat), coverQ(d, cat), ...(focus.length === 1 ? [clueQ(d, cat), coverQ(d, cat)] : [])];
        const cases = CASES.filter((c) => c.drug === id).map(rxItem);
        items.push(...own.filter((x): x is Item => !!x), ...(focus.length === 1 ? cases : cases.slice(0, 1)));
      }
      const seen = new Set<string>();
      const unique = items.filter((it) => { const k = it.prompt + it.options.join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
      return newSet('pimp', label ?? 'Focused drill', shuffle(unique).slice(0, Math.max(SET_SIZE, focus.length * 2)), focus);
    }
    const pool = DRUGS.filter((d) => inScope(d, scope));
    const used = new Set<string>();
    for (let tries = 0; items.length < SET_SIZE && tries < 200; tries++) {
      const fresh = pool.filter((d) => !used.has(d.id));
      const d = weightedPick(fresh.length ? fresh : pool, (x) => weight(x.id));
      const it = pimpItem(d, catFor(d, scope));
      if (it) { items.push(it); used.add(d.id); }
    }
    newSet('pimp', `Pimp me · ${scope === 'all' ? 'All drugs' : catOf(scope).name}`, items, null);
  }

  function startRx() {
    const right = new Set(prog().rxRight);
    const pool = shuffle(CASES.filter((c) => scope === 'all' || c.cat === scope));
    // Cases you haven't gotten right yet come first.
    pool.sort((a, b) => Number(right.has(a.id)) - Number(right.has(b.id)));
    newSet('rx', `Empiric Rx · ${scope === 'all' ? 'All cases' : catOf(scope).name}`, pool.slice(0, SET_SIZE).map(rxItem), null);
  }

  function pickAnswer(i: number) {
    const s = drill;
    if (!s || s.done || s.phase !== 'ask') return;
    const it = s.queue[0];
    if (!it || i < 0 || i >= it.options.length) return;
    const ok = i === it.answer;
    const first = it.bounces === 0;
    let gain = 0;
    let mult = 1;
    if (ok) {
      s.combo++;
      s.best = Math.max(s.best, s.combo);
      if (s.combo >= 10) host.rewards.award('abx-combo-10');
      if (first) { mult = comboMult(s.combo); gain = Math.round((it.kind === 'rx' ? RX_XP : PIMP_XP) * mult); } else gain = BOUNCE_XP;
    } else {
      s.combo = 0;
      if (first) s.missed.push(it);
    }
    if (first) {
      s.firstTries++;
      if (ok) s.right++;
      record(it.drug, ok);
      if (ok && it.rx && !prog().rxRight.includes(it.rx)) {
        prog().rxRight.push(it.rx);
        if (prog().rxRight.length >= STEWARD_GOAL) host.rewards.award('abx-steward');
      }
    }
    s.xp += gain;
    host.rewards.addXp(gain);
    host.rewards.studied();
    host.rewards.sfx(ok ? 'ok' : 'bad');
    s.pick = i;
    s.phase = 'reveal';
    s.last = { ok, gain, mult };
    popXp = true;
    pendingScroll = 'verdict';
    persist();
    host.render();
  }

  function nextItem() {
    const s = drill;
    if (!s || s.done || s.phase !== 'reveal') return;
    const it = s.queue.shift()!;
    if (s.last && !s.last.ok && it.bounces < 1) {
      // Comes back a few questions later with the options reshuffled.
      it.bounces++;
      const opts = shuffle(it.options.map((text, i) => ({ text, i, drug: it.optDrugs[i] })));
      it.answer = opts.findIndex((o) => o.i === it.answer);
      it.options = opts.map((o) => o.text);
      it.optDrugs = opts.map((o) => o.drug);
      s.queue.splice(Math.min(BOUNCE_GAP, s.queue.length), 0, it);
    }
    s.phase = 'ask';
    s.pick = null;
    s.last = null;
    pendingScroll = 'top';
    if (!s.queue.length) {
      s.done = true;
      s.bonus = SET_BONUS;
      if (s.total >= 5 && !s.missed.length) { s.bonus += PERFECT_BONUS; host.rewards.award('abx-perfect'); }
      host.rewards.addXp(s.bonus);
      host.rewards.award('abx-first');
      host.rewards.celebrate();
      persist();
    }
    host.render();
  }

  // ---------- Spectrum Sprint ----------
  function sprintQ(s: Scope): SprintQ {
    const cats: DrugCat[] = s === 'all' ? ['bact', 'bact', 'bact', 'fungal', 'viral', 'para'] : [s];
    for (let tries = 0; tries < 100; tries++) {
      const cat = shuffle(cats)[0];
      const d = weightedPick(gridDrugs(cat), (x) => weight(x.id));
      const yes = Math.random() < 0.5;
      const cols = COLUMNS[cat].filter((c) => drillable(d, c.key) && (coverage(d, c.key) === 'yes') === yes);
      if (cols.length) return { drug: d.id, cat, col: shuffle(cols)[0], yes };
    }
    const d = gridDrugs('bact')[0];
    return { drug: d.id, cat: 'bact', col: COLUMNS.bact[0], yes: coverage(d, COLUMNS.bact[0].key) === 'yes' };
  }

  function startSprint() {
    sprint = {
      scope, q: sprintQ(scope), score: 0, answered: 0, misses: [], endsAt: Date.now() + SPRINT_SECONDS * 1000,
      locked: false, flash: null, done: false, newBest: false, xp: 0,
    };
    pendingScroll = 'top';
    if (location.hash === '#drugs/sprint') host.render(); else host.go('drugs/sprint');
  }

  function answerSprint(saysYes: boolean) {
    const sp = sprint;
    if (!sp || sp.done || sp.locked) return;
    const ok = saysYes === sp.q.yes;
    sp.answered++;
    sp.locked = true;
    sp.flash = { ok };
    record(sp.q.drug, ok);
    host.rewards.studied();
    if (ok) {
      sp.score++;
      sp.endsAt = Math.min(sp.endsAt + SPRINT_RIGHT * 1000, Date.now() + SPRINT_SECONDS * 1000);
    } else {
      sp.endsAt -= SPRINT_WRONG * 1000;
      sp.misses.push(sp.q);
    }
    host.rewards.sfx(ok ? 'ok' : 'bad');
    host.render();
    setTimeout(() => {
      if (sprint !== sp || sp.done) return;
      sp.q = sprintQ(sp.scope);
      sp.flash = null;
      sp.locked = false;
      host.render();
    }, ok ? 450 : 1800);
  }

  function endSprint() {
    const sp = sprint;
    if (!sp || sp.done) return;
    sp.done = true;
    sp.newBest = sp.score > prog().sprintBest;
    if (sp.newBest) prog().sprintBest = sp.score;
    sp.xp = sp.score * SPRINT_XP;
    host.rewards.addXp(sp.xp);
    if (sp.score >= 15) host.rewards.award('abx-sprint-15');
    if (sp.score >= 25) host.rewards.award('abx-sprint-25');
    if (sp.newBest && sp.score) host.rewards.celebrate();
    persist();
    host.render();
  }

  setInterval(() => {
    const sp = sprint;
    if (!sp || sp.done) return;
    const left = sp.endsAt - Date.now();
    if (left <= 0) { if (!sp.locked || left < -2000) endSprint(); return; }
    const fill = document.getElementById('sp-fill');
    const time = document.getElementById('sp-time');
    if (fill) { fill.style.width = `${Math.min(100, (left / (SPRINT_SECONDS * 1000)) * 100)}%`; fill.classList.toggle('low', left < 10_000); }
    if (time) time.textContent = `${Math.ceil(left / 1000)}s`;
  }, 100);

  // ---------- views ----------
  const back = (hash = 'drugs') => `<button class="icon-btn back" data-action="nav" data-hash="${hash}" aria-label="Back">‹</button>`;

  function scopeChips() {
    const opts: { id: Scope; label: string }[] = [{ id: 'all', label: 'All' }, ...CATS.map((c) => ({ id: c.id as Scope, label: `${c.icon} ${c.name}` }))];
    return `<div class="scope-chips" role="group" aria-label="Drug class">${opts.map((o) =>
      `<button class="scope-chip ${scope === o.id ? 'on' : ''}" data-action="d-scope" data-scope="${o.id}" aria-pressed="${scope === o.id}">${esc(o.label)}</button>`).join('')}</div>`;
  }

  function viewHub() {
    const p = prog();
    const inS = DRUGS.filter((d) => inScope(d, scope));
    const cases = CASES.filter((c) => scope === 'all' || c.cat === scope);
    const casesRight = cases.filter((c) => p.rxRight.includes(c.id)).length;
    const weak = DRUGS.filter((d) => shaky(d.id)).sort((a, b) => (stat(b.id)!.wrong - stat(a.id)!.wrong) || (stat(b.id)!.last - stat(a.id)!.last)).slice(0, 8);
    const mastery = CATS.map((c) => {
      const ds = DRUGS.filter((d) => d.cats.includes(c.id));
      const earned = ds.reduce((n, d) => n + stars(d.id), 0);
      const mastered = ds.filter((d) => stars(d.id) === 3).length;
      const frac = earned / (ds.length * 3);
      return `<button class="mastery-row" data-action="d-codex-cat" data-scope="${c.id}">
        <span class="m-icon" aria-hidden="true">${c.icon}</span>
        <span class="grow"><b>${esc(c.name)}</b> <span class="muted small">${mastered}/${ds.length} mastered</span>
          <span class="xpbar" aria-hidden="true"><span style="width:${Math.round(frac * 100)}%"></span></span></span>
        <span class="muted small">${earned}★</span></button>`;
    }).join('');

    return `<header class="top"><h1>Bugs &amp; Drugs</h1></header>
      ${host.rewards.hero()}
      <p class="muted small intro">${DRUGS.length} antimicrobials and ${CASES.length} clinical cases. Stars track how well you know each drug: 5 right in a row earns ★★★.</p>
      <section class="card mastery">${mastery}</section>
      ${host.hubExtras?.().top ?? ''}
      ${scopeChips()}
      <div class="play-grid">
        <section class="card mode mode-shift">
          <div class="mode-icon">🦠</div>
          <h2>Spectrum Sprint</h2>
          <p class="muted small">"Does ceftriaxone cover Pseudomonas?" Yes or no, as fast as you can. ${SPRINT_SECONDS} seconds, +${SPRINT_RIGHT}s per right answer, −${SPRINT_WRONG}s per miss. Best: <b>${p.sprintBest}</b></p>
          <button class="btn" data-action="d-sprint">Start sprint ⏱️</button>
        </section>
        <section class="card mode">
          <div class="mode-icon">🎤</div>
          <h2>Pimp me</h2>
          <p class="muted small">${SET_SIZE} rapid questions: name the drug from a clue, mechanisms, and "which one covers...". Drugs you miss come up more until you nail them.</p>
          <button class="btn" data-action="d-pimp">Pimp me (${inS.length} drugs)</button>
        </section>
        <section class="card mode">
          <div class="mode-icon">💉</div>
          <h2>Empiric Rx</h2>
          <p class="muted small">Short cases: pick the right drug and see why the others are wrong. Cases you haven't gotten right come first. <b>${casesRight}/${cases.length}</b> right so far.</p>
          <button class="btn" data-action="d-rx" ${cases.length ? '' : 'disabled'}>Start cases</button>
        </section>
        <section class="card mode">
          <div class="mode-icon">📖</div>
          <h2>Drug Codex</h2>
          <p class="muted small">Every drug as a card: mechanism, coverage, uses, toxicities, and pearls. Earn stars to fill it in. Each card has "Quiz me".</p>
          <div class="row tight"><button class="btn ghost" data-action="nav" data-hash="drugs/codex">Open Codex</button>
            <button class="btn ghost" data-action="nav" data-hash="drugs/grid/${scope === 'all' ? 'bact' : scope}">Spectrum Grid</button></div>
        </section>
        ${host.hubExtras?.().more ?? ''}
      </div>
      ${weak.length ? `<h2>Shaky drugs <span class="muted small">missed last time</span></h2>
        <div class="weak-list">${weak.map((d) => `<button class="weak-chip" data-action="nav" data-hash="drugs/codex/${d.id}">${esc(d.name)}</button>`).join('')}</div>
        <div class="row"><button class="btn" data-action="d-weak">Drill shaky drugs</button></div>` : ''}
      <details class="card how">
        <summary><b>How it works</b></summary>
        <ul>
          <li>Pimp: +${PIMP_XP} XP per right answer, Empiric Rx: +${RX_XP}. Combos multiply it: 3 in a row ×1.5, 6 ×2, 10 ×3.</li>
          <li>A miss comes back ${BOUNCE_GAP} questions later with the options reshuffled (+${BOUNCE_XP} when you get it). Finishing a set: +${SET_BONUS}; no misses: +${PERFECT_BONUS} more.</li>
          <li>Sprint: +${SPRINT_XP} XP per right answer. "Covers" means reliably, for empiric or directed treatment. Debatable combinations are never asked.</li>
          <li>Only first tries move your stars. ★ = got it right once, ★★ = 3 in a row, ★★★ = 5 in a row. A miss resets the streak.</li>
          <li>For studying, not prescribing: no doses, and local resistance patterns vary.</li>
        </ul>
      </details>`;
  }

  function drugMini(id: string | undefined, note: string) {
    const d = drugById(id);
    if (!d) return '';
    return `<div class="drug-mini"><button class="link" data-action="nav" data-hash="drugs/codex/${d.id}">${esc(d.name)}</button>
      <span class="muted small"> · ${esc(d.cls)}</span><span class="block small">${esc(note)}</span></div>`;
  }

  function viewDrill(s: DrillSet) {
    if (s.done) return viewDrillReport(s);
    const it = s.queue[0];
    const reveal = s.phase === 'reveal';
    const hud = `<header class="hud">
        <span class="hud-label">${esc(s.label)}</span>
        <span class="hud-chip" title="Questions answered">✔ ${s.firstTries}/${s.total}</span>
        <span class="hud-chip combo ${s.combo >= 3 ? 'hot' : ''}" title="Correct in a row">🔥 ${s.combo}${comboMult(s.combo) > 1 ? ` <small>×${comboMult(s.combo)}</small>` : ''}</span>
        <span class="hud-chip" title="XP this set">⭐ ${s.xp}</span>
        <button class="btn ghost small" data-action="d-quit">End</button>
      </header>
      <div class="shift-bar" aria-hidden="true"><span style="width:${Math.round((s.firstTries / Math.max(1, s.total)) * 100)}%"></span></div>`;
    const choices = `<ol class="choices">${it.options.map((text, i) => {
      const cls = [
        reveal && i === it.answer ? 'correct' : '',
        reveal && s.pick === i && i !== it.answer ? 'incorrect' : '',
        reveal && s.pick === i ? 'chosen' : '',
      ].join(' ');
      return `<li class="choice ${cls}"><button class="choice-btn" data-action="d-pick" data-i="${i}" ${reveal ? 'disabled' : ''}>
        <span class="letter">${LETTERS[i]}</span><span class="choice-text">${esc(text)}</span></button></li>`;
    }).join('')}</ol>`;
    let after = '';
    if (reveal && s.last) {
      const last = s.last;
      const pop = popXp && last.gain ? `<span class="xp-pop up">+${last.gain} XP</span>` : '';
      popXp = false;
      const bounces = !last.ok && it.bounces < 1;
      const title = last.ok ? (it.bounces ? '✅ Got it this time.' : '✅ Correct!') : bounces ? '❌ Not quite. This one comes back.' : '❌ Missed again.';
      const meta = [last.gain ? `+${last.gain} XP` : '', last.ok && last.mult > 1 ? `🔥 combo ×${last.mult}` : ''].filter(Boolean).join(' · ');
      const picked = s.pick !== null && s.pick !== it.answer ? it.optDrugs[s.pick] : undefined;
      const pickedDrug = drugById(picked);
      const isLast = s.queue.length === 1 && !bounces;
      after = `<section id="verdict" class="verdict ${last.ok ? 'ok' : 'bad'}">${pop}
          <div class="verdict-title">${title}</div>${meta ? `<div class="verdict-meta">${esc(meta)}</div>` : ''}</section>
        <section class="explanation card">
          <p>${esc(it.why)}</p>
          ${it.kind === 'pimp' ? drugMini(it.drug, drugById(it.drug)?.spectrum ?? '') : drugMini(it.drug, `Key drug for this case. ${drugById(it.drug)?.pearls[0] ?? ''}`)}
          ${pickedDrug ? drugMini(pickedDrug.id, `You picked this. ${it.prompt.startsWith('How does') ? pickedDrug.mech : pickedDrug.spectrum}`) : ''}
        </section>
        <div class="row end"><button class="btn big-btn" data-action="d-next">${isLast ? 'Finish 🏁' : 'Next ›'}</button></div>`;
    }
    return `${hud}
      <article class="question">
        <p class="muted small q-tag">${esc(it.tag)}${it.bounces ? ' · <span class="badge warn">↩ Back again</span>' : ''}</p>
        <p class="stem">${esc(it.prompt)}</p>
        ${choices}
      </article>
      ${after}
      <p class="muted small keys">Keys: A–D or 1–4 to answer · Enter for next</p>`;
  }

  function viewDrillReport(s: DrillSet) {
    const pctRight = s.firstTries ? Math.round((s.right / s.firstTries) * 100) : 0;
    const emoji = !s.firstTries ? '🚪' : pctRight === 100 ? '🏆' : pctRight >= 70 ? '👏' : '💪';
    const missedDrugs = [...new Set(s.missed.map((m) => m.drug).filter((x): x is string => !!x))];
    return `<header class="top"><h1>${s.mode === 'rx' ? 'Cases done' : 'Set done'}</h1></header>
      <section class="card report-hero">
        <div class="report-emoji">${emoji}</div>
        <div class="big">${pctRight}%</div>
        <p class="muted">first-try accuracy · ${esc(s.label)}</p>
      </section>
      <div class="stats">
        <div class="stat card"><b>${s.right}/${s.firstTries}</b><span class="muted small">right first try</span></div>
        <div class="stat card"><b>+${s.xp + s.bonus}</b><span class="muted small">XP${s.bonus ? ` (incl. +${s.bonus} bonus)` : ''}</span></div>
        <div class="stat card"><b>🔥 ${s.best}</b><span class="muted small">best combo</span></div>
      </div>
      ${s.missed.length ? `<h2>Review what you missed</h2>
        <ul class="items signout">${s.missed.map((m) => `<li class="item"><span class="name"><b>${esc(m.prompt)}</b>
          <span class="block">Answer: ${esc(m.options[m.answer])}</span><span class="block muted small">${esc(m.why)}</span></span></li>`).join('')}</ul>` : s.firstTries ? '<p class="hint">No misses. 🎉</p>' : ''}
      <div class="row">
        <button class="btn" data-action="d-again">Another set</button>
        ${missedDrugs.length ? `<button class="btn ghost" data-action="d-drill-missed" data-ids="${esc(missedDrugs.join(','))}">Drill the drugs I missed (${missedDrugs.length})</button>` : ''}
        <button class="btn ghost" data-action="d-hub">Back to Bugs &amp; Drugs</button>
      </div>`;
  }

  function viewSprint() {
    const sp = sprint;
    if (!sp) {
      return `<header class="top">${back()}<h1>Spectrum Sprint</h1></header>
        <section class="card stack center lt-ready">
          <div class="mode-icon big-icon">🦠</div>
          <p>A drug and a bug. Does the drug reliably cover it? Yes or no.<br>
          <b>${SPRINT_SECONDS} seconds</b> · +${SPRINT_RIGHT}s per right answer · −${SPRINT_WRONG}s per miss.</p>
          <p class="muted small">Best: <b>${prog().sprintBest}</b></p>
          ${scopeChips()}
          <button class="btn big-btn" data-action="d-sprint">Start ⏱️</button>
        </section>`;
    }
    if (sp.done) {
      return `<header class="top"><h1>Time!</h1></header>
        <section class="card report-hero">
          <div class="report-emoji">${sp.newBest && sp.score ? '🏆' : '🦠'}</div>
          <div class="big">${sp.score}</div>
          <p class="muted">right out of ${sp.answered}${sp.newBest && sp.score ? ' · <b>new best!</b>' : ` · best ${prog().sprintBest}`} · +${sp.xp} XP</p>
        </section>
        ${sp.misses.length ? `<h2>Review what you missed</h2>
          <ul class="items">${sp.misses.map((m) => { const d = drugById(m.drug)!; return `<li class="item"><span class="name">
            <b>${esc(d.name)} ${m.yes ? 'DOES' : 'does NOT'} cover ${esc(m.col.label)}.</b>
            <span class="block muted small">${esc(d.spectrum)}</span></span>
            <button class="btn ghost small" data-action="nav" data-hash="drugs/codex/${d.id}">Card</button></li>`; }).join('')}</ul>` : ''}
        <div class="row">
          <button class="btn" data-action="d-sprint">Again ⏱️</button>
          <button class="btn ghost" data-action="nav" data-hash="drugs/grid/${sp.scope === 'all' ? 'bact' : sp.scope}">Study the grid</button>
          <button class="btn ghost" data-action="d-hub">Back</button>
        </div>`;
    }
    const d = drugById(sp.q.drug)!;
    const left = Math.max(0, sp.endsAt - Date.now());
    const flash = sp.flash;
    return `<header class="hud">
        <span class="hud-label">🦠 Spectrum Sprint</span>
        <span class="hud-chip">✔ ${sp.score}</span>
        <span class="hud-chip timer-chip" id="sp-time">${Math.ceil(left / 1000)}s</span>
        <button class="btn ghost small" data-action="d-sprint-stop">Stop</button>
      </header>
      <div class="lt-bar"><span id="sp-fill" style="width:${Math.min(100, (left / (SPRINT_SECONDS * 1000)) * 100)}%"></span></div>
      <section class="card lt-card sprint-card ${flash ? (flash.ok ? 'flash-ok' : 'flash-bad') : ''}">
        <p class="muted small">${catOf(sp.q.cat).icon} Does</p>
        <p class="front">${esc(d.name)}</p>
        <p class="muted small">reliably cover</p>
        <p class="front bug">${esc(sp.q.col.label)}?</p>
        ${flash ? `<p class="sprint-note"><b>${flash.ok ? `✓ Right: it ${sp.q.yes ? 'covers it' : 'does not cover it'}.` : `✗ Actually, it ${sp.q.yes ? 'DOES cover it' : 'does NOT cover it'}.`}</b>${flash.ok ? '' : `<span class="block small">${esc(d.spectrum)}</span>`}</p>` : ''}
      </section>
      <div class="yn">
        <button class="btn yn-no" data-action="d-sp" data-yes="0" ${flash ? 'disabled' : ''}>✗ No <span class="key">N / ←</span></button>
        <button class="btn yn-yes" data-action="d-sp" data-yes="1" ${flash ? 'disabled' : ''}>✓ Yes <span class="key">Y / →</span></button>
      </div>`;
  }

  function viewCodex() {
    const groups: string[] = [];
    for (const c of CATS) {
      if (scope !== 'all' && scope !== c.id) continue;
      const ds = DRUGS.filter((d) => d.cats[0] === c.id || (scope === c.id && d.cats.includes(c.id)));
      const classes = [...new Set(ds.map((d) => d.cls))];
      groups.push(`<h2>${c.icon} ${esc(c.name)}</h2>` + classes.map((cls) => `<h3 class="cls-head">${esc(cls)}</h3>
        <div class="codex-grid">${ds.filter((d) => d.cls === cls).map((d) => {
          const n = stars(d.id);
          return `<button class="codex-tile s${n} ${shaky(d.id) ? 'shaky' : ''}" data-action="nav" data-hash="drugs/codex/${d.id}">
            <b>${esc(d.name)}</b><span class="stars" aria-label="${n} of 3 stars">${starText(n)}</span></button>`;
        }).join('')}</div>`).join(''));
    }
    const total = DRUGS.reduce((n, d) => n + stars(d.id), 0);
    return `<header class="top"><h1>Drug Codex</h1><span class="hud-chip">${total}/${DRUGS.length * 3}★</span></header>
      ${scopeChips()}
      ${groups.join('')}`;
  }

  function coverChips(d: Drug) {
    return d.cats.filter((c) => COLUMNS[c].some((col) => coverage(d, col.key) !== 'no')).map((c) => `<div class="cov-chips">${COLUMNS[c].map((col) => {
      const v = coverage(d, col.key);
      return `<span class="cov-chip cov-${v}" title="${esc(col.label)}: ${v === 'yes' ? 'covers' : v === 'some' ? 'variable or limited' : 'no'}">${v === 'yes' ? '✓' : v === 'some' ? '~' : '✗'} ${esc(col.short)}</span>`;
    }).join('')}</div>`).join('');
  }

  function viewDrug(id: string) {
    const d = drugById(id);
    if (!d) return viewCodex();
    const s = stat(id);
    const n = stars(id);
    const cases = CASES.filter((c) => c.drug === id).length;
    const list = (items: string[]) => `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    return `<header class="top">${back('drugs/codex')}<h1>${esc(d.name)}</h1></header>
      <section class="card drug-card">
        <div class="row between tight">
          <span>${d.cats.map((c) => `<span class="badge">${catOf(c).icon} ${esc(catOf(c).name)}</span>`).join(' ')} <span class="badge">${esc(d.cls)}</span></span>
          <span class="stars big-stars" aria-label="${n} of 3 stars">${starText(n)}</span>
        </div>
        ${d.also ? `<p class="muted small">Also: ${esc(d.also)}</p>` : ''}
        <p class="muted small">${s ? `${s.right} right · ${s.wrong} wrong · ${s.streak} in a row` : 'Not quizzed yet.'}</p>
        <h3>Mechanism</h3><p>${esc(d.mech)}</p>
        <h3>Spectrum</h3><p>${esc(d.spectrum)}</p>
        ${d.noGrid ? '' : coverChips(d)}
        <h3>Uses</h3>${list(d.uses)}
        <h3>Toxicities &amp; interactions</h3>${list(d.tox)}
        <h3>Pearls</h3>${list(d.pearls)}
        <h3>Buzzwords</h3>${list(d.clues)}
      </section>
      <div class="row">
        <button class="btn" data-action="d-quiz-drug" data-id="${d.id}">Quiz me on this drug${cases ? ` (+${plural(cases, 'case')})` : ''}</button>
        <button class="btn ghost" data-action="nav" data-hash="drugs/grid/${d.cats[0]}">See it on the grid</button>
      </div>`;
  }

  function viewGrid(cat: DrugCat) {
    const cols = COLUMNS[cat];
    const ds = gridDrugs(cat);
    const rows: string[] = [];
    let lastCls = '';
    for (const d of ds) {
      if (d.cls !== lastCls) { rows.push(`<tr class="cls-row"><th colspan="${cols.length + 1}">${esc(d.cls)}</th></tr>`); lastCls = d.cls; }
      rows.push(`<tr><th scope="row"><button class="link" data-action="nav" data-hash="drugs/codex/${d.id}">${esc(d.name)}</button></th>${cols.map((c) => {
        const v = coverage(d, c.key);
        return `<td class="cell cov-${v}" data-action="d-cell" title="${esc(`${d.name} · ${c.label}`)}"><span>${v === 'yes' ? '✓' : v === 'some' ? '~' : ''}</span></td>`;
      }).join('')}</tr>`);
    }
    return `<header class="top"><h1>Spectrum Grid</h1>
        <span class="row tight"><button class="btn ghost small" data-action="nav" data-hash="drugs/fill/${cat}">✏️ Fill it in</button>
        <button class="btn ghost small" data-action="d-grid-hide" aria-pressed="${gridHidden}">${gridHidden ? '👁️ Show all' : '🙈 Quiz mode'}</button></span></header>
      <div class="tabs-inline wrap">${CATS.map((c) => `<button class="${c.id === cat ? 'on' : ''}" data-action="nav" data-hash="drugs/grid/${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div>
      <p class="muted small">✓ reliably covers · ~ variable, limited, or only in combination · blank: no. ${gridHidden ? '<b>Quiz mode:</b> answers are hidden. Guess, then tap a cell to check it.' : 'Turn on quiz mode to hide the answers and test yourself.'}</p>
      <div class="grid-wrap"><table class="spectrum ${gridHidden ? 'hidden-mode' : ''}">
        <thead><tr><th></th>${cols.map((c) => `<th scope="col" title="${esc(c.label)}"><span>${esc(c.short)}</span></th>`).join('')}</tr></thead>
        <tbody>${rows.join('')}</tbody></table></div>
      <details class="card how"><summary><b>Column key</b></summary><ul>${cols.map((c) => `<li><b>${esc(c.short)}</b>: ${esc(c.label)}</li>`).join('')}</ul></details>`;
  }

  function view(rest: string[]): string {
    switch (rest[0]) {
      case 'pimp':
      case 'rx':
        if (drill && drill.mode === rest[0]) return viewDrill(drill);
        return viewHub();
      case 'sprint':
        return viewSprint();
      case 'codex':
        return rest[1] ? viewDrug(rest[1]) : viewCodex();
      case 'grid':
        return viewGrid(isCat(rest[1]) ? rest[1] : 'bact');
      default:
        return viewHub();
    }
  }

  function afterRender() {
    if (pendingScroll === 'verdict') document.getElementById('verdict')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    else if (pendingScroll === 'top') window.scrollTo(0, 0);
    pendingScroll = null;
  }

  // ---------- input ----------
  type Action = (el: HTMLElement) => void;
  const actions: Record<string, Action> = {
    'd-scope': (el) => { const s = el.dataset.scope; scope = isCat(s) ? s : 'all'; host.render(); },
    'd-codex-cat': (el) => { const s = el.dataset.scope; scope = isCat(s) ? s : 'all'; host.go('drugs/codex'); },
    'd-sprint': () => startSprint(),
    'd-sprint-stop': () => endSprint(),
    'd-sp': (el) => answerSprint(el.dataset.yes === '1'),
    'd-pimp': () => startPimp(),
    'd-rx': () => startRx(),
    'd-weak': () => startPimp(DRUGS.filter((d) => shaky(d.id)).map((d) => d.id).slice(0, 8), 'Shaky drugs'),
    'd-drill-missed': (el) => startPimp((el.dataset.ids ?? '').split(',').filter(Boolean), 'Missed drugs'),
    'd-quiz-drug': (el) => { const d = drugById(el.dataset.id); if (d) startPimp([d.id], d.name); },
    'd-pick': (el) => pickAnswer(Number(el.dataset.i)),
    'd-next': () => nextItem(),
    'd-quit': () => {
      const s = drill;
      if (!s || s.done) return;
      if (s.firstTries && !confirm('End this set? There is no finishing bonus.')) return;
      drill = null;
      host.go('drugs');
    },
    'd-again': () => {
      const s = drill;
      if (!s) return startPimp();
      scope = s.scope;
      if (s.mode === 'rx') startRx(); else startPimp(s.focus, s.focus ? s.label : undefined);
    },
    'd-hub': () => { drill = null; sprint = null; host.go('drugs'); },
    'd-grid-hide': () => { gridHidden = !gridHidden; host.render(); },
    'd-cell': (el) => { if (gridHidden) el.classList.toggle('shown'); },
  };

  function onKey(e: KeyboardEvent, rest: string[]): boolean {
    const key = e.key.toLowerCase();
    if ((rest[0] === 'pimp' || rest[0] === 'rx') && drill && !drill.done && drill.mode === rest[0]) {
      if (drill.phase === 'ask') {
        const n = '1234'.indexOf(key) >= 0 ? '1234'.indexOf(key) : 'abcd'.indexOf(key);
        if (key.length === 1 && n >= 0) { e.preventDefault(); pickAnswer(n); return true; }
      } else if (key === 'enter' || key === 'arrowright' || key === 'n') {
        e.preventDefault();
        nextItem();
        return true;
      }
    }
    if (rest[0] === 'sprint' && sprint && !sprint.done) {
      if (key === 'y' || key === 'arrowright') { e.preventDefault(); answerSprint(true); return true; }
      if (key === 'n' || key === 'arrowleft') { e.preventDefault(); answerSprint(false); return true; }
    }
    return false;
  }

  /** Forget in-memory state (after erasing or importing progress). */
  function reset() { drill = null; sprint = null; }

  /** What the Trainer (trainer.ts) reuses: mastery tracking and the question generators. */
  const api = { record, weight, stars, shaky, clueQ, mechQ, coverQ, rxItem, persist };

  return { view, afterRender, actions, onKey, reset, api };
}
