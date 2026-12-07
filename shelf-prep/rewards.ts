// The game layer: XP and ranks, badges, a daily streak and answer goal, sound, confetti, and promotions.
import { save, type Db, type Game } from './store.js';
import { esc } from './util.js';

export interface RewardsHost {
  db: () => Db;
  render: () => void;
  toast: (msg: string) => void;
}

const GOAL_BONUS = 25;
const GOALS = [10, 20, 30, 50, 80];

// ---------- ranks & badges ----------
interface Rank { xp: number; name: string; icon: string; line: string }
const RANKS: Rank[] = [
  { xp: 0, name: 'MS3', icon: '🩺', line: 'Fresh white coat. Can name three antibiotics.' },
  { xp: 150, name: 'Sub-I', icon: '📋', line: 'You know why ceftriaxone misses Listeria.' },
  { xp: 400, name: 'Intern', icon: '☕', line: 'Vanc and pip-tazo? You ask "why both?"' },
  { xp: 800, name: 'PGY-2', icon: '📟', line: 'The pharmacist calls you back, not the other way round.' },
  { xp: 1400, name: 'Senior Resident', icon: '🧠', line: 'Narrowing antibiotics on day 3, every time.' },
  { xp: 2200, name: 'Chief Resident', icon: '👑', line: 'You teach the spectrum grid at noon conference.' },
  { xp: 3200, name: 'ID Fellow', icon: '🔬', line: 'Consults arrive. You recommend. They listen.' },
  { xp: 4500, name: 'ID Attending', icon: '🥼', line: 'You ask the pimp questions now.' },
  { xp: 6000, name: 'Stewardship Director', icon: '🛡️', line: 'Carbapenems need your permission.' },
  { xp: 8000, name: 'Antimicrobial Legend', icon: '🏆', line: 'Bugs fear you. Drugs obey you.' },
];
const rankOf = (xp: number) => { let i = 0; while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++; return i; };

interface Badge { id: string; icon: string; name: string; desc: string }
export const BADGES: Badge[] = [
  { id: 'abx-first', icon: '💊', name: 'First Dose', desc: 'Finish your first Pimp or Empiric Rx set.' },
  { id: 'abx-perfect', icon: '🎯', name: 'Pharmacist on Rounds', desc: 'Finish a Pimp or Empiric Rx set with no misses.' },
  { id: 'abx-combo-10', icon: '☄️', name: 'Unstoppable', desc: '10 right in a row in one set.' },
  { id: 'abx-sprint-15', icon: '🦠', name: 'Spectrum Savant', desc: 'Score 15+ in a Spectrum Sprint.' },
  { id: 'abx-sprint-25', icon: '🌩️', name: 'Spectrum Sage', desc: 'Score 25+ in a Spectrum Sprint.' },
  { id: 'abx-steward', icon: '🛡️', name: 'Antibiotic Steward', desc: 'Get 25 different Empiric Rx cases right.' },
  { id: 'abx-formulary', icon: '📖', name: 'Walking Formulary', desc: 'Master 25 drugs (3 stars each).' },
  { id: 'abx-broad', icon: '🧪', name: 'Broad Spectrum', desc: 'Master a drug from each of the four classes.' },
  { id: 'abx-all', icon: '👑', name: 'Complete Codex', desc: 'Master every drug in the Codex.' },
  { id: 'goal', icon: '✅', name: 'Goal Getter', desc: 'Hit your daily answer goal.' },
  { id: 'streak-3', icon: '📆', name: 'Three-peat', desc: 'Study 3 days in a row.' },
  { id: 'streak-7', icon: '🗓️', name: 'Week Warrior', desc: 'Study 7 days in a row.' },
];
const badgeById = (id: string) => BADGES.find((b) => b.id === id);

// ---------- dates ----------
const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function createRewards(host: RewardsHost) {
  let pendingConfetti = false;
  let pendingPromo: number | null = null;

  const game = (): Game => host.db().game;
  const persist = () => save(host.db());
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
      <button class="btn" data-action="r-promo-close">Keep going</button></div>`;
    document.body.appendChild(el);
    el.querySelector<HTMLButtonElement>('button')?.focus();
  }

  // ---------- bookkeeping ----------
  function award(id: string) {
    const g = game();
    if (g.badges[id]) return;
    g.badges[id] = Date.now();
    const b = badgeById(id);
    if (b) host.toast(`🏅 Badge earned: ${b.icon} ${b.name}`);
    sfx('badge');
    pendingConfetti = true;
  }

  function addXp(amount: number) {
    const g = game();
    const before = rankOf(g.xp);
    g.xp = Math.max(0, g.xp + amount);
    const after = rankOf(g.xp);
    if (after > before) { pendingPromo = after; pendingConfetti = true; sfx('level'); }
  }

  function streak(): number {
    const days = new Set(game().activeDays);
    const d = new Date();
    if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1); // today not started yet: streak still alive
    let n = 0;
    while (days.has(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  const answeredToday = () => game().answeredByDay[dayKey()] ?? 0;

  /** Call once per answer: tracks the day, streak, and daily goal. */
  function studied(answers = 1) {
    const g = game();
    const today = dayKey();
    if (!g.activeDays.includes(today)) g.activeDays.push(today);
    // Keep only recent days so the save stays small.
    g.answeredByDay = Object.fromEntries(Object.entries(g.answeredByDay).filter(([d]) => d >= dayKey(Date.now() - 14 * 86_400_000)));
    g.answeredByDay[today] = (g.answeredByDay[today] ?? 0) + answers;
    const s = streak();
    if (s >= 3) award('streak-3');
    if (s >= 7) award('streak-7');
    if (!g.goalDays.includes(today) && answeredToday() >= g.dailyGoal) {
      g.goalDays.push(today);
      addXp(GOAL_BONUS);
      award('goal');
      host.toast(`✅ Daily goal hit! +${GOAL_BONUS} XP`);
    }
  }

  const celebrate = () => { pendingConfetti = true; };
  const rank = () => RANKS[rankOf(game().xp)];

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

  /** Rank, XP bar, streak, and daily goal. */
  function hero() {
    const g = game();
    const r = rankOf(g.xp);
    const cur = RANKS[r];
    const next = RANKS[r + 1];
    const frac = next ? (g.xp - cur.xp) / (next.xp - cur.xp) : 1;
    const st = streak();
    const today = answeredToday();
    return `<section class="card hero">
        <div class="rank-badge" aria-hidden="true">${cur.icon}</div>
        <div class="grow">
          <div class="muted small">Rank</div>
          <div class="rank-name">${esc(cur.name)}</div>
          <div class="xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(frac * 100)}" aria-label="Progress to next rank"><span style="width:${Math.round(frac * 100)}%"></span></div>
          <div class="muted small">${g.xp.toLocaleString()} XP${next ? ` · ${(next.xp - g.xp).toLocaleString()} to ${esc(next.name)}` : ' · top rank!'}</div>
        </div>
        <div class="hero-stats">
          <div class="streak ${st ? 'on' : ''}" title="Days in a row with at least one answer"><span class="flame">🔥</span><b>${st}</b><span class="muted small">day streak</span></div>
          <div class="goal" title="Answers today toward your daily goal">${ring(today, g.dailyGoal)}<div class="goal-num"><b>${today}</b><span class="muted small">/${g.dailyGoal}</span></div>
            <span class="muted small">today</span></div>
        </div>
      </section>`;
  }

  function viewMe() {
    const g = game();
    const r = rankOf(g.xp);
    const earned = BADGES.filter((b) => g.badges[b.id]).length;
    return `<header class="top"><h1>Me</h1>
        <button class="btn ghost small" data-action="r-sound" aria-pressed="${g.sound}" title="Sound effects">${g.sound ? '🔊 Sound on' : '🔇 Sound off'}</button></header>
      ${hero()}
      <section class="card">
        <div class="row between tight"><b>Daily goal</b>
          <select data-input="r-goal" aria-label="Daily answer goal">${GOALS.map((n) => `<option value="${n}" ${n === g.dailyGoal ? 'selected' : ''}>${n} answers</option>`).join('')}</select></div>
        <p class="muted small goal-note">Every answer counts: sprint, pimp, and case answers. Hitting the goal is worth +${GOAL_BONUS} XP.</p>
      </section>
      <h2>Badges <span class="muted small">${earned}/${BADGES.length}</span></h2>
      <div class="badges">${BADGES.map((b) => `<div class="badge-tile ${g.badges[b.id] ? 'earned' : ''}" title="${esc(b.desc)}">
        <span class="b-icon">${b.icon}</span><b>${esc(b.name)}</b><span class="muted small">${esc(b.desc)}</span></div>`).join('')}</div>
      <h2>Ranks</h2>
      <ol class="ranks">${RANKS.map((x, i) => `<li class="${i === r ? 'on' : i < r ? 'past' : ''}"><span>${x.icon}</span><b>${esc(x.name)}</b><span class="muted small">${x.xp.toLocaleString()} XP</span></li>`).join('')}</ol>
      <h2>Your data</h2>
      <section class="card stack">
        <p class="muted small">Progress is saved in this browser only. Export a backup to move it to another device.</p>
        <div class="row tight">
          <button class="btn ghost" data-action="export">Export backup</button>
          <label class="btn ghost file-btn">Import backup<input type="file" accept="application/json,.json" data-input="import-backup" hidden></label>
          <button class="btn danger" data-action="wipe">Erase everything</button>
        </div>
      </section>`;
  }

  function afterRender() {
    if (pendingPromo !== null) { showPromo(pendingPromo); pendingPromo = null; }
    if (pendingConfetti) { pendingConfetti = false; confetti(); }
  }

  const actions: Record<string, (el: HTMLElement) => void> = {
    'r-sound': () => { game().sound = !game().sound; persist(); host.render(); if (game().sound) sfx('ok'); },
    'r-promo-close': () => document.querySelector('.promo')?.remove(),
  };

  function onChange(el: HTMLInputElement | HTMLSelectElement) {
    if (el.dataset.input === 'r-goal') {
      game().dailyGoal = Math.max(1, Number(el.value) || 30);
      persist();
      host.render();
    }
  }

  /** Closes the promotion dialog from the keyboard. Returns true if the key was handled. */
  function onKey(e: KeyboardEvent): boolean {
    const key = e.key.toLowerCase();
    if (document.querySelector('.promo') && (key === 'enter' || key === 'escape' || key === ' ')) {
      e.preventDefault();
      actions['r-promo-close'](document.body);
      return true;
    }
    return false;
  }

  return { addXp, award, studied, sfx, celebrate, rank, hero, viewMe, afterRender, actions, onChange, onKey };
}

export type Rewards = ReturnType<typeof createRewards>;
