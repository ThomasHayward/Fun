// Two study modes that sit beside the Trainer:
//   Fill the grid   #drugs/fill/<cat>   pick drugs and mark every bug each one covers, then check
//   Hospital course #drugs/course/<id>  one patient over several days: cultures come back and you
//                                       narrow, switch, or stop (content in course-data.ts)
import { CATS, COLUMNS, type Drug, type DrugCat } from './abx.js';
import { COURSES, type Course } from './course-data.js';
import { coverage, drugById, gridDrugs, type Cover, type DrugHost } from './drugs.js';
import type { Api } from './trainer.js';
import { esc, plural, shuffle } from './util.js';

type Mark = 'yes' | 'some' | 'no';
interface Fill {
  cat: DrugCat;
  ids: string[];
  marks: Record<string, Mark>; // "drugId|colKey" -> what the user marked
  checked: boolean;
  right: number;
  total: number;
  gain: number;
}

interface CourseRun {
  id: string;
  step: number;
  sel: Set<string>;
  palette: string[];
  revealed: boolean;
  ok: boolean[];
  gain: number;
  done: boolean;
}

const FILL_ROWS = 5;
const isCat = (s: string | undefined): s is DrugCat => CATS.some((c) => c.id === s);
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const skips = (d: Drug, key: string) => (d.skip ?? '').split(/\s+/).includes(key);
const NEXT: Record<Mark, Mark> = { no: 'yes', yes: 'some', some: 'no' };
const SYM: Record<Mark, string> = { yes: '✓', some: '~', no: '' };

/** Is the user's mark right? "Variable" cells accept ✓ or ~. */
const markOk = (truth: Cover, mark: Mark) => (truth === 'some' ? mark !== 'no' : truth === mark);

export function createStudy(host: DrugHost, api: Api) {
  let fill: Fill | null = null;
  let course: CourseRun | null = null;
  let pendingTop = false;
  const prog = () => host.db().drugs;

  // ---------- fill the grid ----------
  function weightedPick<T>(items: T[], w: (t: T) => number): T {
    const total = items.reduce((sum, t) => sum + w(t), 0);
    let r = Math.random() * total;
    for (const t of items) { r -= w(t); if (r <= 0) return t; }
    return items[items.length - 1];
  }

  function newFill(cat: DrugCat, ids?: string[]): Fill {
    let picked = ids?.filter((id) => gridDrugs(cat).some((d) => d.id === id));
    if (!picked?.length) {
      const left = [...gridDrugs(cat)];
      picked = [];
      while (picked.length < FILL_ROWS && left.length) {
        const d = weightedPick(left, (x) => api.weight(x.id));
        picked.push(d.id);
        left.splice(left.indexOf(d), 1);
      }
    }
    return { cat, ids: picked, marks: {}, checked: false, right: 0, total: 0, gain: 0 };
  }

  function ensureFill(cat: DrugCat): Fill {
    if (!fill || fill.cat !== cat) fill = newFill(cat);
    return fill;
  }

  function checkFill() {
    const f = fill;
    if (!f || f.checked) return;
    const cols = COLUMNS[f.cat];
    let right = 0;
    let total = 0;
    let gain = 0;
    for (const id of f.ids) {
      const d = drugById(id);
      if (!d) continue;
      let rowOk = true;
      for (const c of cols) {
        if (skips(d, c.key)) continue;
        total++;
        const ok = markOk(coverage(d, c.key), f.marks[`${id}|${c.key}`] ?? 'no');
        if (ok) right++; else rowOk = false;
      }
      api.record(id, rowOk);
      gain += rowOk ? 5 : 0;
    }
    gain += right;
    f.checked = true;
    f.right = right;
    f.total = total;
    f.gain = gain;
    host.rewards.addXp(gain);
    host.rewards.studied();
    host.rewards.sfx(right === total ? 'ok' : 'bad');
    if (right === total && total) host.rewards.celebrate();
    api.persist();
    host.render();
  }

  function viewFill(cat: DrugCat) {
    const f = ensureFill(cat);
    const cols = COLUMNS[cat];
    const all = gridDrugs(cat);
    const rows = f.ids.map((id) => {
      const d = drugById(id)!;
      let rowRight = 0;
      let rowTotal = 0;
      const cells = cols.map((c) => {
        const k = `${id}|${c.key}`;
        if (skips(d, c.key)) return `<td class="cell locked" title="${esc(`${d.name} · ${c.label}: debatable, not graded`)}"><span>—</span></td>`;
        const mark = f.marks[k] ?? 'no';
        if (!f.checked) {
          return `<td class="cell"><button class="fill-cell m-${mark}" data-action="s-cell" data-k="${esc(k)}" aria-label="${esc(`${d.name} · ${c.label}`)}: ${mark === 'yes' ? 'covers' : mark === 'some' ? 'variable' : 'no'}">${SYM[mark]}</button></td>`;
        }
        const truth = coverage(d, c.key);
        const ok = markOk(truth, mark);
        rowTotal++;
        if (ok) rowRight++;
        const shown = ok ? SYM[mark] : `${SYM[mark] || '·'}<small>→${truth === 'no' ? '✗' : SYM[truth]}</small>`;
        return `<td class="cell cov-${truth} ${ok ? 'f-ok' : 'f-bad'}" title="${esc(`${d.name} · ${c.label}`)}"><span>${shown}</span></td>`;
      }).join('');
      const rowBadge = f.checked ? `<span class="badge ${rowRight === rowTotal ? 'ok' : 'warn'}">${rowRight}/${rowTotal}</span>` : `<button class="x-btn" data-action="s-fill-drop" data-id="${d.id}" aria-label="Remove ${esc(d.name)}">✕</button>`;
      return `<tr><th scope="row"><span class="fill-name">${esc(d.name)}</span> ${rowBadge}</th>${cells}</tr>`;
    }).join('');
    const addable = all.filter((d) => !f.ids.includes(d.id));
    const summary = f.checked
      ? `<section class="verdict ${f.right === f.total ? 'ok' : 'bad'}"><div class="verdict-title">${f.right === f.total ? '✅ Every cell right!' : `${f.right} of ${f.total} cells right`}</div>
          <div class="verdict-meta">+${f.gain} XP · green cells you got, red cells show the answer after the arrow</div></section>
        <div class="row"><button class="btn" data-action="s-fill-new">New drugs</button><button class="btn ghost" data-action="s-fill-retry">Same drugs again</button>
          <button class="btn ghost" data-action="nav" data-hash="drugs/grid/${cat}">See the full grid</button></div>`
      : `<div class="row between"><div class="row tight">
            ${addable.length ? `<select class="text-in small-sel" data-input="s-fill-add" aria-label="Add a drug"><option value="">+ Add a drug…</option>${addable.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}</select>` : ''}
            <button class="btn ghost small" data-action="s-fill-new">Shuffle drugs</button></div>
          <button class="btn big-btn" data-action="s-fill-check" ${f.ids.length ? '' : 'disabled'}>Check my grid ›</button></div>`;
    return `<header class="top"><h1>Fill the grid</h1><button class="btn ghost small" data-action="nav" data-hash="drugs/grid/${cat}">Answer key</button></header>
      <div class="tabs-inline wrap">${CATS.filter((c) => gridDrugs(c.id).length).map((c) => `<button class="${c.id === cat ? 'on' : ''}" data-action="nav" data-hash="drugs/fill/${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div>
      <p class="muted small">Tap a cell to mark it: <b>✓</b> covers, tap again for <b>~</b> variable or only sometimes, again to clear. Blank means it doesn't cover that bug. Cells marked — are debatable and not graded. A "variable" cell counts as right with ✓ or ~.</p>
      <div class="grid-wrap"><table class="spectrum fill-grid ${f.checked ? 'checked' : ''}">
        <thead><tr><th></th>${cols.map((c) => `<th scope="col" title="${esc(c.label)}"><span>${esc(c.short)}</span></th>`).join('')}</tr></thead>
        <tbody>${rows || `<tr><td colspan="${cols.length + 1}" class="muted small">Add a drug to start.</td></tr>`}</tbody></table></div>
      ${summary}
      <details class="card how"><summary><b>Column key</b></summary><ul>${cols.map((c) => `<li><b>${esc(c.short)}</b>: ${esc(c.label)}</li>`).join('')}</ul></details>`;
  }

  // ---------- hospital courses ----------
  const courseById = (id: string | undefined) => COURSES.find((c) => c.id === id);

  function startCourse(id: string) {
    const c = courseById(id);
    if (!c) return;
    course = { id, step: 0, sel: new Set(), palette: shuffle(c.steps[0].palette), revealed: false, ok: [], gain: 0, done: false };
    pendingTop = true;
    host.go(`drugs/course/${id}`);
  }

  function signCourse() {
    const r = course;
    const c = courseById(r?.id);
    if (!r || !c || r.revealed || !r.sel.size) return;
    const st = c.steps[r.step];
    const ok = st.accept.some((a) => sameSet([...r.sel], a));
    r.ok.push(ok);
    r.revealed = true;
    const gain = ok ? 10 : 2;
    r.gain += gain;
    host.rewards.addXp(gain);
    host.rewards.studied();
    host.rewards.sfx(ok ? 'ok' : 'bad');
    api.persist();
    host.render();
  }

  function nextCourse() {
    const r = course;
    const c = courseById(r?.id);
    if (!r || !c || !r.revealed) return;
    if (r.step + 1 < c.steps.length) {
      r.step++;
      r.sel = new Set();
      r.palette = shuffle(c.steps[r.step].palette);
      r.revealed = false;
    } else {
      r.done = true;
      const right = r.ok.filter(Boolean).length;
      api.record(c.drug, right === c.steps.length);
      const best = prog().courses ?? {};
      best[c.id] = Math.max(best[c.id] ?? 0, right);
      prog().courses = best;
      if (right === c.steps.length) { r.gain += 10; host.rewards.addXp(10); host.rewards.celebrate(); }
      api.persist();
    }
    pendingTop = true;
    host.render();
  }

  function viewCourses() {
    const best = prog().courses ?? {};
    return `<header class="top"><h1>Hospital course</h1></header>
      <p class="muted">Follow one patient over several days. Cultures and susceptibilities come back, and you decide whether to narrow, switch, add, or stop.</p>
      <ul class="items course-list">${COURSES.map((c) => {
        const b = best[c.id];
        const n = c.steps.length;
        return `<li class="item"><button class="course-pick" data-action="s-course" data-id="${c.id}">
            <span class="name"><b class="block">${esc(c.title)}</b><span class="muted small block">${esc(c.patient)}</span></span>
            <span class="course-meta">${plural(n, 'step')}${b !== undefined ? ` · <span class="badge ${b === n ? 'ok' : ''}">best ${b}/${n}</span>` : ''}</span></button></li>`;
      }).join('')}</ul>`;
  }

  function timeline(c: Course, r: CourseRun) {
    return `<ol class="timeline">${c.steps.map((s, i) => {
      const state = i < r.ok.length ? (r.ok[i] ? 'ok' : 'bad') : i === r.step && !r.done ? 'now' : 'later';
      return `<li class="tl-${state}"><span class="tl-dot">${state === 'ok' ? '✓' : state === 'bad' ? '✗' : i + 1}</span><span class="tl-day">${esc(s.day)}</span></li>`;
    }).join('')}</ol>`;
  }

  function viewCourse(id: string) {
    const c = courseById(id);
    if (!c) return viewCourses();
    if (!course || course.id !== id) course = { id, step: 0, sel: new Set(), palette: shuffle(c.steps[0].palette), revealed: false, ok: [], gain: 0, done: false };
    const r = course;
    const head = `<header class="hud"><span class="hud-label">${esc(c.title)}</span><button class="btn ghost small" data-action="nav" data-hash="drugs/course">All courses</button></header>
      <p class="muted small">${esc(c.patient)}</p>${timeline(c, r)}`;
    if (r.done) {
      const right = r.ok.filter(Boolean).length;
      return `${head}<section class="card report-hero"><div class="report-emoji">${right === c.steps.length ? '🏥🏆' : '🏥'}</div>
          <div class="big">${right}/${c.steps.length}</div><p class="muted">decisions right · +${r.gain} XP</p></section>
        <h2>The whole course</h2>
        <ul class="items signout">${c.steps.map((s, i) => `<li class="item"><span class="name"><span class="muted small">${esc(s.day)} ${r.ok[i] ? '✅' : '❌'}</span>
          <b class="block">${esc(s.ask)}</b><span class="block">${esc(s.accept.map((a) => a.join(' + ')).join('  or  '))}</span>
          <span class="block muted small">${esc(s.why)}</span></span></li>`).join('')}</ul>
        <div class="row"><button class="btn" data-action="s-course" data-id="${c.id}">Run it again</button><button class="btn ghost" data-action="nav" data-hash="drugs/course">Another patient</button></div>`;
    }
    const st = c.steps[r.step];
    const picked = r.palette.filter((p) => r.sel.has(p));
    const target = st.accept.find((a) => sameSet(picked, a)) ?? st.accept[0];
    const ok = r.ok[r.step];
    return `${head}
      <article class="question course-step">
        <p class="muted small q-tag">🗓️ ${esc(st.day)}</p>
        <p class="stem">${esc(st.update)}</p>
        ${st.labs?.length ? `<div class="labs">${st.labs.map((l) => `<div>${esc(l)}</div>`).join('')}</div>` : ''}
        <p><b>${esc(st.ask)}</b></p>
        <div class="orders">
          <div class="order-sheet"><span class="muted small">Orders</span>${picked.length ? picked.map((p) => `<span class="order-line">${esc(p)}</span>`).join('') : '<span class="muted small">Tap below to add.</span>'}</div>
          <div class="palette">${r.palette.map((p) => {
            const on = r.sel.has(p);
            const cls = [on ? 'on' : '', r.revealed && target.includes(p) ? 'should' : '', r.revealed && on !== target.includes(p) ? 'miss' : ''].join(' ');
            return `<button class="pickable chip ${cls}" data-action="s-course-toggle" data-k="${esc(p)}" aria-pressed="${on}" ${r.revealed ? 'disabled' : ''}>${esc(p)}</button>`;
          }).join('')}</div></div>
      </article>
      ${r.revealed ? `<section id="verdict" class="verdict ${ok ? 'ok' : 'bad'}"><div class="verdict-title">${ok ? '✅ Good call.' : '❌ Not quite.'}</div>
          ${ok ? '' : `<div class="verdict-warn"><b>Answer:</b> ${esc(st.accept.map((a) => a.join(' + ')).join('  or  '))}</div>`}</section>
        <section class="explanation card"><p>${esc(st.why)}</p></section>
        <div class="row end"><button class="btn big-btn" data-action="s-course-next">${r.step + 1 < c.steps.length ? `On to ${esc(c.steps[r.step + 1].day)} ›` : 'Finish 🏁'}</button></div>`
      : `<div class="row end"><button class="btn big-btn" data-action="s-course-sign" ${r.sel.size ? '' : 'disabled'}>Sign the orders ✍️</button></div>`}`;
  }

  // ---------- routing ----------
  const handles = (rest: string[]) => rest[0] === 'fill' || rest[0] === 'course';

  function view(rest: string[]) {
    if (rest[0] === 'fill') return viewFill(isCat(rest[1]) ? rest[1] : 'bact');
    return rest[1] ? viewCourse(rest[1]) : viewCourses();
  }

  function afterRender() {
    if (pendingTop) window.scrollTo(0, 0);
    else if (course?.revealed) document.getElementById('verdict')?.scrollIntoView({ block: 'nearest' });
    pendingTop = false;
  }

  type Action = (el: HTMLElement) => void;
  const actions: Record<string, Action> = {
    's-cell': (el) => {
      const k = el.dataset.k;
      if (!fill || fill.checked || !k) return;
      fill.marks[k] = NEXT[fill.marks[k] ?? 'no'];
      host.render();
    },
    's-fill-check': () => checkFill(),
    's-fill-new': () => { if (fill) { fill = newFill(fill.cat); host.render(); } },
    's-fill-retry': () => { if (fill) { fill = newFill(fill.cat, fill.ids); host.render(); } },
    's-fill-drop': (el) => { if (fill && !fill.checked) { fill.ids = fill.ids.filter((id) => id !== el.dataset.id); host.render(); } },
    's-course': (el) => { if (el.dataset.id) startCourse(el.dataset.id); },
    's-course-toggle': (el) => {
      const k = el.dataset.k;
      if (!course || course.revealed || !k) return;
      if (course.sel.has(k)) course.sel.delete(k); else course.sel.add(k);
      host.render();
    },
    's-course-sign': () => signCourse(),
    's-course-next': () => nextCourse(),
  };

  function onChange(el: HTMLInputElement | HTMLSelectElement) {
    if (el.dataset.input === 's-fill-add' && fill && el.value && !fill.ids.includes(el.value)) {
      fill.ids.push(el.value);
      host.render();
    }
  }

  function onKey(e: KeyboardEvent, rest: string[]): boolean {
    if (rest[0] === 'course' && course && e.key === 'Enter') {
      e.preventDefault();
      if (course.revealed) nextCourse(); else signCourse();
      return true;
    }
    return false;
  }

  function cards() {
    const done = Object.keys(prog().courses ?? {}).length;
    return `<section class="card mode">
          <div class="mode-icon">🏥</div>
          <h2>Hospital course</h2>
          <p class="muted small">${COURSES.length} patients followed day by day. Cultures and susceptibilities come back, and you narrow, switch, add, or stop.${done ? ` You've tried <b>${done}</b>.` : ''}</p>
          <button class="btn" data-action="nav" data-hash="drugs/course">Pick a patient</button>
        </section>
        <section class="card mode">
          <div class="mode-icon">✏️</div>
          <h2>Fill the grid</h2>
          <p class="muted small">Get ${FILL_ROWS} drugs and a blank spectrum grid. Mark every bug each one covers (MRSA, Pseudomonas, anaerobes, atypicals, VRE…), then check it.</p>
          <button class="btn" data-action="nav" data-hash="drugs/fill/bact">Fill a grid</button>
        </section>`;
  }

  function reset() { fill = null; course = null; }

  return { view, handles, afterRender, actions, onChange, onKey, cards, reset };
}
