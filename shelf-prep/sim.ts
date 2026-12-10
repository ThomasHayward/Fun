// Patient simulator (#drugs/sim): set up a patient with sliders and toggles, give drugs from the
// cabinet, and watch the next minutes to two weeks play out. A simplified teaching model:
//
//   burden B (0 = cleared, 1 = critical) changes each step by  B·(g·(1−E) − k·E²)
//   g  how fast the infection grows (severity, age; halved after source control)
//   E  how well the current drugs work (0–1): coverage grid × penetration × the bug's own rules
//
// A second track, drug harm H (0–1), rises with every drug past what the infection needs
// (more than 4 at once, or two of the same family) and with each reaction, and falls once
// the extra drugs stop. How sick the patient looks combines both: 1 − (1 − B)(1 − H).
//
// Everything is deterministic: the same patient and orders always give the same course, so
// changing one thing shows its effect. Adverse events come from risk factors, not dice.
import { CATS, COLUMNS, DRUGS, type Drug } from './abx.js';
import { coverage, drugById, type DrugHost } from './drugs.js';
import { TOX } from './trainer-data.js';
import {
  AVOID_PREGNANCY, AZOLES, BETA_LACTAMS, CDIFF_RISK, CEPHALOSPORINS, HEPATOTOXIC, HEPATOTOXIC_TB, MYASTHENIA, ORGS, PENETRATION, PENICILLINS, PRESETS, SITES, WARFARIN_UP,
  type Organ, type SimOrg, type SimPreset, type SimSite,
} from './sim-data.js';
import type { Api } from './trainer.js';
import { esc, shuffle } from './util.js';

type Allergy = 'none' | 'rash' | 'anaph';
export interface Cond {
  site: string; org: string; mystery: boolean; age: number; sev: number; crcl: number; liver: number; qtc: number;
  allergy: Allergy; pregnant: boolean; ssri: boolean; warfarin: boolean; g6pd: boolean; mg: boolean; abscess: boolean;
  story: string;
}
interface Seg { t: number; drugs: string[] }
export interface Plan { segs: Seg[]; sourceAt: number | null; dexAt: number | null }
interface Ev { id: string; t: number; icon: string; title: string; text: string; kind: 'bad' | 'info' | 'good'; pause: boolean; drug?: string; until?: number }
type EndKind = 'cured' | 'died' | 'better' | 'worse' | 'harmed';
interface Course { B: Float32Array; H: Float32Array; maxExtra: number; events: Ev[]; endT: number; end: EndKind; stopped: Record<string, number>; akiAt: number | null; firstEffective: number | null }
interface Sim {
  cond: Cond; org: string; plan: Plan; course: Course;
  now: number; view: number; started: boolean; playing: boolean; speed: number; done: boolean; scored: boolean; gain: number;
  orders: Set<string>; srcOrder: boolean; dexOrder: boolean; banner: Ev | null; seen: Set<string>;
}

const STEP = 0.25; // hours per integration step
const END = 14 * 24; // two weeks
const N = END / STEP;
const K_KILL = 0.025;
const G_SEV = [0, 0.004, 0.006, 0.01, 0.013];
const B0_SEV = [0, 0.35, 0.5, 0.65, 0.8];
const SEV_NAME = ['', 'Mild', 'Moderate', 'Sepsis', 'Septic shock'];
const LIVER_NAME = ['Normal', 'Mild liver disease', 'Cirrhosis'];
const QT_DRUGS = new Set((() => { const t = TOX.find((x) => x.id === 'qt'); return t ? [...t.drugs, ...(t.also ?? [])] : []; })());
// drug harm: how fast it builds per extra drug, how fast it fades, and the jump each reaction adds
const H_PER_EXTRA = 0.003;
const H_FADE = 0.02;
const H_BUMP: Record<string, number> = { anaph: 0.25, aki: 0.15, qt: 0.2, serotonin: 0.2, g6pd: 0.15, mg: 0.2, hep: 0.15, cdiff: 0.15, 'cefep-neuro': 0.1, 'drug-fever': 0.1, k: 0.05, plt: 0.05 };
const bumpOf = (id: string) => H_BUMP[id] ?? H_BUMP[id.split('-')[0]] ?? 0;
const ALL_KEYS = Object.values(COLUMNS).flat().map((c) => c.key);
/** Drugs in one family that cover nothing the others in that family don't (ampicillin with ceftriaxone adds Listeria, so it counts as useful). */
export function redundant(ids: string[], family: string[]) {
  const ds = ids.filter((d) => family.includes(d)).map((id) => drugById(id)).filter((d): d is Drug => !!d);
  const covers = (d: Drug) => ALL_KEYS.filter((k) => coverage(d, k) === 'yes');
  ds.sort((a, b) => covers(b).length - covers(a).length);
  const have = new Set<string>();
  const extra: string[] = [];
  for (const d of ds) {
    const add = covers(d).filter((k) => !have.has(k));
    if (have.size && !add.length) extra.push(d.id);
    for (const k of add) have.add(k);
  }
  return extra;
}
/** Drugs past what any infection needs: more than 4 at once (TB needs 4), plus each beta-lactam or azole that adds nothing to the others. */
export function extraDrugs(ids: string[], minActive = 0) {
  return Math.max(0, ids.length - Math.max(4, minActive)) + redundant(ids, BETA_LACTAMS).length + redundant(ids, AZOLES).length;
}
const G6PD = new Set((() => { const t = TOX.find((x) => x.id === 'g6pd'); return t ? [...t.drugs, ...(t.also ?? [])] : []; })());

const siteById = (id: string) => SITES.find((s) => s.id === id) ?? SITES[0];
const orgById = (id: string) => ORGS.find((o) => o.id === id) ?? ORGS[0];
const colLabel = (key: string) => Object.values(COLUMNS).flat().find((c) => c.key === key)?.label ?? key;
const nameOf = (id: string) => drugById(id)?.name ?? id;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function fmtT(t: number) {
  if (t < 1) return `${Math.round(t * 60)} min`;
  if (t < 24) return `Hour ${t < 10 ? (Math.round(t * 10) / 10).toString() : Math.floor(t)}`;
  const d = Math.floor(t / 24);
  const h = Math.floor(t % 24);
  return `Day ${d}${h ? `, hour ${h}` : ''}`;
}

// ---------- efficacy ----------
interface KeyEff { v: number; why: string[] }

/** How well one drug works on one part of the organism (key = coverage column, or '*' for list-based bugs). */
export function keyEff(d: Drug, org: SimOrg, key: string, site: SimSite, cond: Pick<Cond, 'sev' | 'crcl'>, crcl = cond.crcl): KeyEff {
  const target = key === '*' || (org.need?.length ?? 0) < 2 ? org.name : colLabel(key);
  let v: number;
  if (org.drugs) v = org.drugs.includes(d.id) ? 1 : org.partial?.includes(d.id) ? 0.5 : 0;
  else {
    const c = coverage(d, key);
    v = c === 'yes' ? 1 : c === 'some' ? 0.5 : 0;
    if (org.full?.includes(d.id)) v = 1;
    if (org.partial?.includes(d.id)) v = Math.max(v, 0.5);
  }
  if (v === 0) return { v, why: [`doesn't cover ${target}`] };
  const why = [v < 1 ? `only partly covers ${target}` : `covers ${target}`];
  for (const p of PENETRATION) {
    if (!p.drugs.includes(d.id)) continue;
    if (p.sites && !p.sites.includes(site.id)) continue;
    if (p.notSites?.includes(site.id)) continue;
    if (p.minSeverity && cond.sev < p.minSeverity) continue;
    v *= p.mult;
    why.push(`but it ${p.why}`);
  }
  const w = org.weaker?.[d.id];
  if (w !== undefined && v > 0) { v *= w; why.push(w < 0.8 ? 'but it is clearly worse than the first-line choice here' : 'but it does a bit worse than the first-line choice'); }
  if (d.id === 'nitro' && crcl < 30 && v > 0) { v = 0; why.push('but with CrCl under 30 it doesn\'t reach useful urine levels'); }
  return { v, why };
}

const keysOf = (org: SimOrg) => (org.drugs ? ['*'] : org.need ?? []);

/** Overall effect of one drug alone (for the debrief and the "would have worked" list). */
function soloEff(d: Drug, org: SimOrg, site: SimSite, cond: Cond) {
  const parts = keysOf(org).map((k) => keyEff(d, org, k, site, cond));
  let v = parts.reduce((p, x) => p * x.v, 1);
  if (org.minActive && org.minActive > 1) v = Math.min(v, 0.3);
  return { v, why: parts.flatMap((x) => x.why) };
}

// ---------- the model ----------
export function simulate(cond: Cond, orgId: string, plan: Plan): Course {
  const site = siteById(cond.site);
  const org = orgById(orgId);
  const events: Ev[] = [];
  const add = (e: Ev) => events.push(e);

  // drugs active at each step, before reactions stop any
  const base: string[][] = [];
  for (let i = 0; i <= N; i++) {
    const t = i * STEP;
    let cur: string[] = [];
    for (const s of plan.segs) if (s.t <= t + 1e-9) cur = s.drugs;
    base.push(cur);
  }
  const firstStart = (id: string) => { const i = base.findIndex((a) => a.includes(id)); return i < 0 ? null : i * STEP; };

  // anaphylaxis stops the drug for good
  const stopped: Record<string, number> = {};
  if (cond.allergy !== 'none') {
    for (const p of PENICILLINS) {
      const s = firstStart(p);
      if (s === null) continue;
      if (cond.allergy === 'anaph') {
        stopped[p] = s + 1 / 6;
        add({ id: `anaph-${p}`, t: s + 1 / 6, icon: '🚨', title: 'Anaphylaxis', kind: 'bad', pause: true, drug: p, until: s + 1.5,
          text: `Ten minutes into ${nameOf(p)}: hives, lip swelling, wheeze, blood pressure 70/40. The infusion is stopped and epinephrine given. A penicillin with a history of anaphylaxis is the one thing to avoid.` });
      } else {
        add({ id: `rash-${p}`, t: s + 24, icon: '🔴', title: 'Itchy rash', kind: 'info', pause: true, drug: p,
          text: `A mild, itchy rash appears on ${nameOf(p)}. No swelling or wheeze. This matches their history of a non-severe rash.` });
      }
    }
  }
  const act: string[][] = base.map((a, i) => a.filter((d) => !(stopped[d] !== undefined && i * STEP >= stopped[d])));
  const on = (i: number, ids: string[]) => ids.some((d) => act[i].includes(d));
  const all = (i: number, ids: string[]) => ids.every((d) => act[i].includes(d));
  /** time when exposure (hours where test(i) is true) first reaches `hours`, from `from` */
  const cross = (test: (i: number) => boolean, hours: number) => {
    let acc = 0;
    for (let i = 0; i <= N; i++) { if (test(i)) { acc += STEP; if (acc >= hours - 1e-9) return i * STEP; } }
    return null;
  };

  // kidney injury
  let akiAt: number | null = null;
  const lowK = cond.crcl < 60;
  const akiRules: { ids: string[]; both?: boolean; h: number; text: string }[] = [
    { ids: ['vanc', 'piptazo'], both: true, h: 72, text: 'Vancomycin plus piperacillin-tazobactam has a higher kidney injury rate than either alone.' },
    { ids: ['amino'], h: lowK ? 48 : 120, text: 'Aminoglycosides damage the proximal tubule, more with longer courses and weaker kidneys.' },
    { ids: ['ampho'], h: 72, text: 'Amphotericin constricts kidney arterioles and injures the tubules.' },
    { ids: ['polymyx'], h: 48, text: 'Polymyxins are among the most nephrotoxic antibiotics.' },
    { ids: ['cidof'], h: 48, text: 'Cidofovir causes proximal tubular injury (probenecid and fluids help).' },
    { ids: ['fosc'], h: 72, text: 'Foscarnet is nephrotoxic and also drops calcium and magnesium.' },
  ];
  for (const r of akiRules) {
    const t = cross((i) => (r.both ? all(i, r.ids) : on(i, r.ids)), r.h);
    if (t !== null && (akiAt === null || t < akiAt)) {
      akiAt = t;
      events.splice(0, events.length, ...events.filter((e) => e.id !== 'aki'));
      add({ id: 'aki', t, icon: '🫘', title: 'Acute kidney injury', kind: 'bad', pause: true, drug: r.ids[0], text: `Creatinine has doubled and urine output is down. ${r.text}` });
    }
  }
  const crclAt = (t: number) => (akiAt !== null && t >= akiAt ? Math.max(5, cond.crcl / 2) : cond.crcl);

  const rule = (id: string, t: number | null, icon: string, title: string, text: string, drug?: string, kind: Ev['kind'] = 'bad') => {
    if (t !== null) add({ id, t, icon, title, text, kind, pause: true, drug });
  };
  rule('cefep-neuro', cross((i) => on(i, ['cefep']) && crclAt(i * STEP) < 30, 36), '🌀', 'Confusion and twitching',
    'Myoclonus and confusion on cefepime. With CrCl under 30 it builds up and lowers the seizure threshold; it needs a lower dose.', 'cefep');
  const qtList = [...QT_DRUGS];
  if (cond.qtc >= 470) rule('qt', cross((i) => on(i, qtList), 24), '📈', 'QTc over 500',
    `The QTc is now over 500 with runs of torsades. ${act.flat().filter((d) => QT_DRUGS.has(d)).map(nameOf).filter((x, i, a) => a.indexOf(x) === i).join(', ')} prolong the QT, and they started at ${cond.qtc}.`);
  else if (cond.qtc >= 450) rule('qt', cross((i) => act[i].filter((d) => QT_DRUGS.has(d)).length >= 2, 24), '📈', 'QTc over 500',
    'Two QT-prolonging drugs together on a borderline QTc pushed it over 500.');
  else rule('qt', cross((i) => act[i].filter((d) => QT_DRUGS.has(d)).length >= 3, 24), '📈', 'QTc over 500',
    `Three or more QT-prolonging drugs at once pushed a normal QTc over 500. ${act.flat().filter((d) => QT_DRUGS.has(d)).map(nameOf).filter((x, i, a) => a.indexOf(x) === i).join(', ')} all lengthen it.`);
  if (cond.ssri) rule('serotonin', cross((i) => on(i, ['linez']), 8), '🥵', 'Serotonin syndrome',
    'Agitation, tremor, fever, and clonus. Linezolid is a weak MAO inhibitor and adds to the SSRI.', 'linez');
  if (cond.warfarin) {
    const up = cross((i) => on(i, WARFARIN_UP), 72);
    rule('inr-up', up, '🩸', 'INR 6.2 and bleeding gums',
      `${act.flat().filter((d) => WARFARIN_UP.includes(d)).map(nameOf).filter((x, i, a) => a.indexOf(x) === i).join(', ')} raises warfarin levels (CYP2C9 inhibition or gut flora).`);
    rule('inr-down', cross((i) => on(i, ['rif']), 120), '🧊', 'INR down to 1.3',
      'Rifampin induces liver enzymes and clears warfarin fast, so they are now unprotected from clots.', 'rif');
  }
  if (cond.g6pd) {
    const strong = ['prima', 'dapsone'];
    rule('g6pd', cross((i) => on(i, strong), 48) ?? cross((i) => act[i].some((d) => G6PD.has(d)), 96), '🩸', 'Hemolysis',
      'Dark urine, jaundice, and a falling hemoglobin. Oxidant drugs hemolyze red cells in G6PD deficiency.');
  }
  if (cond.mg) rule('mg', cross((i) => on(i, MYASTHENIA), 12), '😮‍💨', 'Myasthenia flare',
    'Ptosis, weak grip, and falling breathing capacity. Aminoglycosides, fluoroquinolones, macrolides, and polymyxins block the neuromuscular junction.');
  if (cond.pregnant) {
    for (const [id, why] of Object.entries(AVOID_PREGNANCY)) {
      const s = firstStart(id);
      if (s !== null) add({ id: `preg-${id}`, t: s + 1 / 60, icon: '🤰', title: 'Avoid in pregnancy', kind: 'bad', pause: true, drug: id, text: `${nameOf(id)} ${why}. A safer choice usually exists.` });
    }
  }
  if (cond.liver >= 1) {
    rule('hep-tb', cross((i) => on(i, HEPATOTOXIC_TB), cond.liver === 2 ? 96 : 168), '🟡', 'Drug-induced hepatitis',
      'Transaminases are 6 times normal. Isoniazid, rifampin, and pyrazinamide are all hepatotoxic, more so with existing liver disease.');
    rule('hep-vori', cross((i) => on(i, ['vori']), 72), '🟡', 'Liver tests rising', 'Voriconazole raises liver enzymes, especially with liver disease; levels should be checked.', 'vori');
  }
  rule('hep-many', cross((i) => act[i].filter((d) => AZOLES.includes(d)).length >= 2, 48) ?? cross((i) => act[i].filter((d) => HEPATOTOXIC.includes(d)).length >= 3, 72),
    '🟡', 'Liver tests rising', 'Transaminases are 5 times normal. Azoles and several other drugs here are each hard on the liver, and two azoles together add toxicity with no extra antifungal effect.');
  rule('drug-fever', cross((i) => act[i].length >= 6, 72), '🌡️', 'Drug fever and rash',
    'A new fever, a spreading rash, and eosinophils on the blood count while the infection is under control. Every added drug adds a chance of drug fever or DRESS.');
  rule('k', cross((i) => on(i, ['ampho']), 72), '⚡', 'Potassium 2.8', 'Amphotericin wastes potassium and magnesium through the kidney.', 'ampho');
  rule('oto', cross((i) => on(i, ['amino']), 168), '👂', 'Ringing ears and unsteadiness', 'Aminoglycoside ototoxicity can be permanent.', 'amino');
  rule('plt', cross((i) => on(i, ['linez']), 240), '🩸', 'Platelets 60,000', 'Linezolid suppresses the marrow after about two weeks.', 'linez');
  if (cond.age >= 60) rule('tendon', cross((i) => on(i, ['cipro', 'levo', 'moxi']), 120), '🦵', 'Achilles pain',
    'Fluoroquinolones cause tendinopathy and rupture, most often over 60 or with steroids.');
  if (org.id !== 'cdiff') {
    const old = cond.age >= 65;
    const t = cross((i) => on(i, ['clinda']), old ? 72 : 120) ?? (old ? cross((i) => on(i, CDIFF_RISK), 120) : null) ?? cross((i) => act[i].filter((d) => CDIFF_RISK.includes(d) || d === 'clinda').length >= 3, 72);
    rule('cdiff', t === null ? null : t + 24, '🚽', 'New C. difficile diarrhea',
      'Six watery stools and a positive toxin test. Broad antibiotics (clindamycin most of all) wipe out the gut flora that keeps C. difficile in check.');
  }

  // diagnostics
  add({ id: 'clue', t: 2, icon: '🔬', title: 'First results', kind: 'info', pause: cond.mystery, text: org.clue });
  add({ id: 'cx', t: 48, icon: '🧫', title: 'Cultures are back', kind: 'info', pause: true, text: `${org.result} Change the orders if you need to.` });

  // burden
  const B = new Float32Array(N + 1);
  const H = new Float32Array(N + 1);
  let h = 0;
  let maxExtra = 0;
  let cleared = false;
  const bumps = events.map((e) => ({ t: e.t, v: bumpOf(e.id) })).filter((x) => x.v > 0);
  const lethal = site.lethal || cond.sev >= 3;
  const needSource = !!site.sourceNeeded || (!!site.abscessOption && cond.abscess);
  let g = G_SEV[cond.sev] * (cond.age >= 75 ? 1.15 : 1);
  let k = K_KILL;
  if (org.slow) { g *= 0.2; k *= 0.2; }
  let b = B0_SEV[cond.sev];
  const since: Record<string, number> = {};
  let crit = 0;
  let endT = END;
  let end: EndKind | null = null;
  let firstEffective: number | null = null;
  const keys = keysOf(org);
  for (let i = 0; i <= N; i++) {
    const t = i * STEP;
    if (plan.sourceAt !== null && Math.abs(t - plan.sourceAt) < STEP / 2) { b *= 0.6; g *= 0.4; }
    const drugs = act[i].map((id) => drugById(id)).filter((d): d is Drug => !!d);
    for (const d of drugs) if (since[d.id] === undefined || !act[i - 1]?.includes(d.id)) since[d.id] = t;
    for (const id of Object.keys(since)) if (!act[i].includes(id)) delete since[id];
    const ramp = (d: Drug) => clamp((t - since[d.id]) / 4, 0, 1);
    const cr = crclAt(t);
    // each part of the bug (one key, or two for mixed flora) is covered by its best drug; a missed part drags the whole down
    const parts = keys.map((key) => Math.max(0, ...drugs.map((d) => keyEff(d, org, key, site, cond, cr).v * ramp(d))));
    let E = parts.length > 1 ? 0.75 * Math.min(...parts) + 0.25 * (parts.reduce((a, x) => a + x, 0) / parts.length) : parts[0] ?? 0;
    if (org.bestCombo && org.bestCombo.every((id) => act[i].includes(id))) E = Math.max(E, Math.min(...org.bestCombo.map((id) => ramp(drugById(id)!))));
    if (org.minActive) {
      const n = drugs.filter((d) => keys.every((key) => keyEff(d, org, key, site, cond, cr).v > 0)).length;
      if (n < org.minActive) E = Math.min(E, n === 2 ? 0.5 : n === 1 ? 0.3 : 0);
    }
    if (needSource && (plan.sourceAt === null || t < plan.sourceAt)) E = Math.min(E, 0.3);
    if (needSource && site.drainCures && plan.sourceAt !== null && t >= plan.sourceAt) E = Math.max(E, 0.6);
    if (org.immune) E = Math.max(E, org.immune);
    if (E >= 0.75 && firstEffective === null) firstEffective = t;
    if (end) { B[i] = b; H[i] = h; continue; }
    B[i] = b;
    H[i] = h;
    const extra = extraDrugs(act[i], org.minActive);
    maxExtra = Math.max(maxExtra, extra);
    h += (H_PER_EXTRA * extra * (1 - h) - H_FADE * h) * STEP;
    for (const x of bumps) if (x.t > t - 1e-9 && x.t < t + STEP - 1e-9) h += x.v;
    h = clamp(h, 0, 0.95);
    b = cleared ? b * Math.exp(-0.05 * STEP) : b * Math.exp((g * (1 - E) - k * E * E) * STEP);
    b = Math.min(b, lethal ? 1.05 : 0.9);
    const sick = 1 - (1 - b) * (1 - h);
    crit = b >= 1 || sick >= 0.98 ? crit + STEP : 0;
    if (lethal && crit >= (cond.sev >= 3 ? 12 : 24)) { end = 'died'; endT = t + STEP; }
    else if (!org.slow && b < 0.04 && !cleared) {
      if (h < 0.15) { end = 'cured'; endT = t + STEP; }
      else {
        cleared = true;
        add({ id: 'cleared', t: t + STEP, icon: '🦠', title: 'Infection gone, side effects remain', kind: 'info', pause: true,
          text: 'The infection has cleared, but they are still sick from the drugs. Stopping the ones that aren\'t needed lets them recover.' });
      }
    } else if (cleared && h < 0.15) { end = 'cured'; endT = t + STEP; }
  }
  if (!end) {
    end = org.slow ? (b < B0_SEV[cond.sev] * 0.6 ? 'better' : 'worse') : b < 0.15 ? 'better' : 'worse';
    if (end === 'better' && h >= 0.35) end = 'harmed';
  }
  const kept = events.filter((e) => e.t <= endT + 1e-9).sort((a, b2) => a.t - b2.t);
  return { B, H, maxExtra, events: kept, endT, end, stopped, akiAt, firstEffective };
}

// ---------- vitals ----------
interface Vitals { temp: number; hr: number; sbp: number; dbp: number; rr: number; spo2: number; mental: string; wbc: number; lactate: number; cr: number; extra: string; status: string; tone: 'ok' | 'mid' | 'bad' }

function vitals(s: Sim, t: number): Vitals {
  const c = s.course;
  const i = clamp(Math.round(t / STEP), 0, N);
  const inf = c.B[i];
  const harm = c.H[i];
  const b = 1 - (1 - inf) * (1 - harm); // how sick they look, from the infection and the drugs together
  const site = siteById(s.cond.site);
  const dead = s.done && c.end === 'died' && t >= c.endT - 1e-6;
  const anaph = c.events.find((e) => e.id.startsWith('anaph') && t >= e.t && t < (e.until ?? e.t));
  const active = (id: string) => c.events.some((e) => e.id === id && t >= e.t);
  const wob = Math.sin(t * 1.7) * 0.15;
  const crcl = c.akiAt !== null && t >= c.akiAt ? Math.max(5, s.cond.crcl / 2) : s.cond.crcl;
  const cr = clamp(((140 - s.cond.age) * 70) / (72 * crcl), 0.5, 12);
  const fever = c.events.find((e) => e.id === 'drug-fever' && t >= e.t && t < e.t + 72);
  let temp = 36.8 + 2.6 * b + wob + (active('serotonin') ? 0.8 : 0) + (fever ? 1 : 0);
  let hr = 72 + 65 * b + (anaph ? 40 : 0) + (active('serotonin') ? 15 : 0);
  let sbp = 124 - 60 * Math.max(0, b - 0.45) / 0.55;
  if (anaph) sbp = 72;
  const rr = 14 + 16 * b + (anaph ? 8 : 0);
  let spo2 = site.organ === 'lungs' ? 98 - 14 * inf - 3 * harm : 98 - 3 * b;
  if (anaph) spo2 -= 6;
  let mental = site.organ === 'brain' ? (inf > 0.75 ? 'Obtunded' : inf > 0.4 ? 'Confused' : 'Alert') : b > 0.85 ? 'Drowsy' : 'Alert';
  if (active('cefep-neuro') && t < (c.events.find((e) => e.id === 'cefep-neuro')!.t + 48)) mental = 'Myoclonus';
  if (active('serotonin')) mental = 'Agitated';
  let extra = '';
  if (site.id === 'malaria') extra = `Parasitemia ${(8 * inf).toFixed(1)}%`;
  else if (site.id === 'cdiff') extra = `${Math.round(12 * inf)} stools/day`;
  else if (site.organ === 'kidney' || site.organ === 'bladder') extra = inf > 0.2 ? 'Pyuria' : 'Clear urine';
  else if (site.organ === 'brain') extra = inf > 0.3 ? 'Stiff neck' : 'Neck supple';
  else if (site.organ === 'skin') extra = `Redness ${Math.round(4 + 22 * inf)} cm`;
  if (harm >= 0.25) extra = extra ? `${extra} · drug side effects` : 'Drug side effects';
  if (dead) { temp = 35; hr = 0; sbp = 0; spo2 = 0; mental = '—'; }
  const fromDrugs = harm > inf && b >= 0.35 ? ' from the drugs' : '';
  const status = dead ? 'Died' : anaph ? 'Anaphylaxis' : b >= 0.9 ? `Critical${fromDrugs}` : b >= 0.6 ? `Very sick${fromDrugs}` : b >= 0.35 ? `Unwell${fromDrugs}` : b >= 0.12 ? 'Improving' : 'Feeling well';
  const tone = dead || anaph || b >= 0.6 ? 'bad' : b >= 0.3 ? 'mid' : 'ok';
  return {
    temp, hr: Math.round(hr), sbp: Math.round(sbp), dbp: Math.round(sbp * 0.6), rr: Math.round(rr), spo2: Math.round(clamp(spo2, 0, 100)), mental,
    wbc: 6 + 16 * inf + 3 * harm, lactate: 1 + 6 * Math.max(0, b - 0.5), cr, extra, status, tone,
  };
}

// ---------- drawing ----------
const ORGAN_SHAPES: Record<Organ, string> = {
  brain: '<ellipse cx="100" cy="32" rx="19" ry="11"/>',
  lungs: '<ellipse cx="83" cy="122" rx="14" ry="23"/><ellipse cx="117" cy="122" rx="14" ry="23"/>',
  heart: '<path d="M104 126c-5-7-15-3-12 5 2 5 12 11 12 11s10-6 12-11c3-8-7-12-12-5z"/>',
  kidney: '<ellipse cx="80" cy="162" rx="6" ry="10"/><ellipse cx="120" cy="162" rx="6" ry="10"/>',
  bladder: '<ellipse cx="100" cy="199" rx="11" ry="7"/>',
  belly: '<ellipse cx="86" cy="184" rx="15" ry="12"/>',
  colon: '<path d="M76 192v-30h48v30" fill="none" stroke-width="9" stroke-linecap="round"/>',
  skin: '<ellipse cx="80" cy="268" rx="12" ry="24"/>',
  blood: '<path d="M46 110v90M154 110v90M80 215v100M120 215v100M100 100v100" fill="none" stroke-width="5" stroke-linecap="round"/>',
};

function patientSvg(s: Sim, t: number, v: Vitals) {
  const c = s.course;
  const site = siteById(s.cond.site);
  const j = clamp(Math.round(t / STEP), 0, N);
  const inf = c.B[j];
  const b = 1 - (1 - inf) * (1 - c.H[j]);
  const dead = v.status === 'Died';
  const hives = c.events.some((e) => (e.id.startsWith('anaph') && t >= e.t && t < (e.until ?? e.t)) || (e.id.startsWith('rash') && t >= e.t && t < e.t + 48));
  const jaundice = c.events.some((e) => (e.id === 'g6pd' || e.id.startsWith('hep')) && t >= e.t);
  const fever = clamp((v.temp - 37.5) / 2, 0, 1);
  const curve = dead ? 0 : 7 - 16 * b;
  const eyes = dead || b > 0.9 ? '<path d="M85 48h9M106 48h9" class="pt-line"/>' : '<circle cx="90" cy="47" r="2.6" class="pt-eye"/><circle cx="110" cy="47" r="2.6" class="pt-eye"/>';
  const organs = (Object.keys(ORGAN_SHAPES) as Organ[]).map((o) => {
    const hot = o === site.organ || (site.organ === 'heart' && o === 'blood');
    const a = hot && !dead ? 0.18 + 0.75 * inf : 0;
    return `<g class="organ ${hot ? 'hot' : ''} ${hot && inf > 0.55 && !dead ? 'glow' : ''}" style="--a:${a.toFixed(2)}">${ORGAN_SHAPES[o]}</g>`;
  }).join('');
  const giving = s.course.events && s.plan.segs.length ? currentDrugs(s, t) : [];
  const bags = giving.slice(0, 4).map((id, i) => `<g><rect x="${176 + (i % 2) * 22}" y="${34 + Math.floor(i / 2) * 40}" width="18" height="28" rx="4" class="iv-bag"/><text x="${185 + (i % 2) * 22}" y="${52 + Math.floor(i / 2) * 40}" class="iv-txt">${i + 1}</text></g>`).join('');
  const sweat = fever > 0.55 && !dead ? '<path d="M126 36c-3 5-3 8 0 9 3-1 3-4 0-9z" class="sweat"/><path d="M73 40c-2 4-2 6 0 7 2-1 2-3 0-7z" class="sweat"/>' : '';
  const spots = hives ? Array.from({ length: 16 }, (_, i) => `<circle cx="${68 + ((i * 37) % 64)}" cy="${98 + ((i * 53) % 100)}" r="${2 + (i % 3)}" class="hive"/>`).join('') : '';
  return `<svg viewBox="0 0 230 340" class="patient ${dead ? 'dead' : ''} ${jaundice ? 'jaundice' : ''}" role="img" aria-label="Patient: ${esc(v.status)}">
      <line x1="196" y1="18" x2="196" y2="330" class="iv-pole"/><line x1="174" y1="22" x2="218" y2="22" class="iv-pole"/>
      ${bags}${giving.length ? '<path d="M196 112 C 196 160, 170 150, 150 170" class="iv-line"/>' : ''}
      <g class="pt-body">
        <rect x="88" y="74" width="24" height="18" rx="6"/>
        <rect x="58" y="88" width="84" height="122" rx="26"/>
        <rect x="36" y="94" width="20" height="112" rx="10"/><rect x="144" y="94" width="20" height="112" rx="10"/>
        <rect x="66" y="204" width="28" height="122" rx="12"/><rect x="106" y="204" width="28" height="122" rx="12"/>
        <circle cx="100" cy="48" r="31" class="pt-head"/>
      </g>
      <circle cx="82" cy="58" r="7" class="flush" style="opacity:${(fever * 0.7).toFixed(2)}"/><circle cx="118" cy="58" r="7" class="flush" style="opacity:${(fever * 0.7).toFixed(2)}"/>
      ${organs}${spots}${eyes}
      <path d="M89 ${63 - curve / 2} Q100 ${63 + curve} 111 ${63 - curve / 2}" class="pt-line" fill="none"/>
      ${sweat}
    </svg>`;
}

function currentDrugs(s: Sim, t: number) {
  let cur: string[] = [];
  for (const seg of s.plan.segs) if (seg.t <= t + 1e-9) cur = seg.drugs;
  return cur.filter((d) => !(s.course.stopped[d] !== undefined && t >= s.course.stopped[d]));
}

function monitor(v: Vitals) {
  const cell = (label: string, val: string, bad: boolean, cls = '') => `<div class="mon-cell ${cls} ${bad ? 'alarm' : ''}"><span>${label}</span><b>${val}</b></div>`;
  return `<div class="monitor">
      ${cell('HR', String(v.hr), v.hr > 110 || v.hr === 0, 'm-hr')}
      ${cell('BP', v.sbp ? `${v.sbp}/${v.dbp}` : '—', v.sbp < 90, 'm-bp')}
      ${cell('SpO₂', v.spo2 ? `${v.spo2}%` : '—', v.spo2 < 92, 'm-sp')}
      ${cell('Temp', v.temp.toFixed(1), v.temp >= 38.3 || v.temp < 36, 'm-t')}
      ${cell('RR', String(v.rr), v.rr > 22, 'm-rr')}
      ${cell('Mental', v.mental, v.mental !== 'Alert', 'm-ms')}
    </div>
    <div class="labs-row"><span>WBC <b>${v.wbc.toFixed(1)}</b></span><span>Lactate <b>${v.lactate.toFixed(1)}</b></span><span>Creatinine <b>${v.cr.toFixed(1)}</b></span>${v.extra ? `<span><b>${esc(v.extra)}</b></span>` : ''}</div>`;
}

// ---------- module ----------
const RATE = (t: number) => (t < 1 ? 0.2 : t < 12 ? 2 : t < 48 ? 6 : 24); // simulated hours per real second

function defaultCond(): Cond {
  return { site: 'pneu', org: 'pneumo', mystery: true, age: 60, sev: 2, crcl: 90, liver: 0, qtc: 430, allergy: 'none', pregnant: false, ssri: false, warfarin: false, g6pd: false, mg: false, abscess: false, story: '' };
}

export function createSim(host: DrugHost, api: Api) {
  let sim: Sim | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let query = '';
  const open = new Set<string>(['procs', 'bact']);
  let pendingScroll = false;
  const prog = () => host.db().drugs;

  function fresh(cond: Cond): Sim {
    const site = siteById(cond.site);
    if (!site.orgs.includes(cond.org)) cond.org = site.orgs[0];
    cond.sev = Math.min(cond.sev, site.maxSeverity ?? 4);
    if (!site.abscessOption) cond.abscess = false;
    const org = cond.mystery ? shuffle(site.orgs)[0] : cond.org;
    const plan: Plan = { segs: [], sourceAt: null, dexAt: null };
    return { cond, org, plan, course: simulate(cond, org, plan), now: 0, view: 0, started: false, playing: false, speed: 1, done: false, scored: false, gain: 0, orders: new Set(), srcOrder: false, dexOrder: false, banner: null, seen: new Set() };
  }
  const S = () => (sim ??= fresh(defaultCond()));
  const recompute = (s: Sim) => { s.course = simulate(s.cond, s.org, s.plan); };

  // ----- clock -----
  function stop() { if (timer) { clearInterval(timer); timer = null; } if (sim) sim.playing = false; }

  function nextPause(s: Sim, from: number) {
    return s.course.events.find((e) => e.pause && e.t > from + 1e-9 && !s.seen.has(e.id));
  }

  /** Move the clock to t, stopping early at the first event that pauses. Returns true if it stopped. */
  function advance(s: Sim, to: number): boolean {
    const ev = nextPause(s, s.now);
    const endT = s.course.endT;
    if (ev && ev.t <= to && ev.t <= endT) {
      s.now = s.view = ev.t;
      s.seen.add(ev.id);
      s.banner = ev;
      if (ev.id.startsWith('anaph') && ev.drug) s.orders.delete(ev.drug);
      host.rewards.sfx(ev.kind === 'bad' ? 'bad' : 'ok');
      return true;
    }
    if (to >= endT) { s.now = s.view = endT; finish(s); return true; }
    s.now = s.view = to;
    return false;
  }

  function play() {
    const s = S();
    if (s.done) return;
    if (!s.started) give();
    s.banner = null;
    s.playing = true;
    if (timer) clearInterval(timer);
    timer = setInterval(tick, 100);
    host.render();
  }

  function tick() {
    const s = sim;
    if (!s || !location.hash.startsWith('#drugs/sim')) { stop(); return; }
    const stopped = advance(s, s.now + RATE(s.now) * s.speed * 0.1);
    if (stopped) { stop(); host.render(); return; }
    paintLive(s);
  }

  function skip() {
    const s = S();
    if (s.done) return;
    if (!s.started) give();
    stop();
    advance(s, END);
    host.render();
  }

  function finish(s: Sim) {
    s.done = true;
    s.banner = null;
    stop();
    if (s.scored) return;
    s.scored = true;
    const c = s.course;
    const harmful = c.events.filter((e) => e.kind === 'bad' && e.drug);
    const gain = c.end === 'cured' ? 25 : c.end === 'better' ? 20 : c.end === 'harmed' ? 10 : 5;
    const bonus = (c.end === 'cured' || c.end === 'better') && !harmful.length ? 10 : 0;
    s.gain = gain + bonus;
    host.rewards.addXp(s.gain);
    host.rewards.studied();
    host.rewards.sfx(c.end === 'died' || c.end === 'worse' || c.end === 'harmed' ? 'bad' : 'ok');
    if (c.end === 'cured' && !harmful.length) host.rewards.celebrate();
    const org = orgById(s.org);
    const site = siteById(s.cond.site);
    const given = [...new Set(s.plan.segs.flatMap((x) => x.drugs))];
    for (const id of given) {
      const d = drugById(id);
      if (!d) continue;
      api.record(id, soloEff(d, org, site, s.cond).v >= 0.75 && !harmful.some((e) => e.drug === id));
    }
    prog().sims = (prog().sims ?? 0) + 1;
    api.persist();
    pendingScroll = true;
  }

  // ----- orders -----
  function give() {
    const s = S();
    if (s.done) return;
    const drugs = [...s.orders];
    const cur = s.plan.segs.length ? currentDrugs(s, s.now) : null;
    const same = cur && cur.length === drugs.length && cur.every((d) => drugs.includes(d));
    if (!same || !s.started) {
      s.plan.segs = s.plan.segs.filter((x) => x.t < s.now - 1e-9);
      s.plan.segs.push({ t: s.now, drugs });
    }
    if (s.srcOrder && s.plan.sourceAt === null) s.plan.sourceAt = Math.max(s.now, 0.5);
    if (s.dexOrder && s.plan.dexAt === null) s.plan.dexAt = s.now;
    s.started = true;
    s.seen = new Set([...s.seen].filter((id) => (s.course.events.find((e) => e.id === id)?.t ?? 0) <= s.now + 1e-9));
    recompute(s);
    // events at or before now that are already behind us count as seen
    for (const e of s.course.events) if (e.t <= s.now + 1e-9) s.seen.add(e.id);
  }

  function changed(s: Sim) {
    if (!s.started) return s.orders.size > 0 || s.srcOrder || s.dexOrder;
    const cur = currentDrugs(s, s.now);
    return cur.length !== s.orders.size || cur.some((d) => !s.orders.has(d)) || (s.srcOrder && s.plan.sourceAt === null) || (s.dexOrder && s.plan.dexAt === null);
  }

  function setCond(patch: Partial<Cond>) {
    const s = S();
    if (s.started) return;
    sim = fresh({ ...s.cond, ...patch });
    host.render();
  }

  function loadPreset(p: SimPreset) {
    stop();
    const c = defaultCond();
    sim = fresh({ ...c, site: p.site, org: p.org, mystery: !!p.mystery, age: p.age ?? c.age, sev: p.sev ?? c.sev, crcl: p.crcl ?? c.crcl, liver: p.liver ?? 0, qtc: p.qtc ?? c.qtc,
      allergy: p.allergy ?? 'none', pregnant: !!p.pregnant, ssri: !!p.ssri, warfarin: !!p.warfarin, g6pd: !!p.g6pd, mg: !!p.mg, abscess: !!p.abscess, story: `${p.name}: ${p.story}` });
    host.render();
  }

  function randomPatient() {
    const site = shuffle(SITES)[0];
    const c = defaultCond();
    stop();
    sim = fresh({ ...c, site: site.id, org: site.orgs[0], mystery: true, age: 20 + Math.floor(Math.random() * 70), sev: 1 + Math.floor(Math.random() * Math.min(4, site.maxSeverity ?? 4)), abscess: !!site.abscessOption && Math.random() < 0.5, story: '' });
    host.render();
  }

  function resetSame() {
    stop();
    const s = S();
    sim = fresh({ ...s.cond });
    sim.org = s.org; // same bug, even in mystery mode
    recompute(sim);
    host.render();
  }

  // ----- views -----
  function story(s: Sim) {
    const site = siteById(s.cond.site);
    if (s.cond.story) return s.cond.story;
    return `A ${s.cond.age}-year-old with ${site.name.toLowerCase()}${s.cond.abscess ? ' and an abscess' : ''}, ${SEV_NAME[s.cond.sev].toLowerCase()}.`;
  }

  function orgLine(s: Sim, t: number) {
    const org = orgById(s.org);
    if (!s.cond.mystery || t >= 48 || s.done) return `<b>Organism:</b> ${esc(org.name)}`;
    if (t >= 2) return `<b>Organism:</b> unknown until cultures (Day 2). <span class="muted">${esc(org.clue)}</span>`;
    return '<b>Organism:</b> unknown. Cultures come back on Day 2.';
  }

  function liveHtml(s: Sim) {
    const t = s.view;
    const v = vitals(s, t);
    const on = s.plan.segs.length ? currentDrugs(s, t) : [];
    return `<div class="stage-top"><span class="pt-status tone-${v.tone}">${esc(v.status)}</span><span class="sim-clock">${esc(fmtT(t))}</span></div>
      <div class="stage">${patientSvg(s, t, v)}<div class="stage-side">${monitor(v)}
        <div class="iv-list"><span class="muted small">Running</span>${on.length ? on.map((id, i) => `<span class="iv-item"><b>${i + 1}</b> ${esc(nameOf(id))}</span>`).join('') : '<span class="muted small">Nothing yet</span>'}
        ${s.plan.sourceAt !== null && t >= s.plan.sourceAt ? `<span class="iv-item">🔪 ${esc(siteById(s.cond.site).source ?? 'Source control')} done</span>` : ''}</div></div></div>
      <p class="small org-line">${orgLine(s, t)}</p>
      ${s.started ? `<input type="range" class="scrub" min="0" max="${s.now.toFixed(2)}" step="0.25" value="${t.toFixed(2)}" data-input="s-sim-scrub" aria-label="Look back in time">` : ''}`;
  }

  function paintLive(s: Sim) {
    const el = document.getElementById('sim-live');
    if (el) el.innerHTML = liveHtml(s);
    const log = document.getElementById('sim-log');
    if (log) log.innerHTML = logHtml(s);
  }

  function logHtml(s: Sim) {
    const seen = s.course.events.filter((e) => e.t <= s.now + 1e-9);
    const segLines = s.plan.segs.map((x) => ({ t: x.t, html: `💉 <b>${esc(fmtT(x.t))}</b>: ${x.drugs.length ? esc(x.drugs.map(nameOf).join(' + ')) : 'all drugs stopped'}` }));
    const evLines = seen.map((e) => ({ t: e.t, html: `${e.icon} <b>${esc(fmtT(e.t))}</b>: ${esc(e.title)}` }));
    const lines = [...segLines, ...evLines].sort((a, b) => b.t - a.t);
    return lines.length ? `<ul class="sim-log">${lines.map((l) => `<li>${l.html}</li>`).join('')}</ul>` : '';
  }

  function setupPanel(s: Sim) {
    const c = s.cond;
    const site = siteById(c.site);
    const lock = s.started ? 'disabled' : '';
    const slider = (key: keyof Cond, label: string, min: number, max: number, step: number, show: string) =>
      `<label class="slider"><span>${label} <b>${esc(show)}</b></span><input type="range" min="${min}" max="${max}" step="${step}" value="${String(c[key])}" data-input="s-sim-${key}" ${lock}></label>`;
    const tog = (key: keyof Cond, label: string) => `<button class="sim-tog ${c[key] ? 'on' : ''}" data-action="s-sim-tog" data-k="${key}" aria-pressed="${!!c[key]}" ${lock}>${label}</button>`;
    return `<details class="card sim-setup" ${s.started ? '' : 'open'}><summary><b>🧑‍⚕️ The patient</b>${s.started ? ' <span class="muted small">(reset to change)</span>' : ''}</summary>
        <div class="sim-row"><select class="text-in" data-input="s-sim-preset" ${lock} aria-label="Load a ready-made patient"><option value="">Load a ready-made patient…</option>${PRESETS.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select>
          <button class="btn ghost small" data-action="s-sim-random" ${lock}>🎲 Random</button></div>
        <label class="field"><span>Infection</span><select class="text-in" data-input="s-sim-site" ${lock}>${SITES.map((x) => `<option value="${x.id}" ${x.id === c.site ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Organism</span><select class="text-in" data-input="s-sim-org" ${lock}><option value="?" ${c.mystery ? 'selected' : ''}>❓ Mystery (cultures on Day 2)</option>${site.orgs.map((o) => `<option value="${o}" ${!c.mystery && o === c.org ? 'selected' : ''}>${esc(orgById(o).name)}</option>`).join('')}</select></label>
        ${slider('sev', 'Severity', 1, site.maxSeverity ?? 4, 1, SEV_NAME[c.sev])}
        ${slider('age', 'Age', 18, 95, 1, String(c.age))}
        ${slider('crcl', 'Kidney function (CrCl)', 10, 120, 5, `${c.crcl} mL/min`)}
        ${slider('liver', 'Liver', 0, 2, 1, LIVER_NAME[c.liver])}
        ${slider('qtc', 'QTc', 400, 520, 10, `${c.qtc} ms`)}
        <div class="field"><span>Penicillin allergy</span><div class="seg" role="group" aria-label="Penicillin allergy">${(['none', 'rash', 'anaph'] as Allergy[]).map((a) =>
          `<button class="${c.allergy === a ? 'on' : ''}" data-action="s-sim-allergy" data-v="${a}" aria-pressed="${c.allergy === a}" ${lock}>${a === 'none' ? 'None' : a === 'rash' ? 'Mild rash' : 'Anaphylaxis'}</button>`).join('')}</div></div>
        <div class="tog-wrap">${site.abscessOption ? tog('abscess', '🔴 Abscess (pus)') : ''}${c.age < 55 ? tog('pregnant', '🤰 Pregnant') : ''}${tog('ssri', '💊 On an SSRI')}${tog('warfarin', '🩸 On warfarin')}${tog('g6pd', '🧬 G6PD deficiency')}${tog('mg', '😮‍💨 Myasthenia gravis')}</div>
      </details>`;
  }

  function cabinet(s: Sim) {
    const site = siteById(s.cond.site);
    const lock = s.done ? 'disabled' : '';
    const q = query.trim().toLowerCase();
    const match = (d: Drug) => !q || `${d.name} ${d.also ?? ''} ${d.cls}`.toLowerCase().includes(q);
    const drawers = CATS.map((cat) => {
      const ds = DRUGS.filter((d) => d.cats[0] === cat.id);
      const groups: string[] = [];
      let last = '';
      for (const d of ds) {
        if (d.cls !== last) { groups.push(`<div class="cab-cls">${esc(d.cls)}</div>`); last = d.cls; }
        const on = s.orders.has(d.id);
        groups.push(`<button class="cab-drug ${on ? 'on' : ''}" data-action="s-sim-drug" data-id="${d.id}" data-name="${esc(`${d.name} ${d.also ?? ''} ${d.cls}`.toLowerCase())}" aria-pressed="${on}" ${match(d) ? '' : 'hidden'} ${lock}>${on ? '✓ ' : ''}${esc(d.name)}</button>`);
      }
      const isOpen = open.has(cat.id) || !!q;
      return `<details class="drawer" data-drawer="${cat.id}" ${isOpen ? 'open' : ''}><summary data-action="s-sim-drawer" data-id="${cat.id}">${cat.icon} ${esc(cat.name)}</summary><div class="cab-list">${groups.join('')}</div></details>`;
    }).join('');
    const procs = `<details class="drawer" ${open.has('procs') ? 'open' : ''}><summary data-action="s-sim-drawer" data-id="procs">🩺 Procedures and extras</summary><div class="cab-list">
        ${site.source ? `<button class="cab-drug ${s.srcOrder || s.plan.sourceAt !== null ? 'on' : ''}" data-action="s-sim-src" ${s.plan.sourceAt !== null ? 'disabled' : lock}>🔪 ${esc(site.source)}</button>` : '<span class="muted small">No procedure for this infection.</span>'}
        <button class="cab-drug ${s.dexOrder || s.plan.dexAt !== null ? 'on' : ''}" data-action="s-sim-dex" ${s.plan.dexAt !== null ? 'disabled' : lock}>💧 Dexamethasone</button></div></details>`;
    const cur = s.plan.segs.length ? currentDrugs(s, s.now) : [];
    const pend = [...s.orders];
    const adds = pend.filter((d) => !cur.includes(d));
    const stops = cur.filter((d) => !s.orders.has(d));
    const diff = s.started ? [...adds.map((d) => `+ ${nameOf(d)}`), ...stops.map((d) => `− ${nameOf(d)}`)] : pend.map(nameOf);
    const canGive = changed(s) && !s.done;
    return `<section class="card cabinet"><h2>💊 Drug cabinet</h2>
        <input type="search" class="text-in" placeholder="Search drugs" value="${esc(query)}" data-input="s-sim-search" aria-label="Search the cabinet" ${lock}>
        <div class="cab-orders">${diff.length ? diff.map((x) => `<span class="order-line">${esc(x)}</span>`).join('') : `<span class="muted small">${s.started ? 'Tap drugs to add or stop them.' : 'Tap drugs to put them on the order.'}</span>`}</div>
        <div class="row tight"><button class="btn" data-action="s-sim-give" ${canGive ? '' : 'disabled'}>${s.started ? 'Update orders' : 'Give and start ▶'}</button>
          ${!s.started && !s.orders.size ? '<button class="btn ghost small" data-action="s-sim-play">Watch untreated</button>' : ''}</div>
        ${procs}${drawers}
      </section>`;
  }

  function debrief(s: Sim) {
    const c = s.course;
    const org = orgById(s.org);
    const site = siteById(s.cond.site);
    const given = [...new Set(s.plan.segs.flatMap((x) => x.drugs))];
    const title = c.end === 'cured' ? `✅ Infection cleared by ${fmtT(c.endT)}` : c.end === 'died' ? `💀 The patient died at ${fmtT(c.endT)}` : c.end === 'better' ? '📈 Getting better at Day 14' : c.end === 'harmed' ? '⚠️ Infection under control, but the drugs made them sick' : '📉 Not better at Day 14';
    const lines = given.map((id) => {
      const d = drugById(id);
      if (!d) return '';
      const e = soloEff(d, org, site, s.cond);
      const icon = e.v >= 0.75 ? '✅' : e.v > 0 ? '🟡' : '❌';
      const reactions = c.events.filter((x) => x.drug === id && x.kind === 'bad').map((x) => x.title.toLowerCase());
      return `<li>${icon} <b>${esc(d.name)}</b> ${esc(e.why.join(', '))}.${reactions.length ? ` <span class="warn-text">Caused: ${esc(reactions.join(', '))}.</span>` : ''}</li>`;
    }).join('');
    const would = DRUGS.filter((d) => soloEff(d, org, site, s.cond).v >= 0.9 && !(s.cond.allergy === 'anaph' && PENICILLINS.includes(d.id)) && !(s.cond.pregnant && AVOID_PREGNANCY[d.id]));
    const notes: string[] = [];
    const needSource = !!site.sourceNeeded || (!!site.abscessOption && s.cond.abscess);
    if (needSource && s.plan.sourceAt === null) notes.push(`This needed ${site.source?.toLowerCase() ?? 'source control'}. Antibiotics can't sterilize a collection of pus on their own.`);
    if (needSource && s.plan.sourceAt !== null) notes.push(`${site.source} at ${fmtT(s.plan.sourceAt)} did a lot of the work.`);
    if (org.minActive) notes.push(`TB needs at least ${org.minActive} active drugs at once at the start; fewer lets resistance emerge.`);
    if (org.bestCombo) notes.push(`${org.bestCombo.map(nameOf).join(' plus ')} together work better than either alone.`);
    if (s.cond.sev >= 3 && c.firstEffective !== null && c.firstEffective > 6) notes.push(`Effective treatment only started at ${fmtT(c.firstEffective)}. In sepsis and shock every hour of delay matters.`);
    if (s.cond.sev >= 3 && c.firstEffective === null && c.end !== 'cured') notes.push('Nothing given covered this organism well enough.');
    if (s.cond.allergy === 'anaph' && given.some((d) => CEPHALOSPORINS.includes(d))) notes.push('A cephalosporin was given despite penicillin anaphylaxis. Cross-reactivity is low (about 1–2%, mostly with similar side chains), so many are given with monitoring.');
    if (site.id === 'mening') {
      if (org.id === 'pneumo') notes.push(s.plan.dexAt !== null && (s.plan.segs[0]?.t ?? 0) + 4 >= s.plan.dexAt ? 'Dexamethasone with the first dose lowers death and hearing loss in pneumococcal meningitis. ✅' : 'Dexamethasone with or before the first dose lowers death and hearing loss in pneumococcal meningitis. It wasn\'t given in time.');
      else if (s.plan.dexAt !== null) notes.push(org.id === 'crypto' ? 'Dexamethasone does harm in cryptococcal meningitis.' : `Dexamethasone only helps pneumococcal meningitis; it can stop once ${org.name} is confirmed.`);
    }
    if (c.maxExtra > 0) {
      const most = s.plan.segs.reduce((a, x) => (extraDrugs(x.drugs, org.minActive) > extraDrugs(a, org.minActive) ? x.drugs : a), [] as string[]);
      const bl = redundant(most, BETA_LACTAMS);
      const az = redundant(most, AZOLES);
      const parts = [`Up to ${most.length} drugs at once.`];
      if (bl.length) parts.push(`${bl.map(nameOf).join(', ')} added nothing the other beta-lactams didn't already cover; they act on the same target, so they only add side effects.`);
      if (az.length) parts.push(`${az.map(nameOf).join(', ')} added nothing the other azole${most.filter((d) => AZOLES.includes(d)).length - az.length > 1 ? 's' : ''} didn't cover, and azoles stack liver and QT toxicity.`);
      parts.push('Past what the infection needs, each extra drug adds harm and resistance pressure. The dashed line on the chart shows the side effects building up.');
      notes.push(parts.join(' '));
    }
    if (s.cond.crcl < 50) notes.push(`With CrCl ${s.cond.crcl}, many drugs need lower doses (cefepime, piperacillin-tazobactam, carbapenems, fluoroquinolones, TMP-SMX, acyclovir, aminoglycosides, vancomycin by levels).`);
    const reactions = c.events.filter((e) => e.kind === 'bad');
    return `<section class="card debrief" id="sim-debrief">
        <h2>${esc(title)}</h2>
        <p class="muted small">${esc(org.name)} · ${esc(site.name)} · ${esc(SEV_NAME[s.cond.sev])}${s.gain ? ` · +${s.gain} XP` : ''}</p>
        ${burdenChart(s)}
        <h3>What you gave</h3>${lines ? `<ul class="dbf">${lines}</ul>` : '<p class="muted">No drugs.</p>'}
        ${reactions.length ? `<h3>What happened along the way</h3><ul class="dbf">${reactions.map((e) => `<li>${e.icon} <b>${esc(fmtT(e.t))}, ${esc(e.title)}:</b> ${esc(e.text)}</li>`).join('')}</ul>` : ''}
        ${notes.length ? `<h3>Notes</h3><ul class="dbf">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
        <h3>Usual first choice</h3><p>${esc(org.firstLine)}</p>
        ${org.need && org.need.length > 1 || org.minActive || org.bestCombo ? '' : `<p class="small"><b>Single drugs that would have covered it here:</b> ${would.length ? esc(would.map((d) => d.name).join(', ')) : 'none'}. <span class="muted">Not all are first-line.</span></p>`}
        <p class="small muted">Usual length: ${esc(site.duration)}</p>
        <div class="row"><button class="btn" data-action="s-sim-reset">↺ Same patient, try again</button><button class="btn ghost" data-action="s-sim-random">🎲 New mystery patient</button></div>
        <p class="muted small">A simplified teaching model: real patients vary, and doses, levels, and local resistance all matter.</p>
      </section>`;
  }

  function burdenChart(s: Sim) {
    const c = s.course;
    const w = 300;
    const h = 70;
    const endI = Math.round(c.endT / STEP);
    const x = (t: number) => (Math.sqrt(t / END) * w).toFixed(1); // square-root time so the first hours show
    const pts: string[] = [];
    const y = (v: number) => (h - clamp(v, 0, 1.05) / 1.05 * (h - 6) - 3).toFixed(1);
    const hpts: string[] = [];
    for (let i = 0; i <= endI; i += 2) { pts.push(`${x(i * STEP)},${y(c.B[i])}`); hpts.push(`${x(i * STEP)},${y(c.H[i])}`); }
    const harmLine = c.H.some((v, i) => i <= endI && v > 0.02) ? `<polyline points="${hpts.join(' ')}" class="ch-harm"/>` : '';
    const marks = s.plan.segs.map((seg) => `<line x1="${x(seg.t)}" x2="${x(seg.t)}" y1="0" y2="${h}" class="ch-seg"/>`).join('');
    const evs = c.events.filter((e) => e.kind === 'bad').map((e) => `<circle cx="${x(e.t)}" cy="6" r="3.5" class="ch-ev"/>`).join('');
    const ticks = [1, 24, 72, 168, 336].map((t) => `<text x="${x(t)}" y="${h + 12}" class="ch-tick">${t < 24 ? '1h' : `d${t / 24}`}</text>`).join('');
    return `<svg viewBox="-4 0 ${w + 8} ${h + 16}" class="burden-chart" role="img" aria-label="How sick the patient was over time">
        <line x1="0" x2="${w}" y1="${(h - (1 / 1.05) * (h - 6) - 3).toFixed(1)}" y2="${(h - (1 / 1.05) * (h - 6) - 3).toFixed(1)}" class="ch-crit"/>
        ${marks}<polyline points="${pts.join(' ')}" class="ch-line"/>${harmLine}${evs}${ticks}</svg>
      <p class="muted small">Solid line: the infection. ${harmLine ? 'Dashed line: side effects from the drugs. ' : ''}Top line: critical. Thin lines mark order changes; dots mark reactions.</p>`;
  }

  function view() {
    const s = S();
    const banner = s.banner ? `<div class="sim-banner ${s.banner.kind}" role="status"><b>${s.banner.icon} ${esc(s.banner.title)}</b> <span class="muted small">${esc(fmtT(s.banner.t))}</span><p>${esc(s.banner.text)}</p></div>` : '';
    const controls = s.done ? '' : `<div class="sim-controls">
        ${s.playing ? '<button class="btn" data-action="s-sim-pause">⏸ Pause</button>' : `<button class="btn" data-action="s-sim-play" ${!s.started && !s.orders.size ? 'disabled' : ''}>▶ ${s.started ? 'Play' : 'Give and play'}</button>`}
        <button class="btn ghost" data-action="s-sim-skip" ${!s.started && !s.orders.size ? 'disabled' : ''} title="Jump to the next result or reaction">⏭ Next event</button>
        <div class="seg" role="group" aria-label="Speed">${[1, 3].map((x) => `<button class="${s.speed === x ? 'on' : ''}" data-action="s-sim-speed" data-v="${x}" aria-pressed="${s.speed === x}">${x}×</button>`).join('')}</div>
        <button class="btn ghost small" data-action="s-sim-reset" ${s.started ? '' : 'disabled'}>↺ Reset</button></div>`;
    return `<header class="top"><h1>Patient simulator</h1><span class="badge">Teaching model</span></header>
      <p class="muted small">${esc(story(s))}</p>
      <div class="sim">
        ${setupPanel(s)}
        <section class="sim-center card">
          <div id="sim-live">${liveHtml(s)}</div>
          ${banner}${controls}
          <div id="sim-log">${logHtml(s)}</div>
        </section>
        ${cabinet(s)}
      </div>
      ${s.done ? debrief(s) : ''}`;
  }

  const handles = (rest: string[]) => rest[0] === 'sim';

  function afterRender() {
    if (pendingScroll) { document.getElementById('sim-debrief')?.scrollIntoView({ block: 'start' }); pendingScroll = false; }
    if (sim && !location.hash.startsWith('#drugs/sim')) stop();
  }

  type Action = (el: HTMLElement) => void;
  const actions: Record<string, Action> = {
    's-sim-tog': (el) => { const k = el.dataset.k as keyof Cond; const s = S(); setCond({ [k]: !s.cond[k] } as Partial<Cond>); },
    's-sim-allergy': (el) => setCond({ allergy: (el.dataset.v as Allergy) ?? 'none' }),
    's-sim-random': () => randomPatient(),
    's-sim-drug': (el) => {
      const s = S();
      const id = el.dataset.id;
      if (!id || s.done) return;
      const stoppedAt = s.course.stopped[id];
      if (!s.orders.has(id) && stoppedAt !== undefined && s.now >= stoppedAt) { host.toast(`${nameOf(id)} was stopped after anaphylaxis. Don't restart it.`); return; }
      if (s.orders.has(id)) s.orders.delete(id); else s.orders.add(id);
      host.render();
    },
    's-sim-src': () => { const s = S(); if (s.plan.sourceAt === null) { s.srcOrder = !s.srcOrder; host.render(); } },
    's-sim-dex': () => { const s = S(); if (s.plan.dexAt === null) { s.dexOrder = !s.dexOrder; host.render(); } },
    's-sim-drawer': (el) => { const id = el.dataset.id ?? ''; if (open.has(id)) open.delete(id); else open.add(id); host.render(); },
    's-sim-give': () => {
      const s = S();
      if (!changed(s) || s.done) return;
      const first = !s.started;
      stop();
      give();
      s.banner = null;
      if (first) play(); else host.render();
    },
    's-sim-play': () => play(),
    's-sim-pause': () => { stop(); host.render(); },
    's-sim-skip': () => skip(),
    's-sim-speed': (el) => { S().speed = Number(el.dataset.v) || 1; host.render(); },
    's-sim-reset': () => resetSame(),
  };

  function onChange(el: HTMLInputElement | HTMLSelectElement) {
    const k = el.dataset.input ?? '';
    const s = S();
    if (k === 's-sim-preset') { const p = PRESETS[Number(el.value)]; if (p && el.value !== '') loadPreset(p); return; }
    if (k === 's-sim-site') return setCond({ site: el.value, org: siteById(el.value).orgs[0], story: '' });
    if (k === 's-sim-org') return setCond(el.value === '?' ? { mystery: true } : { mystery: false, org: el.value });
    const num = Number(el.value);
    if (k === 's-sim-sev') return setCond({ sev: num });
    if (k === 's-sim-age') return setCond({ age: num, pregnant: num < 55 && s.cond.pregnant });
    if (k === 's-sim-crcl') return setCond({ crcl: num });
    if (k === 's-sim-liver') return setCond({ liver: num });
    if (k === 's-sim-qtc') return setCond({ qtc: num });
  }

  /** Live input: scrubbing the timeline and searching the cabinet, without a full re-render. */
  function onInput(el: HTMLInputElement) {
    const s = S();
    if (el.dataset.input === 's-sim-scrub') {
      stop();
      s.view = clamp(Number(el.value), 0, s.now);
      const live = document.getElementById('sim-live');
      if (live) {
        const v = vitals(s, s.view);
        const top = live.querySelector('.stage-top');
        const stage = live.querySelector('.stage');
        if (top) top.outerHTML = `<div class="stage-top"><span class="pt-status tone-${v.tone}">${esc(v.status)}</span><span class="sim-clock">${esc(fmtT(s.view))}${s.view < s.now ? ' <span class="muted small">(looking back)</span>' : ''}</span></div>`;
        const on = s.plan.segs.length ? currentDrugs(s, s.view) : [];
        if (stage) stage.outerHTML = `<div class="stage">${patientSvg(s, s.view, v)}<div class="stage-side">${monitor(v)}<div class="iv-list"><span class="muted small">Running</span>${on.length ? on.map((id, i) => `<span class="iv-item"><b>${i + 1}</b> ${esc(nameOf(id))}</span>`).join('') : '<span class="muted small">Nothing</span>'}</div></div></div>`;
      }
      return;
    }
    if (el.dataset.input === 's-sim-search') {
      query = el.value;
      const q = query.trim().toLowerCase();
      document.querySelectorAll<HTMLElement>('.cab-drug[data-name]').forEach((b) => { b.hidden = !!q && !(b.dataset.name ?? '').includes(q); });
      if (q) document.querySelectorAll<HTMLDetailsElement>('details.drawer[data-drawer]').forEach((d) => { d.open = true; });
    }
  }

  function onKey(e: KeyboardEvent, rest: string[]): boolean {
    if (rest[0] !== 'sim' || !sim) return false;
    if (e.key === 'p' || e.key === 'P') { e.preventDefault(); if (sim.playing) { stop(); host.render(); } else if (sim.started) play(); return true; }
    return false;
  }

  function cards() {
    const n = prog().sims ?? 0;
    return `<section class="card mode mode-sim">
        <div class="row between tight"><div class="mode-icon">🧑‍⚕️</div><span class="badge">New</span></div>
        <h2>Patient simulator</h2>
        <p class="muted small">Set up a patient with sliders (age, kidneys, liver, QTc, severity) and toggles (allergy, pregnancy, SSRI, warfarin…), pick drugs from the cabinet, and watch the next minutes to two weeks play out.${n ? ` <b>${n}</b> run${n === 1 ? '' : 's'} so far.` : ''}</p>
        <div class="row tight"><button class="btn" data-action="nav" data-hash="drugs/sim">Open the ward</button><button class="btn ghost" data-action="s-sim-random-go">🎲 Mystery patient</button></div>
      </section>`;
  }
  actions['s-sim-random-go'] = () => { randomPatient(); host.go('drugs/sim'); };

  function reset() { stop(); sim = null; query = ''; }

  return { view, handles, afterRender, actions, onChange, onInput, onKey, cards, reset };
}
