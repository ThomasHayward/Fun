// Rounds: a game layer over the question bank. Questions arrive as patients on a shift; a miss
// "bounces back" a few patients later (reshuffled) until you get it right. Confidence bets, combos,
// XP ranks, badges, a daily streak, and a 60-second lightning round built from the flashcards.
import { SYSTEMS, type Card, type Question, type SystemId } from './content.js';
import {
  allCards, allQuestions, latestAttempts, isSystemId, save, systemName,
  type Confidence, type Db, type Game, type Shift, type ShiftKind,
} from './store.js';
import { schedule } from './srs.js';
import { esc, LETTERS, plural, shuffle, uid } from './util.js';

export interface GameHost {
  db: () => Db;
  render: () => void;
  go: (hash: string) => void;
  toast: (msg: string) => void;
}

// ---------- tuning ----------
const BASE_XP: Record<Confidence, number> = { sure: 15, lean: 10, guess: 6 };
const SURE_MISS_XP = -5;
const BOUNCE_XP = 5;
const SPEED_SECONDS = 90; // shelf pace
const SPEED_XP = 3;
const READMIT_MULT = 1.5;
const MAX_BOUNCES = 2; // after this many misses a patient is "transferred" (stays in Readmissions)
const BOUNCE_GAP = 3; // patients seen before a bounce-back returns
const SHIFT_BONUS = 20;
const CLEAN_SWEEP_BONUS = 30;
const GOAL_BONUS = 25;
const LOG_MISS_XP = 5;
const LIGHTNING_SECONDS = 60;
const LIGHTNING_RIGHT = 2; // seconds gained
const LIGHTNING_WRONG = 3; // seconds lost
const LIGHTNING_XP = 2; // per correct answer

const comboMult = (combo: number) => (combo >= 10 ? 3 : combo >= 6 ? 2 : combo >= 3 ? 1.5 : 1);

const CONF: Record<Confidence, { icon: string; label: string; key: string }> = {
  sure: { icon: '🎯', label: 'Sure', key: 'S' },
  lean: { icon: '🤔', label: 'Leaning', key: 'L' },
  guess: { icon: '🎲', label: 'Guessing', key: 'G' },
};

// ---------- ranks & badges ----------
interface Rank { xp: number; name: string; icon: string; line: string }
const RANKS: Rank[] = [
  { xp: 0, name: 'MS3', icon: '🩺', line: 'Fresh white coat. Pockets full of index cards.' },
  { xp: 150, name: 'Sub-I', icon: '📋', line: 'You pre-round before the intern does.' },
  { xp: 400, name: 'Intern', icon: '☕', line: 'Coffee is a food group now.' },
  { xp: 800, name: 'PGY-2', icon: '📟', line: 'The pager fears you a little.' },
  { xp: 1400, name: 'Senior Resident', icon: '🧠', line: 'Running the list without looking at it.' },
  { xp: 2200, name: 'Chief Resident', icon: '👑', line: 'You make the schedule. Everyone is nice to you.' },
  { xp: 3200, name: 'Fellow', icon: '🔬', line: 'Consults bow before your recommendations.' },
  { xp: 4500, name: 'Attending', icon: '🥼', line: 'You ask the pimp questions now.' },
  { xp: 6000, name: 'Program Director', icon: '🏛️', line: 'Residents study your teaching points.' },
  { xp: 8000, name: 'Department Chair', icon: '🏆', line: 'Shelf exam? You wrote the textbook.' },
];
const rankOf = (xp: number) => { let i = 0; while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++; return i; };

interface Badge { id: string; icon: string; name: string; desc: string }
const BADGES: Badge[] = [
  { id: 'first-shift', icon: '🏥', name: 'First Shift', desc: 'Finish a shift.' },
  { id: 'clean-sweep', icon: '🧹', name: 'Clean Sweep', desc: 'Finish a 10+ patient shift with no bounce-backs.' },
  { id: 'combo-5', icon: '🔥', name: 'On Fire', desc: '5 right in a row.' },
  { id: 'combo-10', icon: '☄️', name: 'Unstoppable', desc: '10 right in a row.' },
  { id: 'calibrated', icon: '🎯', name: 'Calibrated', desc: '10 "Sure" answers in a row, all right.' },
  { id: 'blind-buster', icon: '🔦', name: 'Blind Spot Buster', desc: 'Get a former blind spot right.' },
  { id: 'discharge-10', icon: '📤', name: 'Discharge Planner', desc: 'Clear 10 readmissions.' },
  { id: 'lightning-10', icon: '⚡', name: 'Quick Draw', desc: 'Score 10+ in a lightning round.' },
  { id: 'lightning-20', icon: '🌩️', name: 'Pimp Master', desc: 'Score 20+ in a lightning round.' },
  { id: 'streak-3', icon: '📆', name: 'Three-peat', desc: 'Study 3 days in a row.' },
  { id: 'streak-7', icon: '🗓️', name: 'Week Warrior', desc: 'Study 7 days in a row.' },
  { id: 'goal', icon: '✅', name: 'Goal Getter', desc: 'Hit your daily question goal.' },
  { id: 'reflective', icon: '✍️', name: 'Reflective Learner', desc: 'Log 5 of your own misses.' },
  { id: 'grand-rounds', icon: '🫀', name: 'Grand Rounds', desc: 'Answer a question in every system.' },
  { id: 'century', icon: '💯', name: 'Century', desc: 'Answer 100 questions.' },
  { id: 'night-float', icon: '🦉', name: 'Night Float', desc: 'Finish a shift between 11 pm and 4 am.' },
  { id: 'abx-sprint-15', icon: '🦠', name: 'Spectrum Savant', desc: 'Score 15+ in a Spectrum Sprint.' },
  { id: 'abx-perfect', icon: '💊', name: 'Pharmacist on Rounds', desc: 'Finish a Pimp or Empiric Rx set with no misses.' },
  { id: 'abx-steward', icon: '🛡️', name: 'Antibiotic Steward', desc: 'Get 25 different Empiric Rx cases right.' },
  { id: 'abx-formulary', icon: '📖', name: 'Walking Formulary', desc: 'Master 25 drugs (3 stars each).' },
  { id: 'abx-broad', icon: '🧪', name: 'Broad Spectrum', desc: 'Master a drug from each of the four classes.' },
];
const badgeById = (id: string) => BADGES.find((b) => b.id === id);

// ---------- dates ----------
const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

// ---------- patients ----------
function patientMeta(stem: string) {
  const m = stem.match(/(\d+)-year-old (man|woman|boy|girl|male|female)/i);
  if (!m) return { emoji: '🧑', label: 'New patient' };
  const age = Number(m[1]);
  const female = /woman|girl|female/i.test(m[2]);
  const emoji = age >= 65 ? (female ? '👵' : '👴') : age < 18 ? (female ? '👧' : '👦') : (female ? '👩' : '👨');
  return { emoji, label: `${age}${female ? 'F' : 'M'}` };
}

// ---------- lightning (in memory only) ----------
interface Lightning {
  scope: SystemId | 'all';
  deck: string[];
  current: string;
  options: string[]; // card ids; the current card's id is the right answer
  score: number;
  answered: number;
  misses: string[];
  endsAt: number;
  locked: boolean;
  flash: { pick: string; ok: boolean } | null;
  done: boolean;
  newBest: boolean;
  xp: number;
}

export function createGame(host: GameHost) {
  let lightning: Lightning | null = null;
  let lightningScope: SystemId | 'all' = 'all';
  let pendingScroll: 'verdict' | 'top' | null = null;
  let pendingConfetti = false;
  let pendingPromo: number | null = null;
  let popXp = false;

  const db = () => host.db();
  const game = (): Game => db().game;
  const persist = () => save(db());
  const questionById = (id: string) => allQuestions(db()).find((q) => q.id === id);
  const cardById = (id: string) => allCards(db()).find((c) => c.id === id);
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- effects ----------
  let audio: AudioContext | null = null;
  function sfx(kind: 'ok' | 'bad' | 'level' | 'badge') {
    if (!game().sound) return;
    try {
      audio ??= new AudioContext();
      const notes = { ok: [660, 880], bad: [233, 175], level: [523, 659, 784, 1047], badge: [784, 1175] }[kind];
      notes.forEach((f, i) => {
        const o = audio!.createOscillator();
        const g = audio!.createGain();
        o.type = kind === 'bad' ? 'triangle' : 'sine';
        o.frequency.value = f;
        const t = audio!.currentTime + i * 0.09;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        o.connect(g).connect(audio!.destination);
        o.start(t);
        o.stop(t + 0.22);
      });
    } catch { /* audio is optional */ }
  }

  function confetti() {
    if (reducedMotion()) return;
    const box = document.createElement('div');
    box.className = 'confetti';
    box.setAttribute('aria-hidden', 'true');
    const colors = ['#e0644f', '#e6a23c', '#3f9b6e', '#2a5d84', '#8e5bd0', '#f2c94c'];
    for (let i = 0; i < 70; i++) {
      const p = document.createElement('i');
      p.style.left = `${Math.random() * 100}vw`;
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = `${Math.random() * 0.5}s`;
      p.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(() => box.remove(), 3600);
  }

  function showPromo(r: number) {
    document.querySelector('.promo')?.remove();
    const rank = RANKS[r];
    const el = document.createElement('div');
    el.className = 'promo';
    el.innerHTML = `<div class="promo-card card" role="dialog" aria-modal="true" aria-label="Promotion">
      <div class="promo-icon">${rank.icon}</div>
      <p class="muted small">Promoted!</p>
      <h2>${esc(rank.name)}</h2>
      <p>${esc(rank.line)}</p>
      <button class="btn" data-action="g-promo-close">Back to the wards</button></div>`;
    document.body.appendChild(el);
    el.querySelector<HTMLButtonElement>('button')?.focus();
  }

  // ---------- progress bookkeeping ----------
  function award(id: string) {
    const g = game();
    if (g.badges[id]) return;
    g.badges[id] = Date.now();
    if (g.shift && !g.shift.endedAt && location.hash.startsWith('#play/shift')) g.shift.newBadges.push(id);
    const b = badgeById(id);
    if (b) host.toast(`🏅 Badge earned: ${b.icon} ${b.name}`);
    sfx('badge');
    pendingConfetti = true;
  }

  function activeDays(): Set<string> {
    const set = new Set(game().activeDays);
    for (const a of db().attempts) set.add(dayKey(a.at));
    return set;
  }

  function streak(): number {
    const days = activeDays();
    const d = new Date();
    if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1); // today not started yet: streak still alive
    let n = 0;
    while (days.has(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  const answeredToday = () => { const t = startOfToday(); return db().attempts.filter((a) => a.at >= t).length; };

  function addXp(amount: number) {
    const g = game();
    const before = rankOf(g.xp);
    g.xp = Math.max(0, g.xp + amount);
    const after = rankOf(g.xp);
    if (after > before) { pendingPromo = after; pendingConfetti = true; sfx('level'); }
  }

  /** Called after any study action: day tracking, streaks, daily goal, milestone badges. */
  function afterStudy() {
    const g = game();
    const today = dayKey();
    if (!g.activeDays.includes(today)) g.activeDays.push(today);
    const s = streak();
    if (s >= 3) award('streak-3');
    if (s >= 7) award('streak-7');
    if (!g.goalDays.includes(today) && answeredToday() >= g.dailyGoal) {
      g.goalDays.push(today);
      addXp(GOAL_BONUS);
      award('goal');
      host.toast(`✅ Daily goal hit! +${GOAL_BONUS} XP`);
    }
    if (db().attempts.length >= 100) award('century');
    const seen = new Set(db().attempts.map((a) => questionById(a.qid)?.system).filter(Boolean));
    if (SYSTEMS.every((s) => seen.has(s.id))) award('grand-rounds');
  }

  const readmissionIds = () => [...latestAttempts(db()).values()].filter((a) => !a.correct && questionById(a.qid)).map((a) => a.qid);
  const blindSpotIds = () => game().blindSpots.filter((id) => questionById(id));

  // ---------- shifts ----------
  function startShift(kind: ShiftKind, system: SystemId | null, size: number) {
    const g = game();
    const latest = latestAttempts(db());
    let pool = shuffle(allQuestions(db()));
    if (kind === 'system' && system) pool = pool.filter((q) => q.system === system);
    if (kind === 'readmit') { const ids = new Set(readmissionIds()); pool = pool.filter((q) => ids.has(q.id)); }
    if (kind === 'blind') { const ids = new Set(blindSpotIds()); pool = pool.filter((q) => ids.has(q.id)); }
    if (kind === 'mixed' || kind === 'system') {
      // New patients first, then ones you've missed, then the rest (sort is stable, so order stays random within each group).
      const rank = (q: Question) => { const a = latest.get(q.id); return !a ? 0 : !a.correct ? 1 : 2; };
      pool.sort((a, b) => rank(a) - rank(b));
    }
    const chosen = pool.slice(0, size);
    if (!chosen.length) return host.toast('No patients match that. Try another service.');
    const beds = shuffle([...Array(40).keys()].map((i) => i + 1));
    const label = kind === 'mixed' ? 'Mixed wards' : kind === 'system' && system ? `${systemName(system)} service`
      : kind === 'readmit' ? 'Readmissions' : 'Blind-spot drill';
    const now = Date.now();
    g.shift = {
      kind, system, size, label,
      queue: chosen.map((q, i) => ({ qid: q.id, order: shuffle(q.choices.map((_, j) => j)), bounces: 0, bed: beds[i % beds.length] })),
      total: chosen.length,
      phase: 'ask', pick: null, struck: [], last: null,
      combo: 0, bestCombo: 0, xp: 0, bonus: 0, log: [],
      discharged: 0, transferred: 0,
      startedAt: now, qStartedAt: now, endedAt: null, newBadges: [],
    };
    persist();
    pendingScroll = 'top';
    if (location.hash === '#play/shift') host.render(); else host.go('play/shift');
  }

  function activeShift(): Shift | null {
    const s = game().shift;
    return s && !s.endedAt ? s : null;
  }

  function answer(conf: Confidence) {
    const s = activeShift();
    if (!s || s.phase !== 'ask' || s.pick === null) return;
    const g = game();
    const p = s.queue[0];
    const q = questionById(p.qid);
    if (!q) return;
    const orig = p.order[s.pick];
    const correct = orig === q.answer;
    const first = p.bounces === 0;
    const now = Date.now();
    if (first) db().attempts.push({ qid: q.id, choice: orig, correct, at: now }); // stats count first tries only

    let gain = 0;
    let mult = 1;
    let speed = false;
    let blind = false;
    if (correct) {
      s.combo++;
      s.bestCombo = Math.max(s.bestCombo, s.combo);
      if (first) {
        mult = comboMult(s.combo);
        speed = now - s.qStartedAt < SPEED_SECONDS * 1000;
        gain = Math.round(BASE_XP[conf] * mult) + (speed ? SPEED_XP : 0);
        if (s.kind === 'readmit') { gain = Math.round(gain * READMIT_MULT); g.readmitsCleared++; }
        if (g.blindSpots.includes(q.id)) { g.blindSpots = g.blindSpots.filter((id) => id !== q.id); award('blind-buster'); }
      } else gain = BOUNCE_XP;
      if (conf === 'sure') g.sureStreak++;
    } else {
      s.combo = 0;
      if (conf === 'sure') {
        gain = SURE_MISS_XP;
        blind = true;
        g.sureStreak = 0;
        if (!g.blindSpots.includes(q.id)) g.blindSpots.push(q.id);
      }
    }
    s.xp += gain;
    addXp(gain);
    s.log.push({ qid: q.id, correct, conf, bounce: !first, xp: gain });
    s.last = { correct, gain, conf, blind, mult, speed };
    s.phase = 'reveal';

    if (s.combo >= 5) award('combo-5');
    if (s.combo >= 10) award('combo-10');
    if (g.sureStreak >= 10) award('calibrated');
    if (g.readmitsCleared >= 10) award('discharge-10');
    afterStudy();
    sfx(correct ? 'ok' : 'bad');
    popXp = true;
    pendingScroll = 'verdict';
    persist();
    host.render();
  }

  function nextPatient() {
    const s = activeShift();
    if (!s || s.phase !== 'reveal') return;
    const p = s.queue.shift();
    if (p) {
      if (s.last && !s.last.correct) {
        if (p.bounces < MAX_BOUNCES) {
          p.bounces++;
          p.order = shuffle(p.order);
          s.queue.splice(Math.min(BOUNCE_GAP, s.queue.length), 0, p);
        } else s.transferred++;
      } else s.discharged++;
    }
    s.phase = 'ask';
    s.pick = null;
    s.struck = [];
    s.last = null;
    s.qStartedAt = Date.now();
    pendingScroll = 'top';
    if (!s.queue.length) return finishShift(false);
    persist();
    host.render();
  }

  function finishShift(early: boolean) {
    const s = activeShift();
    if (!s) return;
    const g = game();
    s.endedAt = Date.now();
    if (!early) {
      let bonus = SHIFT_BONUS;
      if (s.total >= 10 && s.log.every((e) => e.correct)) { bonus += CLEAN_SWEEP_BONUS; award('clean-sweep'); }
      s.bonus = bonus;
      addXp(bonus);
      award('first-shift');
      const h = new Date().getHours();
      if (h >= 23 || h < 4) award('night-float');
      pendingConfetti = true;
    }
    if (s.log.length) g.shiftsDone++;
    pendingScroll = 'top';
    persist();
    if (location.hash === '#play/shift') host.render(); else host.go('play/shift');
  }

  // ---------- lightning ----------
  function drawOptions(cardId: string): string[] {
    const cards = allCards(db());
    const c = cards.find((x) => x.id === cardId)!;
    const different = (x: Card) => x.id !== c.id && x.back.trim() !== c.back.trim();
    const same = shuffle(cards.filter((x) => x.system === c.system && different(x)));
    const other = shuffle(cards.filter((x) => x.system !== c.system && different(x)));
    return shuffle([c.id, ...[...same, ...other].slice(0, 3).map((x) => x.id)]);
  }

  function nextLightningCard(lt: Lightning) {
    if (!lt.deck.length) lt.deck = shuffle(allCards(db()).filter((c) => lt.scope === 'all' || c.system === lt.scope).map((c) => c.id));
    lt.current = lt.deck.shift()!;
    lt.options = drawOptions(lt.current);
    lt.flash = null;
    lt.locked = false;
  }

  function startLightning(scope: SystemId | 'all') {
    const cards = allCards(db()).filter((c) => scope === 'all' || c.system === scope);
    if (cards.length < 1 || allCards(db()).length < 4) return host.toast('Not enough flashcards for a lightning round.');
    lightningScope = scope;
    lightning = {
      scope, deck: shuffle(cards.map((c) => c.id)), current: '', options: [], score: 0, answered: 0, misses: [],
      endsAt: Date.now() + LIGHTNING_SECONDS * 1000, locked: false, flash: null, done: false, newBest: false, xp: 0,
    };
    nextLightningCard(lightning);
    pendingScroll = 'top';
    host.render();
  }

  function pickLightning(id: string) {
    const lt = lightning;
    if (!lt || lt.done || lt.locked) return;
    const ok = id === lt.current;
    lt.answered++;
    lt.locked = true;
    lt.flash = { pick: id, ok };
    if (ok) {
      lt.score++;
      lt.endsAt = Math.min(lt.endsAt + LIGHTNING_RIGHT * 1000, Date.now() + LIGHTNING_SECONDS * 1000);
    } else {
      lt.endsAt -= LIGHTNING_WRONG * 1000;
      if (!lt.misses.includes(lt.current)) lt.misses.push(lt.current);
    }
    sfx(ok ? 'ok' : 'bad');
    host.render();
    setTimeout(() => {
      if (lightning !== lt || lt.done) return;
      nextLightningCard(lt);
      host.render();
    }, ok ? 350 : 1200);
  }

  function endLightning() {
    const lt = lightning;
    if (!lt || lt.done) return;
    lt.done = true;
    const g = game();
    // Missed cards come due again in the flashcard deck.
    for (const id of lt.misses) db().cardStates[id] = schedule(db().cardStates[id], 'again');
    lt.newBest = lt.score > g.lightningBest;
    if (lt.newBest) g.lightningBest = lt.score;
    lt.xp = lt.score * LIGHTNING_XP;
    addXp(lt.xp);
    if (lt.score >= 10) award('lightning-10');
    if (lt.score >= 20) award('lightning-20');
    if (lt.score) {
      const today = dayKey();
      if (!g.activeDays.includes(today)) g.activeDays.push(today);
      afterStudy();
    }
    if (lt.newBest && lt.score) pendingConfetti = true;
    persist();
    host.render();
  }

  setInterval(() => {
    const lt = lightning;
    if (!lt || lt.done) return;
    const left = lt.endsAt - Date.now();
    if (left <= 0) { if (!lt.locked || left < -1500) endLightning(); return; }
    const fill = document.getElementById('lt-fill');
    const time = document.getElementById('lt-time');
    if (fill) fill.style.width = `${Math.min(100, (left / (LIGHTNING_SECONDS * 1000)) * 100)}%`;
    if (fill) fill.classList.toggle('low', left < 10_000);
    if (time) time.textContent = `${Math.ceil(left / 1000)}s`;
  }, 100);

  // ---------- views ----------
  function ring(done: number, goal: number) {
    const r = 26;
    const c = 2 * Math.PI * r;
    const frac = Math.min(1, goal ? done / goal : 0);
    return `<svg class="ring" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="${r}" class="ring-bg"/>
      <circle cx="32" cy="32" r="${r}" class="ring-fill ${frac >= 1 ? 'full' : ''}" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - frac)}"/>
    </svg>`;
  }

  function systemOptions(selected: string, withAll: string) {
    const counts = new Map<string, number>();
    for (const q of allQuestions(db())) counts.set(q.system, (counts.get(q.system) ?? 0) + 1);
    return `<option value="all" ${selected === 'all' ? 'selected' : ''}>${esc(withAll)}</option>` +
      SYSTEMS.map((s) => `<option value="${s.id}" ${selected === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  }

  function viewHub() {
    const g = game();
    const r = rankOf(g.xp);
    const rank = RANKS[r];
    const next = RANKS[r + 1];
    const frac = next ? (g.xp - rank.xp) / (next.xp - rank.xp) : 1;
    const today = answeredToday();
    const st = streak();
    const readmits = readmissionIds().length;
    const blind = blindSpotIds().length;
    const s = activeShift();
    const earned = BADGES.filter((b) => g.badges[b.id]).length;
    const lastSize = g.shift?.size ?? 10;
    const lastService = g.shift?.kind === 'system' && g.shift.system ? g.shift.system : 'all';

    return `<header class="top"><h1>Rounds</h1>
        <button class="btn ghost small" data-action="g-sound" aria-pressed="${g.sound}" title="Sound effects">${g.sound ? '🔊 Sound on' : '🔇 Sound off'}</button>
      </header>
      <section class="card hero">
        <div class="rank-badge" aria-hidden="true">${rank.icon}</div>
        <div class="grow">
          <div class="muted small">Rank</div>
          <div class="rank-name">${esc(rank.name)}</div>
          <div class="xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(frac * 100)}" aria-label="Progress to next rank"><span style="width:${Math.round(frac * 100)}%"></span></div>
          <div class="muted small">${g.xp.toLocaleString()} XP${next ? ` · ${(next.xp - g.xp).toLocaleString()} to ${esc(next.name)}` : ' · top rank!'}</div>
        </div>
        <div class="hero-stats">
          <div class="streak ${st ? 'on' : ''}" title="Days in a row with at least one question"><span class="flame">🔥</span><b>${st}</b><span class="muted small">day streak</span></div>
          <div class="goal">${ring(today, g.dailyGoal)}<div class="goal-num"><b>${today}</b><span class="muted small">/${g.dailyGoal}</span></div>
            <label class="goal-label small muted">Daily goal <select data-input="g-goal" aria-label="Daily question goal">${[10, 20, 40, 60, 80].map((n) => `<option ${n === g.dailyGoal ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
        </div>
      </section>

      <div class="play-grid">
        <section class="card mode mode-shift">
          <div class="mode-icon">🏥</div>
          <h2>Take a shift</h2>
          <p class="muted small">Each question is a patient. Miss one and they bounce back a few beds later, reshuffled, until you get it.</p>
          ${s ? `<button class="btn" data-action="nav" data-hash="play/shift">Resume ${esc(s.label)} (${s.discharged}/${s.total})</button>` : ''}
          <form data-form="g-start" class="stack">
            <div class="row tight">
              <label class="grow">Service <select name="service">${systemOptions(lastService, 'Mixed wards (all systems)')}</select></label>
              <label>Patients <select name="size">${[5, 10, 20, 40].map((n) => `<option ${n === lastSize ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
            </div>
            <button class="btn ${s ? 'ghost' : ''}">${s ? 'Start a new shift' : 'Clock in'}</button>
          </form>
        </section>

        <section class="card mode">
          <div class="mode-icon">↩️</div>
          <h2>Readmissions</h2>
          <p class="muted small">${readmits ? `${plural(readmits, 'patient')} you missed ${readmits === 1 ? 'is' : 'are'} back. Clearing one is worth ${READMIT_MULT}× XP.` : 'Nobody is readmitted. Questions you miss land here.'}</p>
          <button class="btn ${readmits ? '' : 'ghost'}" data-action="g-readmit" ${readmits ? '' : 'disabled'}>Round on readmissions</button>
        </section>

        <section class="card mode">
          <div class="mode-icon">⚡</div>
          <h2>Lightning pimp round</h2>
          <p class="muted small">${LIGHTNING_SECONDS} seconds of rapid-fire flashcard questions. +${LIGHTNING_RIGHT}s per right answer, −${LIGHTNING_WRONG}s per miss. Best: <b>${g.lightningBest}</b></p>
          <button class="btn" data-action="nav" data-hash="play/lightning">Get pimped</button>
        </section>

        <section class="card mode">
          <div class="mode-icon">🔦</div>
          <h2>Blind spots</h2>
          <p class="muted small">${blind ? `${plural(blind, 'question')} you were <b>sure</b> about and still missed. These are the most dangerous gaps.` : 'Answer "Sure" and miss, and the question lands here. None yet.'}</p>
          <button class="btn ${blind ? '' : 'ghost'}" data-action="g-blind" ${blind ? '' : 'disabled'}>Drill blind spots</button>
        </section>
      </div>

      <section class="card stack log-miss">
        <h2>✍️ Turn a UWorld miss into a card</h2>
        <p class="muted small">Just missed one on UWorld? Write the takeaway <b>in your own words</b>. It becomes a flashcard that shows up in spaced review and lightning rounds. +${LOG_MISS_XP} XP each. (${g.missesLogged} logged so far.)</p>
        <form data-form="g-log" class="stack">
          <div class="row tight"><label class="grow">System <select name="system">${SYSTEMS.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label></div>
          <label>Cue (the question to ask yourself) <input name="front" required placeholder="e.g. Hypotension after inferior MI with clear lungs: next step?"></label>
          <label>Takeaway <textarea name="back" rows="2" required placeholder="e.g. RV infarct: IV fluids; avoid nitrates and diuretics."></textarea></label>
          <button class="btn">Save card</button>
        </form>
      </section>

      <h2>Badges <span class="muted small">${earned}/${BADGES.length}</span></h2>
      <div class="badges">${BADGES.map((b) => `<div class="badge-tile ${g.badges[b.id] ? 'earned' : ''}" title="${esc(b.desc)}">
        <span class="b-icon">${b.icon}</span><b>${esc(b.name)}</b><span class="muted small">${esc(b.desc)}</span></div>`).join('')}</div>

      <details class="card how">
        <summary><b>How scoring works</b></summary>
        <ul>
          <li>Pick an answer, then lock it in with how sure you are: 🎯 Sure (+${BASE_XP.sure}), 🤔 Leaning (+${BASE_XP.lean}), 🎲 Guessing (+${BASE_XP.guess}). Betting honestly trains calibration, which is what the real exam rewards.</li>
          <li>Wrong while "Sure" costs ${-SURE_MISS_XP} XP and saves the question as a <b>blind spot</b>. Other misses cost nothing.</li>
          <li>Combos multiply XP on first tries: 3 in a row ×1.5, 6 ×2, 10 ×3. Answering within ${SPEED_SECONDS} seconds (shelf pace) adds +${SPEED_XP}.</li>
          <li>A missed patient bounces back ${BOUNCE_GAP} patients later with the choices reshuffled (+${BOUNCE_XP} when you get it). After ${MAX_BOUNCES} bounces they move to Readmissions.</li>
          <li>Finishing a shift: +${SHIFT_BONUS}. A 10+ patient shift with no misses: +${CLEAN_SWEEP_BONUS} more. Hitting your daily goal: +${GOAL_BONUS}.</li>
          <li>Only your first try at each question counts toward your accuracy on the Progress tab.</li>
        </ul>
      </details>`;
  }

  function choiceList(q: Question, s: Shift) {
    const p = s.queue[0];
    const reveal = s.phase === 'reveal';
    return `<ol class="choices">${p.order.map((orig, di) => {
      const cls = [
        s.pick === di ? 'chosen' : '',
        s.struck.includes(di) ? 'struck' : '',
        reveal && orig === q.answer ? 'correct' : '',
        reveal && s.pick === di && orig !== q.answer ? 'incorrect' : '',
      ].join(' ');
      return `<li class="choice ${cls}">
        <button class="choice-btn" data-action="g-pick" data-i="${di}" ${reveal ? 'disabled' : ''}>
          <span class="letter">${LETTERS[di]}</span><span class="choice-text">${esc(q.choices[orig])}</span></button>
        ${reveal ? '' : `<button class="icon-btn strike" data-action="g-strike" data-i="${di}" title="Cross out" aria-label="Cross out choice ${LETTERS[di]}">✕</button>`}
        ${reveal && q.why[orig] ? `<p class="why">${esc(q.why[orig])}</p>` : ''}
      </li>`;
    }).join('')}</ol>`;
  }

  function verdict(q: Question, s: Shift) {
    const last = s.last!;
    const p = s.queue[0];
    const first = p.bounces === 0;
    const answerLetter = LETTERS[p.order.indexOf(q.answer)];
    const pop = popXp ? `<span class="xp-pop ${last.gain >= 0 ? 'up' : 'down'}">${last.gain >= 0 ? '+' : ''}${last.gain} XP</span>` : '';
    popXp = false;
    const willBounce = !last.correct && p.bounces < MAX_BOUNCES;
    const title = last.correct
      ? (first ? '✅ Correct. Patient discharged!' : '✅ Got it this time. Discharged!')
      : willBounce ? '❌ Not quite. This patient will bounce back.' : '❌ Missed again. Transferred to Readmissions.';
    const bits = [
      `${last.gain >= 0 ? '+' : ''}${last.gain} XP`,
      last.correct && first && last.mult > 1 ? `🔥 combo ×${last.mult}` : '',
      last.correct && first && last.speed ? '⏱️ shelf-pace bonus' : '',
      `${CONF[last.conf].icon} ${CONF[last.conf].label}`,
    ].filter(Boolean);
    const last1 = s.queue.length === 1 && !willBounce;
    return `<section id="verdict" class="verdict ${last.correct ? 'ok' : 'bad'}">
        ${pop}
        <div class="verdict-title">${title}</div>
        <div class="verdict-meta">${bits.map(esc).join(' · ')}</div>
        ${last.blind ? '<div class="verdict-warn">⚠️ Confident and wrong: saved to <b>Blind spots</b>. These are worth a second look.</div>' : ''}
      </section>
      <section class="explanation card">
        <p>The answer is <b>${answerLetter}</b>: ${esc(q.choices[q.answer])}.</p>
        <p>${esc(q.explanation)}</p>
        ${q.objective ? `<p class="objective"><b>Takeaway:</b> ${esc(q.objective)}</p>` : ''}
        <p class="muted small">${esc(systemName(q.system))} · ${esc(q.topic)}</p>
        <div class="row"><button class="btn ghost small" data-action="flag" data-id="${q.id}">${db().flags[q.id] ? '⚑ Flagged' : '⚐ Flag'}</button></div>
      </section>
      <div class="row end"><button class="btn big-btn" data-action="g-next">${last1 ? 'Finish shift 🏁' : 'Next patient ›'}</button></div>`;
  }

  function viewShift(s: Shift) {
    if (s.endedAt) return viewReport(s);
    const p = s.queue[0];
    const q = p && questionById(p.qid);
    const hud = `<header class="hud">
        <span class="hud-label">${esc(s.label)}</span>
        <span class="hud-chip" title="Patients discharged">🛏️ ${s.discharged}/${s.total}</span>
        <span class="hud-chip combo ${s.combo >= 3 ? 'hot' : ''}" title="Correct in a row">🔥 ${s.combo}${comboMult(s.combo) > 1 ? ` <small>×${comboMult(s.combo)}</small>` : ''}</span>
        <span class="hud-chip" title="XP this shift">⭐ ${s.xp}</span>
        <button class="btn ghost small" data-action="g-end">End shift</button>
      </header>
      <div class="shift-bar" aria-hidden="true"><span style="width:${Math.round((s.discharged / Math.max(1, s.total)) * 100)}%"></span></div>`;
    if (!q) {
      return `${hud}<section class="card stack"><p>This patient's chart is missing (the question was deleted).</p>
        <button class="btn" data-action="g-skip">Next patient</button></section>`;
    }
    const meta = patientMeta(q.stem);
    const reveal = s.phase === 'reveal';
    const showSystem = reveal || s.kind === 'system';
    const chart = `<div class="patient-head">
        <span class="avatar" aria-hidden="true">${meta.emoji}</span>
        <div class="grow"><b>Bed ${p.bed}</b> · ${esc(meta.label)}
          <span class="muted small block">${showSystem ? `${esc(systemName(q.system))} · ${esc(q.topic)}` : 'Undifferentiated patient'}</span></div>
        ${p.bounces ? `<span class="badge warn">↩ Bounce-back${p.bounces > 1 ? ` ×${p.bounces}` : ''}</span>` : ''}
      </div>`;
    const confRow = `<section class="conf card">
        <p class="small"><b>${s.pick === null ? 'Pick an answer,' : `Answer ${LETTERS[s.pick]} selected.`}</b> <span class="muted">Then lock it in. How sure are you?</span></p>
        <div class="conf-row">${(Object.keys(CONF) as Confidence[]).map((c) => `<button class="btn conf-btn conf-${c}" data-action="g-conf" data-conf="${c}" ${s.pick === null ? 'disabled' : ''}>
          <span class="conf-icon">${CONF[c].icon}</span>${CONF[c].label}<small>+${BASE_XP[c]}${c === 'sure' ? ` / ${SURE_MISS_XP}` : ''}</small><span class="key">${CONF[c].key}</span></button>`).join('')}</div>
      </section>`;
    return `${hud}
      <article class="question patient">
        ${chart}
        <p class="stem">${esc(q.stem)}</p>
        ${choiceList(q, s)}
      </article>
      ${reveal ? verdict(q, s) : confRow}
      <p class="muted small keys">Keys: A–E or 1–5 to choose · S / L / G to lock in · Enter for next patient</p>`;
  }

  function viewReport(s: Shift) {
    const firsts = s.log.filter((e) => !e.bounce);
    const right = firsts.filter((e) => e.correct).length;
    const percent = firsts.length ? Math.round((right / firsts.length) * 100) : 0;
    const missed = [...new Set(firsts.filter((e) => !e.correct).map((e) => e.qid))].map(questionById).filter((q): q is Question => !!q);
    const blind = new Set(s.log.filter((e) => !e.correct && e.conf === 'sure').map((e) => e.qid));
    const mins = Math.max(1, Math.round(((s.endedAt ?? Date.now()) - s.startedAt) / 60000));
    const emoji = !firsts.length ? '🚪' : percent >= 80 ? '🏆' : percent >= 65 ? '👏' : '💪';
    const cheer = !firsts.length ? 'Shift ended before any patients were seen.'
      : percent >= 80 ? 'Attending-level shift.' : percent >= 65 ? 'Solid shift. Sign-out below.' : 'Tough shift. The sign-out is where the learning is.';
    const readmits = readmissionIds().length;
    return `<header class="top"><h1>Shift report</h1></header>
      <section class="card report-hero">
        <div class="report-emoji">${emoji}</div>
        <div class="big">${percent}%</div>
        <p class="muted">first-try accuracy · ${esc(s.label)}</p>
        <p>${esc(cheer)}</p>
      </section>
      <div class="stats">
        <div class="stat card"><b>${s.discharged}/${s.total}</b><span class="muted small">discharged${s.transferred ? ` · ${s.transferred} to readmissions` : ''}</span></div>
        <div class="stat card"><b>${s.xp + s.bonus >= 0 ? '+' : ''}${s.xp + s.bonus}</b><span class="muted small">XP${s.bonus ? ` (incl. +${s.bonus} shift bonus)` : ''}</span></div>
        <div class="stat card"><b>🔥 ${s.bestCombo}</b><span class="muted small">best combo</span></div>
        <div class="stat card"><b>${mins} min</b><span class="muted small">${firsts.length ? `${Math.round((mins * 60) / firsts.length)} s per patient` : 'on shift'}</span></div>
      </div>
      ${s.newBadges.length ? `<h2>New badges</h2><div class="badges">${s.newBadges.map(badgeById).filter((b): b is Badge => !!b).map((b) => `<div class="badge-tile earned"><span class="b-icon">${b.icon}</span><b>${esc(b.name)}</b><span class="muted small">${esc(b.desc)}</span></div>`).join('')}</div>` : ''}
      ${missed.length ? `<h2>Sign-out: what to remember</h2>
        <ul class="items signout">${missed.map((q) => `<li class="item"><span class="name">${blind.has(q.id) ? '<span class="badge warn">Blind spot</span> ' : ''}<b>${esc(q.topic)}</b>
          <span class="block">${esc(q.objective || q.explanation)}</span></span></li>`).join('')}</ul>` : firsts.length ? '<p class="hint">No misses this shift. Nothing to sign out. 🎉</p>' : ''}
      <div class="row">
        <button class="btn" data-action="g-again">Another shift like this</button>
        ${readmits ? `<button class="btn ghost" data-action="g-readmit">Round on readmissions (${readmits})</button>` : ''}
        <button class="btn ghost" data-action="g-hub">Back to Rounds</button>
      </div>`;
  }

  function viewLightning() {
    const lt = lightning;
    if (!lt) {
      return `<header class="top"><button class="icon-btn back" data-action="nav" data-hash="play" aria-label="Back">‹</button><h1>Lightning pimp round</h1></header>
        <section class="card stack center lt-ready">
          <div class="mode-icon big-icon">⚡</div>
          <p>The attending fires flashcard questions at you. Pick the right answer from four.<br>
          <b>${LIGHTNING_SECONDS} seconds</b> · +${LIGHTNING_RIGHT}s per right answer · −${LIGHTNING_WRONG}s per miss.</p>
          <p class="muted small">Cards you miss come due again in Flashcards. Best score: <b>${game().lightningBest}</b></p>
          <form data-form="g-lightning" class="stack">
            <label>Topic <select name="scope">${systemOptions(lightningScope, 'All systems')}</select></label>
            <button class="btn big-btn">Start ⚡</button>
          </form>
        </section>`;
    }
    if (lt.done) {
      const misses = lt.misses.map(cardById).filter((c): c is Card => !!c);
      return `<header class="top"><h1>Time!</h1></header>
        <section class="card report-hero">
          <div class="report-emoji">${lt.newBest && lt.score ? '🏆' : '⚡'}</div>
          <div class="big">${lt.score}</div>
          <p class="muted">right out of ${lt.answered}${lt.newBest && lt.score ? ' · <b>new best!</b>' : ` · best ${game().lightningBest}`} · +${lt.xp} XP</p>
        </section>
        ${misses.length ? `<h2>Review what you missed</h2><p class="muted small">These cards are now due in Flashcards.</p>
          <ul class="items">${misses.map((c) => `<li class="item"><span class="name"><b>${esc(c.front)}</b><span class="block">${esc(c.back)}</span></span></li>`).join('')}</ul>` : ''}
        <div class="row">
          <button class="btn" data-action="g-lt-again">Again ⚡</button>
          <button class="btn ghost" data-action="g-hub">Back to Rounds</button>
        </div>`;
    }
    const c = cardById(lt.current);
    const left = Math.max(0, lt.endsAt - Date.now());
    return `<header class="hud">
        <span class="hud-label">⚡ Lightning</span>
        <span class="hud-chip">✔ ${lt.score}</span>
        <span class="hud-chip timer-chip" id="lt-time">${Math.ceil(left / 1000)}s</span>
        <button class="btn ghost small" data-action="g-lt-quit">Stop</button>
      </header>
      <div class="lt-bar"><span id="lt-fill" style="width:${Math.min(100, (left / (LIGHTNING_SECONDS * 1000)) * 100)}%"></span></div>
      <section class="card lt-card ${lt.flash ? (lt.flash.ok ? 'flash-ok' : 'flash-bad') : ''}">
        <p class="muted small">${c ? esc(systemName(c.system)) : ''}</p>
        <p class="front">${c ? esc(c.front) : ''}</p>
      </section>
      <div class="lt-options">${lt.options.map((id, i) => {
        const o = cardById(id);
        const cls = lt.flash ? (id === lt.current ? 'correct' : id === lt.flash.pick ? 'incorrect' : 'dim') : '';
        return `<button class="lt-opt ${cls}" data-action="g-lt-pick" data-id="${esc(id)}" ${lt.flash ? 'disabled' : ''}><span class="letter">${i + 1}</span><span>${o ? esc(o.back) : ''}</span></button>`;
      }).join('')}</div>
      <p class="muted small keys">Keys: 1–4</p>`;
  }

  function view(rest: string[]): string {
    if (rest[0] === 'shift' && game().shift) return viewShift(game().shift!);
    if (rest[0] === 'lightning') return viewLightning();
    return viewHub();
  }

  function afterRender() {
    if (pendingScroll === 'verdict') document.getElementById('verdict')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    else if (pendingScroll === 'top') window.scrollTo(0, 0);
    pendingScroll = null;
    if (pendingPromo !== null) { showPromo(pendingPromo); pendingPromo = null; }
    if (pendingConfetti) { pendingConfetti = false; confetti(); }
  }

  // ---------- input ----------
  type Action = (el: HTMLElement) => void;
  const actions: Record<string, Action> = {
    'g-pick': (el) => {
      const s = activeShift();
      if (!s || s.phase !== 'ask') return;
      const i = Number(el.dataset.i);
      s.pick = i;
      s.struck = s.struck.filter((x) => x !== i);
      persist();
      host.render();
    },
    'g-strike': (el) => {
      const s = activeShift();
      if (!s || s.phase !== 'ask') return;
      const i = Number(el.dataset.i);
      s.struck = s.struck.includes(i) ? s.struck.filter((x) => x !== i) : [...s.struck, i];
      if (s.pick === i) s.pick = null;
      persist();
      host.render();
    },
    'g-conf': (el) => answer(el.dataset.conf as Confidence),
    'g-next': () => nextPatient(),
    'g-skip': () => {
      const s = activeShift();
      if (!s) return;
      s.queue.shift();
      s.total = Math.max(0, s.total - 1);
      s.phase = 'ask'; s.pick = null; s.struck = []; s.last = null;
      if (!s.queue.length) return finishShift(false);
      persist();
      host.render();
    },
    'g-end': () => {
      const s = activeShift();
      if (!s) return;
      if (!confirm(`End this shift? ${plural(s.queue.length, 'patient')} still waiting won't count, and there's no shift bonus.`)) return;
      finishShift(true);
    },
    'g-again': () => {
      const s = game().shift;
      if (s) startShift(s.kind, s.system, s.size);
    },
    'g-readmit': () => startShift('readmit', null, 20),
    'g-blind': () => startShift('blind', null, 20),
    'g-hub': () => { lightning = null; host.go('play'); },
    'g-sound': () => { game().sound = !game().sound; persist(); host.render(); if (game().sound) sfx('ok'); },
    'g-lt-pick': (el) => pickLightning(el.dataset.id ?? ''),
    'g-lt-again': () => startLightning(lightningScope),
    'g-lt-quit': () => { if (lightning && !lightning.done) endLightning(); },
    'g-promo-close': () => document.querySelector('.promo')?.remove(),
  };

  /** Keyboard shortcuts on Rounds screens. Returns true if the key was handled. */
  function onKey(e: KeyboardEvent, rest: string[]): boolean {
    const key = e.key.toLowerCase();
    if (document.querySelector('.promo') && (key === 'enter' || key === 'escape' || key === ' ')) {
      e.preventDefault();
      actions['g-promo-close'](document.body);
      return true;
    }
    if (rest[0] === 'shift') {
      const s = activeShift();
      if (!s) return false;
      const q = s.queue[0] && questionById(s.queue[0].qid);
      if (!q) return false;
      if (s.phase === 'ask') {
        const confKey = ({ s: 'sure', l: 'lean', g: 'guess' } as Record<string, Confidence>)[key];
        if (confKey && !(key === 'g' && q.choices.length > 6)) {
          if (s.pick !== null) { e.preventDefault(); answer(confKey); }
          return true;
        }
        const n = '12345678'.indexOf(key) >= 0 ? '12345678'.indexOf(key) : LETTERS.toLowerCase().indexOf(key);
        if (key.length === 1 && n >= 0 && n < q.choices.length) {
          e.preventDefault();
          actions['g-pick']({ dataset: { i: String(n) } } as unknown as HTMLElement);
          return true;
        }
      } else if (key === 'enter' || key === 'arrowright' || key === 'n') {
        e.preventDefault();
        nextPatient();
        return true;
      }
      return false;
    }
    if (rest[0] === 'lightning' && lightning && !lightning.done) {
      const n = '1234'.indexOf(key);
      if (key.length === 1 && n >= 0 && n < lightning.options.length) {
        e.preventDefault();
        pickLightning(lightning.options[n]);
        return true;
      }
    }
    return false;
  }

  function onChange(el: HTMLInputElement | HTMLSelectElement) {
    if (el.dataset.input === 'g-goal') {
      game().dailyGoal = Math.max(1, Number(el.value) || 20);
      persist();
      host.render();
    }
  }

  function onSubmit(kind: string, fd: FormData, form: HTMLFormElement) {
    const field = (name: string) => String(fd.get(name) ?? '').trim();
    if (kind === 'g-start') {
      const service = field('service');
      const size = Number(field('size')) || 10;
      if (activeShift() && !confirm('Start a new shift? Your current shift will end without a bonus.')) return;
      if (isSystemId(service)) startShift('system', service, size);
      else startShift('mixed', null, size);
    } else if (kind === 'g-lightning') {
      const scope = field('scope');
      startLightning(isSystemId(scope) ? scope : 'all');
    } else if (kind === 'g-log') {
      const system = field('system');
      const front = field('front');
      const back = field('back');
      if (!front || !back) return host.toast('Add a cue and a takeaway.');
      const g = game();
      db().customCards.push({ id: `u-${uid()}`, system: isSystemId(system) ? system : 'cardio', front, back });
      g.missesLogged++;
      addXp(LOG_MISS_XP);
      if (g.missesLogged >= 5) award('reflective');
      const today = dayKey();
      if (!g.activeDays.includes(today)) g.activeDays.push(today);
      persist();
      form.reset();
      host.toast(`Card saved: +${LOG_MISS_XP} XP. It will come up in Flashcards and lightning rounds.`);
      host.render();
    }
  }

  /** Forget in-memory state (after erasing or importing progress). */
  function reset() { lightning = null; }

  /** Hooks for other study modes (Bugs & Drugs) to share XP, ranks, badges, and the streak. */
  const rewards = {
    addXp,
    award,
    studied: () => afterStudy(),
    sfx,
    celebrate: () => { pendingConfetti = true; },
    rank: () => RANKS[rankOf(game().xp)],
  };

  return { view, afterRender, actions, onKey, onChange, onSubmit, reset, rewards };
}
