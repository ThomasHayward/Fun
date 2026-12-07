// Bugs & Drugs: an antimicrobial study game. This file wires up routing, rendering, and input.
import { exportBackup, importBackup, load, save, wipe } from './store.js';
import { createRewards } from './rewards.js';
import { createDrugs } from './drugs.js';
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
const drugs = createDrugs({ db: () => db, render: () => render(), go: (h) => go(h), toast, rewards });

// ---------- routing ----------
// #drugs | #drugs/<sprint|pimp|rx> | #drugs/codex[/<id>] | #drugs/grid/<cat> | #me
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
  if (rest[0] === 'grid') return 'drugs/grid';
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
    html = view === 'me' ? rewards.viewMe() : drugs.view(rest);
  } catch (err) {
    console.error(err);
    html = `<p>Something went wrong: ${esc(err instanceof Error ? err.message : err)}</p><button class="btn" data-action="nav" data-hash="drugs">Home</button>`;
  }
  $app.innerHTML = html;
  if (location.hash !== lastHash) window.scrollTo(0, 0);
  lastHash = location.hash;
  drugs.afterRender();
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
    go('drugs');
    render();
  },
  ...rewards.actions,
  ...drugs.actions,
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
  if (view === 'drugs') drugs.onKey(e, rest);
});

document.addEventListener('change', async (e) => {
  const el = e.target as HTMLInputElement | HTMLSelectElement;
  const kind = el.dataset.input;
  if (kind?.startsWith('r-')) rewards.onChange(el);
  else if (kind === 'import-backup') {
    const file = (el as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      db = await importBackup(file);
      save(db);
      drugs.reset();
      toast('Backup imported.');
      render();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  }
});

// ---------- start ----------
if (!location.hash) history.replaceState(null, '', '#drugs');
render();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable', err));
}
