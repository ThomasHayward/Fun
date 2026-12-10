// The Trainer: build-your-own drills with every setting exposed, the way EKG practice sites let you
// pick rhythms, length, and timing. Also the Mechanism Map, "Write the orders", and Tox Match.
//
// Question types (all generated from abx.ts and trainer-data.ts, so new data shows up automatically):
//   clue · mech · cover   single-best-answer, reused from Pimp me
//   map                   tap where the drug acts on a cell diagram
//   multi                 select every drug that covers a bug
//   build                 tap everything one drug covers
//   toxd · dtox           signature toxicity → drug, drug → toxicity
//   case                  Empiric Rx cases
//   reg                   write the orders: build a regimen from a palette of drugs
import { CASES, CATS, COLUMNS, DRUGS, type Drug, type DrugCat } from './abx.js';
import { catOf, coverage, drillable, drugById, gridDrugs, type DrugHost, type Item } from './drugs.js';
import { MAPS, REGIMENS, SITES, TOX, type MapId, type Regimen, type ToxTag } from './trainer-data.js';
import type { Cfg, Preset } from './store.js';
import { esc, LETTERS, plural, shuffle } from './util.js';

export type QType = 'clue' | 'mech' | 'map' | 'cover' | 'multi' | 'build' | 'toxd' | 'dtox' | 'case' | 'reg';

export const QTYPES: { id: QType; icon: string; name: string; desc: string }[] = [
  { id: 'clue', icon: '🔎', name: 'Name that drug', desc: 'A buzzword or classic fact. Which drug?' },
  { id: 'mech', icon: '⚙️', name: 'Mechanism', desc: 'Pick how the drug works.' },
  { id: 'map', icon: '🗺️', name: 'Where it acts', desc: 'Tap the target on a cell diagram.' },
  { id: 'cover', icon: '🎯', name: 'Which one covers', desc: 'Which drug covers (or misses) a bug.' },
  { id: 'multi', icon: '☑️', name: 'Select all that cover', desc: 'Pick every drug that covers a bug.' },
  { id: 'build', icon: '🧱', name: 'Build the spectrum', desc: 'Tap everything one drug covers.' },
  { id: 'toxd', icon: '☠️', name: 'Toxicity → drug', desc: 'Which drug causes this side effect?' },
  { id: 'dtox', icon: '⚠️', name: 'Drug → toxicity', desc: 'What is this drug known for?' },
  { id: 'case', icon: '💉', name: 'Empiric cases', desc: 'Short vignettes: pick the drug.' },
  { id: 'reg', icon: '📝', name: 'Write the orders', desc: 'Build the full regimen from a palette.' },
];
const isQType = (id: string): id is QType => QTYPES.some((q) => q.id === id);
/** The chosen question types, ignoring any this version doesn't know (from an older or newer save). */
const typesOf = (c: Cfg): QType[] => c.types.filter(isQType);

export const defaultCfg = (): Cfg => ({ off: [], types: ['clue', 'mech', 'map', 'cover', 'multi', 'toxd', 'case', 'reg'], length: 20, timer: 0, exam: false, weak: false });

const BUILT_IN: Preset[] = [
  { name: 'Shelf mix', cfg: defaultCfg() },
  { name: 'Coverage gauntlet', cfg: { ...defaultCfg(), types: ['cover', 'multi', 'build'], off: classesOf(['fungal', 'viral', 'para'], true) } },
  { name: 'Toxicity blitz', cfg: { ...defaultCfg(), types: ['toxd', 'dtox'], timer: 15 } },
  { name: 'Mechanisms', cfg: { ...defaultCfg(), types: ['mech', 'map'] } },
  { name: 'Ward orders', cfg: { ...defaultCfg(), types: ['reg', 'case'], length: 10 } },
  { name: 'β-lactam ladder', cfg: { ...defaultCfg(), types: ['clue', 'cover', 'multi', 'build', 'map'], off: allClasses().filter((c) => !['Penicillins', 'Cephalosporins', 'Carbapenems', 'Monobactam'].includes(c)) } },
  { name: 'Mock exam', cfg: { ...defaultCfg(), types: QTYPES.map((q) => q.id), length: 40, timer: 45, exam: true } },
];

function allClasses(): string[] { return [...new Set(DRUGS.map((d) => d.cls))]; }
/** Classes whose drugs are all in (or, with `only`, all outside) the given categories. */
function classesOf(cats: DrugCat[], only = false): string[] {
  return allClasses().filter((cls) => {
    const ds = DRUGS.filter((d) => d.cls === cls);
    return only ? ds.every((d) => cats.includes(d.cats[0])) : ds.some((d) => d.cats.some((c) => cats.includes(c)));
  });
}

// ---------- items ----------
interface Base { type: QType; tag: string; prompt: string; why: string; drug?: string; rx?: string; bounces: number; key: string }
interface McItem extends Base { ui: 'mc'; options: string[]; answer: number; optDrugs: (string | undefined)[] }
interface MultiItem extends Base { ui: 'multi'; options: { text: string; drug?: string; correct: boolean; note?: string }[] }
interface MapItem extends Base { ui: 'map'; map: MapId; zone: string }
interface RegItem extends Base { ui: 'reg'; palette: string[]; accept: string[][] }
type TItem = McItem | MultiItem | MapItem | RegItem;

interface Result { item: TItem; ok: boolean; timedOut: boolean; answer: string }

interface Run {
  cfg: Cfg;
  label: string;
  focus: string[] | null; // limit to these drug ids (e.g. "drill what I missed")
  queue: TItem[];
  served: Set<string>;
  results: Result[]; // first tries only
  phase: 'ask' | 'reveal';
  sel: Set<string>; // current selection for multi / build / reg ("0", "1", ... or palette labels)
  pick: string | null; // current pick for mc / map
  last: { ok: boolean; gain: number; mult: number; timedOut: boolean } | null;
  combo: number;
  best: number;
  xp: number;
  bonus: number;
  endsAt: number; // per-question deadline (0 = untimed)
  done: boolean;
}

interface MatchBoard { pairs: { drug: string; tox: string }[]; left: string[]; right: string[]; matched: Set<string>; missed: Set<string>; pickDrug: string | null; flash: string | null }
interface Match { board: MatchBoard; round: number; rounds: number; mistakes: number; started: number; xp: number; done: boolean; secs: number; newBest: boolean }

const XP_SIMPLE = 8;
const XP_RICH = 11;
const BOUNCE_XP = 3;
const SET_BONUS = 15;
const PERFECT_BONUS = 20;
const BOUNCE_GAP = 3;
const ENDLESS_BUFFER = 3;
const MATCH_PAIRS = 5;
const MATCH_ROUNDS = 3;
const comboMult = (combo: number) => (combo >= 10 ? 3 : combo >= 6 ? 2 : combo >= 3 ? 1.5 : 1);

export type Api = {
  record: (drugId: string | undefined, ok: boolean) => void;
  weight: (id: string) => number;
  stars: (id: string) => number;
  shaky: (id: string) => boolean;
  clueQ: (d: Drug, cat: DrugCat) => Item | null;
  mechQ: (d: Drug, cat: DrugCat) => Item | null;
  coverQ: (d: Drug, cat: DrugCat) => Item | null;
  rxItem: (c: (typeof CASES)[number]) => Item;
  persist: () => void;
};

export function createTrainer(host: DrugHost, api: Api) {
  let run: Run | null = null;
  let match: Match | null = null;
  let mapPick: string | null = null; // zone selected in the map explorer
  let endArmed = false; // "End" was tapped once during a drill
  let pendingScroll: 'top' | 'verdict' | null = null;
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const prog = () => host.db().drugs;
  const cfg = (): Cfg => { const c = prog().custom; return c ? { ...defaultCfg(), ...c } : defaultCfg(); };
  const setCfg = (c: Cfg) => { prog().custom = c; api.persist(); };

  // ---------- pools ----------
  function pool(c: Cfg, focus: string[] | null): Drug[] {
    const off = new Set(c.off);
    let ds = DRUGS.filter((d) => !off.has(d.cls));
    if (focus) ds = DRUGS.filter((d) => focus.includes(d.id));
    if (c.weak) {
      const weak = ds.filter((d) => api.shaky(d.id) || api.stars(d.id) < 2);
      if (weak.length) ds = weak;
    }
    return ds;
  }

  function weightedPick<T>(items: T[], w: (t: T) => number): T {
    const total = items.reduce((sum, t) => sum + w(t), 0);
    let r = Math.random() * total;
    for (const t of items) { r -= w(t); if (r <= 0) return t; }
    return items[items.length - 1];
  }
  const pickDrug = (ds: Drug[]) => weightedPick(ds, (d) => api.weight(d.id));
  const gridCat = (d: Drug): DrugCat | undefined => shuffle(d.cats.filter((c) => gridDrugs(c).some((x) => x.id === d.id)))[0];

  // ---------- generators ----------
  function fromItem(type: QType, it: Item | null): McItem | null {
    if (!it) return null;
    return { ui: 'mc', type, tag: it.tag, prompt: it.prompt, why: it.why, drug: it.drug, rx: it.rx, bounces: 0, key: it.prompt + it.options[it.answer], options: it.options, answer: it.answer, optDrugs: it.optDrugs };
  }

  function genMap(ds: Drug[]): MapItem | null {
    const cands = ds.filter((d) => SITES[d.id]);
    if (!cands.length) return null;
    const d = pickDrug(cands);
    const site = SITES[d.id];
    const m = MAPS[site.map];
    return { ui: 'map', type: 'map', tag: `${m.icon} Where it acts`, prompt: `Where does ${d.name} act?`, why: d.mech, drug: d.id, bounces: 0, key: `map-${d.id}`, map: site.map, zone: site.zone };
  }

  function genMulti(ds: Drug[]): MultiItem | null {
    for (let tries = 0; tries < 30; tries++) {
      const anchor = pickDrug(ds);
      const cat = gridCat(anchor);
      if (!cat) continue;
      const col = shuffle(COLUMNS[cat].filter((c) => drillable(anchor, c.key)))[0];
      if (!col) continue;
      const fair = gridDrugs(cat).filter((d) => drillable(d, col.key));
      const yes = shuffle(fair.filter((d) => d.id !== anchor.id && coverage(d, col.key) === 'yes'));
      const no = shuffle(fair.filter((d) => d.id !== anchor.id && coverage(d, col.key) === 'no'));
      const anchorYes = coverage(anchor, col.key) === 'yes';
      const nYes = 1 + Math.floor(Math.random() * 3) + (anchorYes ? 0 : 1); // 2-4 covering drugs in total
      const picks = [anchor, ...yes.slice(0, nYes - (anchorYes ? 1 : 0)), ...no.slice(0, 5 - nYes + (anchorYes ? 1 : 0))];
      if (picks.length < 5 || picks.filter((d) => coverage(d, col.key) === 'yes').length < 1) continue;
      const options = shuffle(picks.slice(0, 6)).map((d) => ({ text: d.name, drug: d.id, correct: coverage(d, col.key) === 'yes', note: d.spectrum }));
      return {
        ui: 'multi', type: 'multi', tag: `${catOf(cat).icon} Select all that apply`, prompt: `Which of these reliably cover ${col.label}? Select all that apply.`,
        why: `Covers ${col.short}: ${options.filter((o) => o.correct).map((o) => o.text).join(', ')}.`, drug: anchor.id, bounces: 0, key: `multi-${col.key}-${options.map((o) => o.drug).sort().join()}`, options,
      };
    }
    return null;
  }

  function genBuild(ds: Drug[]): MultiItem | null {
    const cands = shuffle(ds.filter((d) => !d.noGrid && gridCat(d)));
    for (const d of cands.slice(0, 20)) {
      const cat = gridCat(d)!;
      const cols = COLUMNS[cat].filter((c) => drillable(d, c.key));
      if (cols.length < 4 || !cols.some((c) => coverage(d, c.key) === 'yes')) continue;
      const hidden = COLUMNS[cat].length - cols.length;
      return {
        ui: 'multi', type: 'build', tag: `${catOf(cat).icon} Build the spectrum`, prompt: `Tap everything ${d.name} reliably covers.`,
        why: `${d.spectrum}${hidden ? ` (${plural(hidden, 'borderline column')} left out.)` : ''}`, drug: d.id, bounces: 0, key: `build-${d.id}`,
        options: cols.map((c) => ({ text: c.short, correct: coverage(d, c.key) === 'yes', note: c.label })),
      };
    }
    return null;
  }

  const toxOf = (id: string) => TOX.filter((t) => t.drugs.includes(id));
  const toxClear = (t: ToxTag, id: string) => !t.drugs.includes(id) && !(t.also ?? []).includes(id);

  function genToxD(ds: Drug[]): McItem | null {
    const ids = new Set(ds.map((d) => d.id));
    const tags = shuffle(TOX.filter((t) => t.drugs.some((x) => ids.has(x))));
    for (const t of tags) {
      const answer = drugById(shuffle(t.drugs.filter((x) => ids.has(x)))[0])!;
      // Wrong answers: drugs famous for something else, preferably from the same category.
      const others = DRUGS.filter((d) => toxClear(t, d.id) && toxOf(d.id).length);
      const same = shuffle(others.filter((d) => d.cats.some((c) => answer.cats.includes(c))));
      const wrong = [...same, ...shuffle(others.filter((d) => !same.includes(d)))].slice(0, 3);
      if (wrong.length < 3) continue;
      const opts = shuffle([answer, ...wrong]);
      return {
        ui: 'mc', type: 'toxd', tag: '☠️ Toxicity → drug', prompt: `Which drug is classically linked to this? ${t.label}.`,
        why: `${t.label}: ${t.drugs.map((x) => drugById(x)!.name).join(', ')}${t.also?.length ? `. Also seen with ${t.also.map((x) => drugById(x)!.name).join(', ')}` : ''}.`,
        drug: answer.id, bounces: 0, key: `toxd-${t.id}-${answer.id}`, options: opts.map((d) => d.name), answer: opts.indexOf(answer), optDrugs: opts.map((d) => d.id),
      };
    }
    return null;
  }

  function genDTox(ds: Drug[]): McItem | null {
    const cands = shuffle(ds.filter((d) => toxOf(d.id).length));
    for (const d of cands) {
      const t = shuffle(toxOf(d.id))[0];
      const wrong = shuffle(TOX.filter((x) => x.id !== t.id && toxClear(x, d.id))).slice(0, 3);
      if (wrong.length < 3) continue;
      const opts = shuffle([t, ...wrong]);
      return {
        ui: 'mc', type: 'dtox', tag: '⚠️ Drug → toxicity', prompt: `${d.name}: which toxicity is it known for?`,
        why: `${d.name}: ${d.tox.join('; ')}.`, drug: d.id, bounces: 0, key: `dtox-${d.id}-${t.id}`,
        options: opts.map((x) => x.label), answer: opts.indexOf(t), optDrugs: opts.map((x) => (x === t ? d.id : x.drugs[0])),
      };
    }
    return null;
  }

  function genCase(ds: Drug[]): McItem | null {
    const ids = new Set(ds.map((d) => d.id));
    const right = new Set(prog().rxRight);
    const cases = shuffle(CASES.filter((c) => c.drug && ids.has(c.drug)));
    cases.sort((a, b) => Number(right.has(a.id)) - Number(right.has(b.id)));
    const c = cases[Math.floor(Math.random() * Math.min(3, cases.length))];
    return c ? fromItem('case', api.rxItem(c)) : null;
  }

  function regItem(r: Regimen): RegItem {
    return { ui: 'reg', type: 'reg', tag: `📝 Write the orders · ${r.title}`, prompt: r.stem, why: r.why, drug: r.drug, bounces: 0, key: r.id, palette: shuffle(r.palette), accept: r.accept };
  }

  function genReg(ds: Drug[]): RegItem | null {
    const ids = new Set(ds.map((d) => d.id));
    const regs = REGIMENS.filter((r) => r.drugs.some((x) => ids.has(x)));
    return regs.length ? regItem(shuffle(regs)[0]) : null;
  }

  function generate(type: QType, ds: Drug[]): TItem | null {
    switch (type) {
      case 'clue': case 'mech': case 'cover': {
        const d = pickDrug(ds);
        const cat = shuffle(d.cats)[0];
        return fromItem(type, (type === 'clue' ? api.clueQ : type === 'mech' ? api.mechQ : api.coverQ)(d, cat));
      }
      case 'map': return genMap(ds);
      case 'multi': return genMulti(ds);
      case 'build': return genBuild(ds);
      case 'toxd': return genToxD(ds);
      case 'dtox': return genDTox(ds);
      case 'case': return genCase(ds);
      case 'reg': return genReg(ds);
    }
  }

  /** Which of the chosen types can produce anything for this pool. */
  function possibleTypes(c: Cfg, focus: string[] | null): QType[] {
    const ds = pool(c, focus);
    if (!ds.length) return [];
    return typesOf(c).filter((t) => { for (let i = 0; i < 6; i++) if (generate(t, ds)) return true; return false; });
  }

  function nextItems(r: Run, n: number): TItem[] {
    const ds = pool(r.cfg, r.focus);
    const out: TItem[] = [];
    const types = typesOf(r.cfg).length ? typesOf(r.cfg) : (defaultCfg().types as QType[]);
    for (let tries = 0; out.length < n && tries < n * 25; tries++) {
      const it = generate(shuffle(types)[0], ds);
      if (!it || r.served.has(it.key)) continue;
      r.served.add(it.key);
      out.push(it);
    }
    // Small pools run out of new questions: allow repeats rather than stopping short.
    if (out.length < n) r.served.clear();
    return out;
  }

  function start(c: Cfg, label: string, focus: string[] | null = null) {
    if (!typesOf(c).length) return host.toast('Pick at least one question type.');
    if (!pool(c, focus).length) return host.toast('No drugs match those settings.');
    if (!possibleTypes(c, focus).length) return host.toast('Those question types have nothing for the drugs you picked. Try more classes or types.');
    endArmed = false;
    run = {
      cfg: c, label, focus, queue: [], served: new Set(), results: [], phase: 'ask', sel: new Set(), pick: null, last: null,
      combo: 0, best: 0, xp: 0, bonus: 0, endsAt: 0, done: false,
    };
    run.queue = nextItems(run, c.length || ENDLESS_BUFFER + 1);
    if (!run.queue.length) { run = null; return host.toast('Could not build questions with those settings.'); }
    armTimer();
    pendingScroll = 'top';
    if (location.hash === '#drugs/train') host.render(); else host.go('drugs/train');
  }

  const armTimer = () => { if (run) run.endsAt = run.cfg.timer ? Date.now() + run.cfg.timer * 1000 : 0; };

  // ---------- answering ----------
  const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

  function grade(it: TItem, r: Run): { ok: boolean; answer: string } {
    switch (it.ui) {
      case 'mc': return { ok: r.pick === String(it.answer), answer: it.options[it.answer] };
      case 'map': return { ok: r.pick === it.zone, answer: MAPS[it.map].zones.find((z) => z.id === it.zone)!.label };
      case 'multi': {
        const want = it.options.map((o, i) => (o.correct ? String(i) : '')).filter(Boolean);
        return { ok: sameSet([...r.sel], want), answer: it.options.filter((o) => o.correct).map((o) => o.text).join(', ') || 'None of them' };
      }
      case 'reg': return { ok: it.accept.some((a) => sameSet([...r.sel], a)), answer: it.accept.map((a) => a.join(' + ')).join('  or  ') };
    }
  }

  function submit(timedOut = false) {
    const r = run;
    if (!r || r.done || r.phase !== 'ask') return;
    const it = r.queue[0];
    if (!it) return;
    const { ok, answer } = grade(it, r);
    const first = it.bounces === 0;
    let gain = 0;
    let mult = 1;
    if (ok) {
      r.combo++;
      r.best = Math.max(r.best, r.combo);
      if (r.combo >= 10) host.rewards.award('abx-combo-10');
      if (first) { mult = comboMult(r.combo); gain = Math.round((it.ui === 'mc' && it.type !== 'case' ? XP_SIMPLE : XP_RICH) * mult); } else gain = BOUNCE_XP;
    } else r.combo = 0;
    if (first) {
      r.results.push({ item: it, ok, timedOut, answer });
      // "Select all" questions grade every drug in them; everything else credits its main drug.
      if (it.ui === 'multi' && it.type === 'multi') it.options.forEach((o, i) => api.record(o.drug, o.correct === r.sel.has(String(i))));
      else api.record(it.drug, ok);
      if (ok && it.rx && !prog().rxRight.includes(it.rx)) {
        prog().rxRight.push(it.rx);
        if (prog().rxRight.length >= 25) host.rewards.award('abx-steward');
      }
    }
    r.xp += gain;
    host.rewards.addXp(gain);
    host.rewards.studied();
    host.rewards.sfx(ok ? 'ok' : 'bad');
    r.last = { ok, gain, mult, timedOut };
    api.persist();
    if (r.cfg.exam) { advance(); return; }
    r.phase = 'reveal';
    r.endsAt = 0;
    pendingScroll = 'verdict';
    host.render();
  }

  function advance() {
    const r = run;
    if (!r || r.done) return;
    const it = r.queue.shift()!;
    if (!r.cfg.exam && r.last && !r.last.ok && it.bounces < 1) {
      it.bounces++;
      if (it.ui === 'mc') {
        const opts = shuffle(it.options.map((text, i) => ({ text, i, drug: it.optDrugs[i] })));
        it.answer = opts.findIndex((o) => o.i === it.answer);
        it.options = opts.map((o) => o.text);
        it.optDrugs = opts.map((o) => o.drug);
      } else if (it.ui === 'multi' && it.type === 'multi') it.options = shuffle(it.options);
      else if (it.ui === 'reg') it.palette = shuffle(it.palette);
      r.queue.splice(Math.min(BOUNCE_GAP, r.queue.length), 0, it);
    }
    if (!r.cfg.length && r.queue.length < ENDLESS_BUFFER) r.queue.push(...nextItems(r, ENDLESS_BUFFER));
    endArmed = false;
    r.phase = 'ask';
    r.sel = new Set();
    r.pick = null;
    r.last = null;
    pendingScroll = 'top';
    if (!r.queue.length) return finish();
    armTimer();
    host.render();
  }

  function finish() {
    const r = run;
    if (!r || r.done) return;
    r.done = true;
    r.endsAt = 0;
    const n = r.results.length;
    if (n >= 10) {
      r.bonus = SET_BONUS;
      if (r.results.every((x) => x.ok)) { r.bonus += PERFECT_BONUS; host.rewards.award('abx-perfect'); }
      host.rewards.award('abx-first');
      host.rewards.celebrate();
    }
    host.rewards.addXp(r.bonus);
    api.persist();
    pendingScroll = 'top';
    host.render();
  }

  // Per-question timer.
  setInterval(() => {
    const r = run;
    if (!r || r.done || r.phase !== 'ask' || !r.endsAt || !location.hash.startsWith('#drugs/train')) return;
    const left = r.endsAt - Date.now();
    if (left <= 0) { submit(true); return; }
    const fill = document.getElementById('t-fill');
    const time = document.getElementById('t-time');
    if (fill) { fill.style.width = `${Math.min(100, (left / (r.cfg.timer * 1000)) * 100)}%`; fill.classList.toggle('low', left < 5000); }
    if (time) time.textContent = `${Math.ceil(left / 1000)}s`;
  }, 100);

  // ---------- Tox Match ----------
  function newBoard(): MatchBoard {
    for (let tries = 0; tries < 200; tries++) {
      const pairs: { drug: string; tox: string }[] = [];
      for (const t of shuffle(TOX)) {
        if (pairs.length === MATCH_PAIRS) break;
        const d = shuffle(t.drugs)[0];
        // Each drug must match only its own toxicity on the board, and each toxicity only its own drug.
        const clash = pairs.some((p) => p.drug === d || !toxClear(t, p.drug) || !toxClear(TOX.find((x) => x.id === p.tox)!, d));
        if (!clash) pairs.push({ drug: d, tox: t.id });
      }
      if (pairs.length === MATCH_PAIRS) {
        return { pairs, left: shuffle(pairs.map((p) => p.drug)), right: shuffle(pairs.map((p) => p.tox)), matched: new Set(), missed: new Set(), pickDrug: null, flash: null };
      }
    }
    throw new Error('Could not build a Tox Match board.');
  }

  function startMatch() {
    match = { board: newBoard(), round: 1, rounds: MATCH_ROUNDS, mistakes: 0, started: Date.now(), xp: 0, done: false, secs: 0, newBest: false };
    pendingScroll = 'top';
    if (location.hash === '#drugs/match') host.render(); else host.go('drugs/match');
  }

  function matchTap(side: 'drug' | 'tox', id: string) {
    const m = match;
    if (!m || m.done) return;
    const b = m.board;
    if (side === 'drug') {
      if (b.matched.has(id)) return;
      b.pickDrug = b.pickDrug === id ? null : id;
      b.flash = null;
      host.render();
      return;
    }
    if (!b.pickDrug || [...b.matched].some((d) => b.pairs.find((p) => p.drug === d)!.tox === id)) return;
    const drug = b.pickDrug;
    const ok = b.pairs.some((p) => p.drug === drug && p.tox === id);
    host.rewards.studied();
    host.rewards.sfx(ok ? 'ok' : 'bad');
    if (ok) {
      b.matched.add(drug);
      api.record(drug, !b.missed.has(drug));
      const gain = b.missed.has(drug) ? 1 : 4;
      m.xp += gain;
      host.rewards.addXp(gain);
      b.pickDrug = null;
      b.flash = null;
      if (b.matched.size === b.pairs.length) {
        if (!b.missed.size) { m.xp += 10; host.rewards.addXp(10); }
        if (m.round >= m.rounds) {
          m.done = true;
          m.secs = Math.round((Date.now() - m.started) / 1000);
          const best = prog().matchBest ?? 0;
          m.newBest = !m.mistakes && (!best || m.secs < best);
          if (m.newBest) { prog().matchBest = m.secs; host.rewards.celebrate(); }
        }
      }
    } else {
      m.mistakes++;
      b.missed.add(drug);
      b.flash = id;
      setTimeout(() => { if (match === m && b.flash === id) { b.flash = null; host.render(); } }, 700);
    }
    api.persist();
    host.render();
  }

  function nextBoard() {
    const m = match;
    if (!m || m.done) return;
    m.round++;
    m.board = newBoard();
    host.render();
  }

  // ---------- views ----------
  const back = (hash = 'drugs') => `<button class="icon-btn back" data-action="nav" data-hash="${hash}" aria-label="Back">‹</button>`;

  function cfgSummary(c: Cfg, focus: string[] | null = null) {
    const n = pool(c, focus).length;
    return `${plural(n, 'drug')} · ${plural(c.types.length, 'question type')} · ${c.length ? `${c.length} questions` : 'endless'} · ${c.timer ? `${c.timer}s each` : 'untimed'} · ${c.exam ? 'exam mode' : 'tutor mode'}`;
  }

  function seg(name: string, action: string, cur: number | boolean, opts: { v: number | boolean; label: string }[]) {
    return `<div class="seg" role="group" aria-label="${esc(name)}">${opts.map((o) =>
      `<button class="${o.v === cur ? 'on' : ''}" data-action="${action}" data-v="${String(o.v)}" aria-pressed="${o.v === cur}">${esc(o.label)}</button>`).join('')}</div>`;
  }

  function viewSetup() {
    const c = cfg();
    const off = new Set(c.off);
    const saved = prog().presets ?? [];
    const classBlocks = CATS.map((cat) => {
      const classes = [...new Set(DRUGS.filter((d) => d.cats[0] === cat.id).map((d) => d.cls))];
      const onCount = classes.filter((cls) => !off.has(cls)).length;
      return `<div class="cfg-cat">
        <div class="row between tight"><b>${cat.icon} ${esc(cat.name)}</b>
          <span class="row tight"><button class="btn ghost small" data-action="t-cat" data-cat="${cat.id}" data-on="1">All</button><button class="btn ghost small" data-action="t-cat" data-cat="${cat.id}" data-on="0">None</button></span></div>
        <div class="tog-wrap">${classes.map((cls) => {
          const n = DRUGS.filter((d) => d.cls === cls).length;
          const on = !off.has(cls);
          return `<button class="tog ${on ? 'on' : ''}" data-action="t-cls" data-cls="${esc(cls)}" aria-pressed="${on}">${esc(cls)} <span class="muted">${n}</span></button>`;
        }).join('')}</div>
        <p class="muted small">${onCount} of ${classes.length} classes</p></div>`;
    }).join('');
    const possible = new Set(possibleTypes(c, null));
    const types = QTYPES.map((q) => {
      const on = c.types.includes(q.id);
      const dead = on && !possible.has(q.id);
      return `<button class="qtype ${on ? 'on' : ''} ${dead ? 'dead' : ''}" data-action="t-type" data-type="${q.id}" aria-pressed="${on}">
        <span class="q-ico" aria-hidden="true">${q.icon}</span><span><b>${esc(q.name)}</b><span class="block muted small">${esc(dead ? 'Nothing for the classes you picked' : q.desc)}</span></span></button>`;
    }).join('');
    return `<header class="top">${back()}<h1>Custom drill</h1></header>
      <p class="muted small intro">Set it up like a question bank block: which drugs, which kinds of questions, how long, and how strict. Your settings are remembered.</p>
      <section class="card stack">
        <h2>Presets</h2>
        <div class="tog-wrap">${BUILT_IN.map((p, i) => `<button class="tog preset" data-action="t-preset" data-i="${i}">${esc(p.name)}</button>`).join('')}
          ${saved.map((p, i) => `<span class="tog preset mine"><button class="link" data-action="t-mine" data-i="${i}">⭐ ${esc(p.name)}</button><button class="x" data-action="t-mine-del" data-i="${i}" aria-label="Delete preset ${esc(p.name)}">×</button></span>`).join('')}</div>
        <div class="row tight save-row"><input id="t-preset-name" class="text-in" maxlength="40" placeholder="Name these settings" aria-label="Preset name"><button class="btn ghost small" data-action="t-save">Save as preset</button></div>
      </section>
      <section class="card stack">
        <h2>Drugs</h2>
        ${classBlocks}
        <label class="switch"><input type="checkbox" data-input="t-weak" ${c.weak ? 'checked' : ''}> Only drugs I'm weak on (missed last time, or under ★★)</label>
      </section>
      <section class="card stack">
        <h2>Question types</h2>
        <div class="qtypes">${types}</div>
        <div class="row tight"><button class="btn ghost small" data-action="t-types" data-on="1">All types</button><button class="btn ghost small" data-action="t-types" data-on="0">None</button></div>
      </section>
      <section class="card stack">
        <h2>Format</h2>
        <div class="cfg-line"><span>Length</span>${seg('Length', 't-len', c.length, [{ v: 10, label: '10' }, { v: 20, label: '20' }, { v: 40, label: '40' }, { v: 0, label: '∞ Endless' }])}</div>
        <div class="cfg-line"><span>Timer</span>${seg('Timer per question', 't-timer', c.timer, [{ v: 0, label: 'Off' }, { v: 60, label: '60s' }, { v: 45, label: '45s' }, { v: 30, label: '30s' }, { v: 15, label: '15s' }])}</div>
        <div class="cfg-line"><span>Feedback</span>${seg('Feedback', 't-exam', c.exam, [{ v: false, label: 'Tutor: explain each' }, { v: true, label: 'Exam: review at end' }])}</div>
      </section>
      <div class="start-bar">
        <span class="muted small">${esc(cfgSummary(c))}</span>
        <button class="btn big-btn" data-action="t-start">Start drill ›</button>
      </div>`;
  }

  function cellMap(mapId: MapId, mode: 'quiz' | 'reveal' | 'explore', opts: { right?: string; picked?: string | null } = {}) {
    const m = MAPS[mapId];
    const height = Math.max(...m.zones.map((z) => z.y + z.h)) + 14;
    const zones = m.zones.map((z) => {
      const cls = [
        mode === 'reveal' && z.id === opts.right ? 'right' : '',
        mode === 'reveal' && z.id === opts.picked && z.id !== opts.right ? 'wrong' : '',
        mode === 'explore' && z.id === opts.picked ? 'sel' : '',
      ].join(' ');
      const style = `left:${(z.x / 360) * 100}%;top:${(z.y / height) * 100}%;width:${(z.w / 360) * 100}%;height:${(z.h / height) * 100}%`;
      return `<button class="zone z-${z.id} ${cls}" style="${style}" data-action="${mode === 'explore' ? 't-explore' : 't-zone'}" data-zone="${z.id}" ${mode === 'reveal' ? 'disabled' : ''}>
        <b>${esc(z.label)}</b><span>${esc(z.sub)}</span></button>`;
    }).join('');
    const inset = mapId === 'bact' ? `<div class="map-note" style="top:${(338 / height) * 100}%">Mycobacteria only</div>` : '';
    return `<div class="cellmap map-${mapId}" style="aspect-ratio:360/${height}">${inset}${zones}</div>`;
  }

  function viewRun(r: Run) {
    if (r.done) return viewReport(r);
    const it = r.queue[0];
    const reveal = r.phase === 'reveal';
    const answered = r.results.length;
    const total = r.cfg.length;
    const hud = `<header class="hud">
        <span class="hud-label">${esc(r.label)}</span>
        <span class="hud-chip" title="Answered">✔ ${answered}${total ? `/${total}` : ''}</span>
        ${r.cfg.exam ? '' : `<span class="hud-chip combo ${r.combo >= 3 ? 'hot' : ''}" title="Correct in a row">🔥 ${r.combo}${comboMult(r.combo) > 1 ? ` <small>×${comboMult(r.combo)}</small>` : ''}</span>`}
        ${r.cfg.timer && !reveal ? `<span class="hud-chip timer-chip" id="t-time">${Math.ceil(Math.max(0, r.endsAt - Date.now()) / 1000)}s</span>` : ''}
        <button class="btn ${endArmed ? 'danger' : 'ghost'} small" data-action="t-end">${!total ? 'Finish' : endArmed ? 'Tap again to end' : 'End'}</button>
      </header>
      ${total ? `<div class="shift-bar" aria-hidden="true"><span style="width:${Math.round((answered / total) * 100)}%"></span></div>` : ''}
      ${r.cfg.timer && !reveal ? `<div class="lt-bar"><span id="t-fill" style="width:100%"></span></div>` : ''}`;

    let body = '';
    let canSubmit = false;
    if (it.ui === 'mc') {
      body = `<ol class="choices">${it.options.map((text, i) => {
        const cls = [reveal && i === it.answer ? 'correct' : '', reveal && r.pick === String(i) && i !== it.answer ? 'incorrect' : '', r.pick === String(i) ? 'chosen' : ''].join(' ');
        return `<li class="choice ${cls}"><button class="choice-btn" data-action="t-pick" data-i="${i}" ${reveal ? 'disabled' : ''}>
          <span class="letter">${LETTERS[i]}</span><span class="choice-text">${esc(text)}</span></button></li>`;
      }).join('')}</ol>`;
    } else if (it.ui === 'map') {
      const d = drugById(it.drug)!;
      body = `<div class="map-q"><span class="pill-drug">💊 ${esc(d.name)}</span></div>${cellMap(it.map, reveal ? 'reveal' : 'quiz', { right: it.zone, picked: r.pick })}`;
    } else if (it.ui === 'multi') {
      body = `<div class="${it.type === 'build' ? 'build-grid' : 'multi-list'}">${it.options.map((o, i) => {
        const on = r.sel.has(String(i));
        const cls = [on ? 'on' : '', reveal && o.correct ? 'should' : '', reveal && on !== o.correct ? 'miss' : ''].join(' ');
        return `<button class="pickable ${cls}" data-action="t-toggle" data-k="${i}" aria-pressed="${on}" ${reveal ? 'disabled' : ''} title="${esc(o.note ?? '')}">
          <span class="box" aria-hidden="true">${reveal ? (o.correct ? '✓' : '✗') : on ? '✓' : ''}</span><span>${esc(o.text)}</span></button>`;
      }).join('')}</div>`;
      canSubmit = true;
    } else {
      const picked = it.palette.filter((p) => r.sel.has(p));
      const target = it.accept.find((a) => sameSet(picked, a)) ?? it.accept[0];
      body = `<div class="orders">
          <div class="order-sheet"><span class="muted small">Orders</span>${picked.length ? picked.map((p) => `<span class="order-line">${esc(p)}</span>`).join('') : '<span class="muted small">Tap drugs below to add them.</span>'}</div>
          <div class="palette">${it.palette.map((p) => {
            const on = r.sel.has(p);
            const cls = [on ? 'on' : '', reveal && target.includes(p) ? 'should' : '', reveal && on !== target.includes(p) ? 'miss' : ''].join(' ');
            return `<button class="pickable chip ${cls}" data-action="t-toggle" data-k="${esc(p)}" aria-pressed="${on}" ${reveal ? 'disabled' : ''}>${esc(p)}</button>`;
          }).join('')}</div></div>`;
      canSubmit = true;
    }

    let after = '';
    if (reveal && r.last) {
      const last = r.last;
      const again = !last.ok && it.bounces < 1;
      const title = last.ok ? (it.bounces ? '✅ Got it this time.' : '✅ Correct!') : last.timedOut ? '⏰ Time ran out.' : again ? '❌ Not quite. This one comes back.' : '❌ Missed again.';
      const meta = [last.gain ? `+${last.gain} XP` : '', last.ok && last.mult > 1 ? `🔥 combo ×${last.mult}` : ''].filter(Boolean).join(' · ');
      const res = grade(it, r);
      const d = drugById(it.drug);
      const isLast = r.cfg.length > 0 && r.queue.length === 1 && !again;
      after = `<section id="verdict" class="verdict ${last.ok ? 'ok' : 'bad'}">
          <div class="verdict-title">${title}</div>${meta ? `<div class="verdict-meta">${esc(meta)}</div>` : ''}
          ${last.ok ? '' : `<div class="verdict-warn"><b>Answer:</b> ${esc(res.answer)}</div>`}</section>
        <section class="explanation card"><p>${esc(it.why)}</p>
          ${it.ui === 'multi' && it.type === 'multi' ? `<ul class="small">${it.options.map((o) => `<li><b>${esc(o.text)}</b>: ${esc(o.note ?? '')}</li>`).join('')}</ul>` : ''}
          ${d ? `<p class="small"><button class="link" data-action="nav" data-hash="drugs/codex/${d.id}">Open the ${esc(d.name)} card ›</button></p>` : ''}</section>
        <div class="row end"><button class="btn big-btn" data-action="t-next">${isLast ? 'Finish 🏁' : 'Next ›'}</button></div>`;
    } else if (canSubmit) {
      after = `<div class="row end"><button class="btn big-btn" data-action="t-submit">${it.ui === 'reg' ? 'Sign the orders ✍️' : 'Check ›'}</button></div>`;
    }

    return `${hud}
      <article class="question">
        <p class="muted small q-tag">${esc(it.tag)}${it.bounces ? ' · <span class="badge warn">↩ Back again</span>' : ''}</p>
        <p class="stem">${esc(it.prompt)}</p>
        ${body}
      </article>
      ${after}
      <p class="muted small keys">${it.ui === 'mc' ? 'Keys: A–D or 1–4 to answer · ' : canSubmit ? 'Keys: Enter to check · ' : ''}Enter for next</p>`;
  }

  function viewReport(r: Run) {
    const n = r.results.length;
    const right = r.results.filter((x) => x.ok).length;
    const pct = n ? Math.round((right / n) * 100) : 0;
    const emoji = !n ? '🚪' : pct === 100 ? '🏆' : pct >= 70 ? '👏' : '💪';
    const byType = QTYPES.map((q) => {
      const rs = r.results.filter((x) => x.item.type === q.id);
      if (!rs.length) return '';
      const ok = rs.filter((x) => x.ok).length;
      const p = Math.round((ok / rs.length) * 100);
      return `<li class="item"><span class="name">${q.icon} ${esc(q.name)}<span class="xpbar" aria-hidden="true"><span style="width:${p}%"></span></span></span><b>${ok}/${rs.length}</b></li>`;
    }).join('');
    const missed = r.results.filter((x) => !x.ok);
    const missedDrugs = [...new Set(missed.flatMap((x) => x.item.drug ? [x.item.drug] : []))];
    return `<header class="top"><h1>Drill done</h1></header>
      <section class="card report-hero">
        <div class="report-emoji">${emoji}</div>
        <div class="big">${pct}%</div>
        <p class="muted">${right} of ${n} right on the first try · ${esc(r.label)}</p>
      </section>
      <div class="stats">
        <div class="stat card"><b>+${r.xp + r.bonus}</b><span class="muted small">XP${r.bonus ? ` (incl. +${r.bonus} bonus)` : ''}</span></div>
        <div class="stat card"><b>🔥 ${r.best}</b><span class="muted small">best combo</span></div>
        <div class="stat card"><b>${r.results.filter((x) => x.timedOut).length}</b><span class="muted small">ran out of time</span></div>
      </div>
      ${byType ? `<h2>By question type</h2><ul class="items">${byType}</ul>` : ''}
      ${missed.length ? `<h2>Review what you missed</h2>
        <ul class="items signout">${missed.map((m) => `<li class="item"><span class="name"><span class="muted small">${esc(m.item.tag)}</span>
          <b class="block">${esc(m.item.prompt)}</b>
          <span class="block">Answer: ${esc(m.answer)}${m.timedOut ? ' <span class="badge warn">⏰ time</span>' : ''}</span>
          <span class="block muted small">${esc(m.item.why)}</span></span></li>`).join('')}</ul>` : n ? '<p class="hint">No misses. 🎉</p>' : ''}
      <div class="row">
        <button class="btn" data-action="t-again">Same settings again</button>
        ${missedDrugs.length ? `<button class="btn ghost" data-action="t-missed" data-ids="${esc(missedDrugs.join(','))}">Drill the drugs I missed (${missedDrugs.length})</button>` : ''}
        <button class="btn ghost" data-action="nav" data-hash="drugs/custom">Change settings</button>
        <button class="btn ghost" data-action="t-home">Home</button>
      </div>`;
  }

  function viewMapExplorer(mapId: MapId) {
    const m = MAPS[mapId];
    const zone = m.zones.find((z) => z.id === mapPick);
    const here = zone ? DRUGS.filter((d) => SITES[d.id]?.map === mapId && SITES[d.id]?.zone === zone.id) : [];
    return `<header class="top">${back()}<h1>Mechanism Map</h1></header>
      <div class="tabs-inline wrap">${(Object.keys(MAPS) as MapId[]).map((id) => `<button class="${id === mapId ? 'on' : ''}" data-action="nav" data-hash="drugs/map/${id}">${MAPS[id].icon} ${esc(MAPS[id].name)}</button>`).join('')}</div>
      <p class="muted small">${esc(m.blurb)} Tap a target to see which drugs hit it.</p>
      ${cellMap(mapId, 'explore', { picked: mapPick })}
      <section class="card stack map-panel">${zone ? `<h3>${esc(zone.label)}</h3><p class="muted small">${esc(zone.sub)}</p>
        <ul class="small">${here.map((d) => `<li><button class="link" data-action="nav" data-hash="drugs/codex/${d.id}">${esc(d.name)}</button>: ${esc(d.mech)}</li>`).join('')}</ul>` : '<p class="muted">Pick a target above.</p>'}</section>
      <div class="row"><button class="btn" data-action="t-map-quiz" data-map="${mapId}">Quiz me on this map</button>
        <button class="btn ghost" data-action="t-map-quiz" data-map="all">Quiz me on all three</button></div>`;
  }

  function viewMatch() {
    const m = match;
    if (!m) {
      return `<header class="top">${back()}<h1>Tox Match</h1></header>
        <section class="card stack center lt-ready">
          <div class="mode-icon big-icon">☠️</div>
          <p>Match ${MATCH_PAIRS} drugs to their signature toxicities. Tap a drug, then its toxicity.<br>${MATCH_ROUNDS} boards, as fast as you can.</p>
          <p class="muted small">Best clean run: <b>${prog().matchBest ? `${prog().matchBest}s` : 'none yet'}</b></p>
          <button class="btn big-btn" data-action="t-match">Start ☠️</button>
        </section>`;
    }
    if (m.done) {
      return `<header class="top"><h1>Board cleared</h1></header>
        <section class="card report-hero"><div class="report-emoji">${m.newBest ? '🏆' : m.mistakes ? '💪' : '🎯'}</div>
          <div class="big">${m.secs}s</div>
          <p class="muted">${plural(m.mistakes, 'mistake')} · +${m.xp} XP${m.newBest ? ' · <b>new best!</b>' : ''}</p></section>
        <p class="muted small">Best time counts only runs with no mistakes.</p>
        <div class="row"><button class="btn" data-action="t-match">Again ☠️</button><button class="btn ghost" data-action="nav" data-hash="drugs">Back</button></div>`;
    }
    const b = m.board;
    const toxFor = (drug: string) => b.pairs.find((p) => p.drug === drug)!.tox;
    const matchedTox = new Set([...b.matched].map(toxFor));
    const tag = (id: string) => TOX.find((t) => t.id === id)!;
    const boardDone = b.matched.size === b.pairs.length;
    return `<header class="hud"><span class="hud-label">☠️ Tox Match</span>
        <span class="hud-chip">Board ${m.round}/${m.rounds}</span><span class="hud-chip">✗ ${m.mistakes}</span>
        <button class="btn ghost small" data-action="t-match-quit">End</button></header>
      <p class="muted small">Tap a drug, then the toxicity it's famous for.</p>
      <div class="match">
        <div class="match-col">${b.left.map((d) => `<button class="match-tile drug ${b.matched.has(d) ? 'done' : ''} ${b.pickDrug === d ? 'sel' : ''}" data-action="t-mdrug" data-id="${d}" ${b.matched.has(d) ? 'disabled' : ''}>${esc(drugById(d)!.name)}</button>`).join('')}</div>
        <div class="match-col">${b.right.map((t) => `<button class="match-tile tox ${matchedTox.has(t) ? 'done' : ''} ${b.flash === t ? 'flash-bad' : ''}" data-action="t-mtox" data-id="${t}" ${matchedTox.has(t) ? 'disabled' : ''}>${esc(tag(t).label)}</button>`).join('')}</div>
      </div>
      ${boardDone ? `<div class="row end"><button class="btn big-btn" data-action="t-board">Next board ›</button></div>` : ''}`;
  }

  function view(rest: string[]): string {
    switch (rest[0]) {
      case 'custom': return viewSetup();
      case 'train': return run ? viewRun(run) : viewSetup();
      case 'map': return viewMapExplorer((Object.keys(MAPS) as MapId[]).includes(rest[1] as MapId) ? (rest[1] as MapId) : 'bact');
      case 'match': return viewMatch();
      default: return viewSetup();
    }
  }

  const handles = (rest: string[]) => ['custom', 'train', 'map', 'match'].includes(rest[0] ?? '');

  function afterRender() {
    if (pendingScroll === 'verdict') document.getElementById('verdict')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    else if (pendingScroll === 'top') window.scrollTo(0, 0);
    pendingScroll = null;
  }

  // ---------- input ----------
  const edit = (fn: (c: Cfg) => void) => { const c = cfg(); fn(c); setCfg(c); host.render(); };

  type Action = (el: HTMLElement) => void;
  const actions: Record<string, Action> = {
    't-cls': (el) => edit((c) => { const cls = el.dataset.cls ?? ''; c.off = c.off.includes(cls) ? c.off.filter((x) => x !== cls) : [...c.off, cls]; }),
    't-cat': (el) => edit((c) => {
      const classes = [...new Set(DRUGS.filter((d) => d.cats[0] === el.dataset.cat).map((d) => d.cls))];
      c.off = el.dataset.on === '1' ? c.off.filter((x) => !classes.includes(x)) : [...new Set([...c.off, ...classes])];
    }),
    't-type': (el) => edit((c) => { const t = el.dataset.type as QType; c.types = c.types.includes(t) ? c.types.filter((x) => x !== t) : [...c.types, t]; }),
    't-types': (el) => edit((c) => { c.types = el.dataset.on === '1' ? QTYPES.map((q) => q.id) : []; }),
    't-len': (el) => edit((c) => { c.length = Number(el.dataset.v); }),
    't-timer': (el) => edit((c) => { c.timer = Number(el.dataset.v); }),
    't-exam': (el) => edit((c) => { c.exam = el.dataset.v === 'true'; }),
    't-preset': (el) => { const p = BUILT_IN[Number(el.dataset.i)]; if (p) { setCfg({ ...p.cfg }); host.toast(`Loaded "${p.name}".`); host.render(); } },
    't-mine': (el) => { const p = (prog().presets ?? [])[Number(el.dataset.i)]; if (p) { setCfg({ ...defaultCfg(), ...p.cfg }); host.toast(`Loaded "${p.name}".`); host.render(); } },
    't-mine-del': (el) => {
      const list = prog().presets ?? [];
      const p = list[Number(el.dataset.i)];
      if (!p) return;
      prog().presets = list.filter((x) => x !== p);
      api.persist();
      host.toast(`Deleted "${p.name}".`);
      host.render();
    },
    't-save': () => {
      const input = document.getElementById('t-preset-name') as HTMLInputElement | null;
      const name = input?.value.trim();
      if (!name) { input?.focus(); return host.toast('Type a name for the preset first.'); }
      prog().presets = [...(prog().presets ?? []).filter((p) => p.name !== name), { name: name.slice(0, 40), cfg: cfg() }];
      api.persist();
      host.toast(`Saved "${name}".`);
      host.render();
    },
    't-start': () => start(cfg(), 'Custom drill'),
    't-quick': (el) => { const p = BUILT_IN[Number(el.dataset.i)]; if (p) start({ ...p.cfg }, p.name); },
    't-pick': (el) => { if (run && run.phase === 'ask') { run.pick = el.dataset.i ?? null; submit(); } },
    't-zone': (el) => { if (run && run.phase === 'ask') { run.pick = el.dataset.zone ?? null; submit(); } },
    't-toggle': (el) => {
      const r = run;
      const k = el.dataset.k;
      if (!r || r.phase !== 'ask' || k === undefined) return;
      if (r.sel.has(k)) r.sel.delete(k); else r.sel.add(k);
      host.render();
    },
    't-submit': () => submit(),
    't-next': () => advance(),
    't-end': () => {
      const r = run;
      if (!r || r.done) return;
      // Ending a fixed-length drill early takes two taps, so a stray tap doesn't throw it away.
      if (r.cfg.length && r.results.length && !endArmed) { endArmed = true; host.render(); return; }
      endArmed = false;
      if (r.cfg.length) { r.done = true; r.endsAt = 0; api.persist(); pendingScroll = 'top'; host.render(); } else finish();
    },
    't-again': () => { if (run) start(run.cfg, run.label, run.focus); },
    't-missed': (el) => { if (run) start({ ...run.cfg, off: [], weak: false, length: 10 }, 'Missed drugs', (el.dataset.ids ?? '').split(',').filter(Boolean)); },
    't-home': () => { run = null; host.go('drugs'); },
    't-explore': (el) => { mapPick = mapPick === el.dataset.zone ? null : el.dataset.zone ?? null; host.render(); },
    't-map-quiz': (el) => {
      const which = el.dataset.map;
      const ids = Object.entries(SITES).filter(([, s]) => which === 'all' || s.map === which).map(([id]) => id);
      start({ ...defaultCfg(), types: ['map'], length: 10 }, which === 'all' ? 'Mechanism Map' : `Mechanism Map · ${MAPS[which as MapId].name}`, ids);
    },
    't-match': () => startMatch(),
    't-match-quit': () => { match = null; host.go('drugs'); },
    't-mdrug': (el) => matchTap('drug', el.dataset.id ?? ''),
    't-mtox': (el) => matchTap('tox', el.dataset.id ?? ''),
    't-board': () => nextBoard(),
  };

  function onChange(el: HTMLInputElement | HTMLSelectElement) {
    if (el.dataset.input === 't-weak') edit((c) => { c.weak = (el as HTMLInputElement).checked; });
  }

  function onKey(e: KeyboardEvent, rest: string[]): boolean {
    const r = run;
    if (rest[0] !== 'train' || !r || r.done) return false;
    const key = e.key.toLowerCase();
    const it = r.queue[0];
    if (r.phase === 'reveal') {
      if (key === 'enter' || key === 'arrowright' || key === 'n') { e.preventDefault(); advance(); return true; }
      return false;
    }
    if (it?.ui === 'mc') {
      const n = '1234'.indexOf(key) >= 0 ? '1234'.indexOf(key) : 'abcd'.indexOf(key);
      if (key.length === 1 && n >= 0 && n < it.options.length) { e.preventDefault(); r.pick = String(n); submit(); return true; }
    }
    if ((it?.ui === 'multi' || it?.ui === 'reg') && key === 'enter') { e.preventDefault(); submit(); return true; }
    return false;
  }

  /** Hub cards for the Bugs & Drugs home screen. */
  function hubCards() {
    const c = cfg();
    return `<section class="card mode mode-custom">
        <div class="row between tight"><div class="mode-icon">🧪</div><span class="badge">New</span></div>
        <h2>Custom drill</h2>
        <p class="muted small">Build your own block, like an EKG practice site: pick drug classes, 10 question types (cell diagrams, select-all, write the orders), length, a timer, and tutor or exam mode.</p>
        <p class="small"><b>Last setup:</b> <span class="muted">${esc(cfgSummary(c))}</span></p>
        <div class="row tight"><button class="btn" data-action="t-start">Start</button><button class="btn ghost" data-action="nav" data-hash="drugs/custom">Change settings</button></div>
        <div class="tog-wrap quick">${BUILT_IN.map((p, i) => `<button class="tog preset" data-action="t-quick" data-i="${i}">▶ ${esc(p.name)}</button>`).join('')}</div>
      </section>`;
  }

  function moreCards() {
    return `<section class="card mode">
          <div class="mode-icon">🗺️</div>
          <h2>Mechanism Map</h2>
          <p class="muted small">Bacterial, fungal, and viral targets on one screen. Tap a target to see every drug that hits it, then quiz yourself by tapping where each drug acts.</p>
          <button class="btn" data-action="nav" data-hash="drugs/map/bact">Open the map</button>
        </section>
        <section class="card mode">
          <div class="mode-icon">📝</div>
          <h2>Write the orders</h2>
          <p class="muted small">${REGIMENS.length} ward and clinic scenarios. Tap drugs onto the order sheet to build the whole regimen, like meningitis over 50 or VAP.</p>
          <button class="btn" data-action="t-quick" data-i="${BUILT_IN.findIndex((p) => p.name === 'Ward orders')}">Start orders</button>
        </section>
        <section class="card mode">
          <div class="mode-icon">☠️</div>
          <h2>Tox Match</h2>
          <p class="muted small">Pair drugs with their signature toxicities, ${MATCH_ROUNDS} boards against the clock.${prog().matchBest ? ` Best: <b>${prog().matchBest}s</b>` : ''}</p>
          <button class="btn" data-action="t-match">Play</button>
        </section>`;
  }

  /** Forget in-memory state (after erasing or importing progress). */
  function reset() { run = null; match = null; }

  return { view, handles, afterRender, actions, onChange, onKey, hubCards, moreCards, reset };
}
