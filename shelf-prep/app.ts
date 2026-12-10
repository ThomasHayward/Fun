// Bugs & Drugs: an antimicrobial study game. This file wires up routing, rendering, and input.
import { exportBackup, importBackup, load, save, wipe } from './store.js';
import { createRewards } from './rewards.js';
import { createDrugs } from './drugs.js';
import { createTrainer } from './trainer.js';
import { createStudy } from './study.js';
import { createSim } from './sim.js';
import { esc } from './util.js';

let db = load();
const $app = document.getElementById('app') as HTMLElement;

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(msg: string) {
  const t = document.getElementById('toast') as HTMLElement;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
}

const rewards = createRewards({ db: () => db, render: () => render(), toast });
const host = { db: () => db, render: () => render(), go: (h: string) => go(h), toast, rewards, hubExtras: () => ({ top: sim.cards() + trainer.hubCards(), more: study.cards() + trainer.moreCards() }) };
const drugs = createDrugs(host);
const trainer = createTrainer(host, drugs.api);
const study = createStudy(host, drugs.api);
const sim = createSim(host, drugs.api);
/** Feature modules that own some #drugs/... routes, checked in order before the core drugs views. */
const modules = [trainer, study, sim];
const ownerOf = (rest: string[]) => modules.find((m) => m.handles(rest));

// ---------- routing ----------
// #drugs | #drugs/<sprint|pimp|rx> | #drugs/codex[/<id>] | #drugs/grid/<cat> | #me
// Trainer: #drugs/custom (settings) | #drugs/train (a drill) | #drugs/map/<bact|fungal|viral> | #drugs/match
// Study: #drugs/fill/<cat> (fill the grid) | #drugs/course[/<id>] (hospital course) · Sim: #drugs/sim
function route() {
  const [view = 'drugs', ...rest] = location.hash.slice(1).split('/');
  return { view, rest };
}
const go = (hash: string) => { location.hash = hash; };
window.addEventListener('hashchange', render);

/** Which bottom tab is lit for the current screen. */
function tabFor(view: string, rest: string[]) {
  if (view === 'me') return 'me';
  if (rest[0] === 'codex') return 'drugs/codex';
  if (rest[0] === 'grid' || rest[0] === 'fill') return 'drugs/grid';
  if (rest[0] === 'sim') return 'drugs/sim';
  if (rest[0] === 'custom' || rest[0] === 'train') return 'drugs/custom';
  return 'drugs';
}

// ---------- render ----------
let lastHash = '';
function render() {
  const { view, rest } = route();
  const tab = tabFor(view, rest);
  document.querySelectorAll<HTMLElement>('#tabs [data-hash]').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  let html: string;
  try {
    const owner = ownerOf(rest);
    html = view === 'me' ? rewards.viewMe() : owner ? owner.view(rest) : drugs.view(rest);
  } catch (err) {
    console.error(err);
    html = `<p>Something went wrong: ${esc(err instanceof Error ? err.message : err)}</p><button class="btn" data-action="nav" data-hash="drugs">Home</button>`;
  }
  $app.innerHTML = html;
  if (location.hash !== lastHash) window.scrollTo(0, 0);
  lastHash = location.hash;
  const owner = view === 'drugs' ? ownerOf(rest) : undefined;
  if (owner) owner.afterRender(); else drugs.afterRender();
  if (owner !== sim) sim.afterRender(); // stops the simulator clock when you leave it
  rewards.afterRender();
}

// ---------- input ----------
type Action = (el: HTMLElement) => void;
const actions: Record<string, Action> = {
  'nav': (el) => go(el.dataset.hash ?? 'drugs'),
  'export': () => exportBackup(db),
  'wipe': () => {
    if (!confirm('Erase all your stars, XP, badges, and streak on this device? Export a backup first if unsure.')) return;
    wipe();
    db = load();
    drugs.reset();
    modules.forEach((m) => m.reset());
    go('drugs');
    render();
  },
  ...rewards.actions,
  ...drugs.actions,
  ...trainer.actions,
  ...study.actions,
  ...sim.actions,
};

document.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-action]');
  if (!el || el instanceof HTMLSelectElement || el instanceof HTMLInputElement) return;
  const fn = actions[el.dataset.action ?? ''];
  if (fn) { e.preventDefault(); fn(el); }
});

document.addEventListener('keydown', (e) => {
  const target = e.target as Element;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (rewards.onKey(e)) return;
  const { view, rest } = route();
  if (view === 'drugs' && !modules.some((m) => m.onKey(e, rest))) drugs.onKey(e, rest);
});

document.addEventListener('change', async (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const kind = el.dataset.input;
  if (kind?.startsWith('r-')) rewards.onChange(el);
  else if (kind?.startsWith('t-')) trainer.onChange(el);
  else if (kind?.startsWith('s-sim-')) sim.onChange(el);
  else if (kind?.startsWith('s-')) study.onChange(el);
  else if (kind === 'import-backup') {
    const file = (el as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      db = await importBackup(file);
      save(db);
      drugs.reset();
      modules.forEach((m) => m.reset());
      toast('Backup imported.');
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }
});

document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset?.input?.startsWith('s-sim-')) sim.onInput(el);
});

// ---------- start ----------
if (!location.hash) history.replaceState(null, '', '#drugs');
render();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable', err));
}
