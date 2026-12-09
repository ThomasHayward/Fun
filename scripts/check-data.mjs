// Checks the study content for mistakes that would break a question: unknown drug ids, map targets
// that don't exist, regimens whose answer isn't on the palette, and so on.
// Run with `npm run check` (it builds first). The deploy runs it too, so a broken edit won't go live.
const dir = new URL('../dist/shelf-prep/', import.meta.url);
const { DRUGS, CASES, CATS, COLUMNS } = await import(new URL('abx.js', dir));
const { MAPS, SITES, TOX, REGIMENS } = await import(new URL('trainer-data.js', dir));

const problems = [];
const bad = (msg) => problems.push(msg);
const ids = new Set();
for (const d of DRUGS) {
  if (ids.has(d.id)) bad(`Drug id "${d.id}" is used twice.`);
  ids.add(d.id);
  for (const c of d.cats) if (!CATS.some((x) => x.id === c)) bad(`${d.id}: unknown category "${c}".`);
  for (const tok of [...(d.cov ?? '').split(/\s+/), ...(d.skip ?? '').split(/\s+/)].filter(Boolean)) {
    const k = tok.replace(/^~/, '');
    if (!d.cats.some((c) => COLUMNS[c]?.some((col) => col.key === k))) bad(`${d.id}: coverage column "${k}" isn't a column for its categories (check spelling).`);
  }
  if (!d.clues?.length) bad(`${d.id}: needs at least one clue.`);
}
const known = (id, where) => { if (!ids.has(id)) bad(`${where}: unknown drug id "${id}".`); };

const caseIds = new Set();
for (const c of CASES) {
  if (caseIds.has(c.id)) bad(`Case id "${c.id}" is used twice.`);
  caseIds.add(c.id);
  if (c.drug) known(c.drug, `case ${c.id}`);
  if (new Set(c.choices).size !== c.choices.length) bad(`case ${c.id}: repeated choice.`);
}

for (const [id, site] of Object.entries(SITES)) {
  known(id, 'SITES');
  if (!MAPS[site.map]) bad(`SITES.${id}: unknown map "${site.map}".`);
  else if (!MAPS[site.map].zones.some((z) => z.id === site.zone)) bad(`SITES.${id}: map "${site.map}" has no target "${site.zone}".`);
}
for (const [mapId, m] of Object.entries(MAPS)) {
  for (const z of m.zones) if (!Object.values(SITES).some((s) => s.map === mapId && s.zone === z.id)) bad(`Map ${mapId}: no drug acts at "${z.id}" (an empty target makes an unfair distractor).`);
}

const toxIds = new Set();
for (const t of TOX) {
  if (toxIds.has(t.id)) bad(`Toxicity id "${t.id}" is used twice.`);
  toxIds.add(t.id);
  if (!t.drugs.length) bad(`Toxicity ${t.id}: needs at least one drug.`);
  for (const d of t.drugs) known(d, `toxicity ${t.id}`);
  for (const d of t.also ?? []) { known(d, `toxicity ${t.id} (also)`); if (t.drugs.includes(d)) bad(`Toxicity ${t.id}: "${d}" is in both drugs and also.`); }
}

const regIds = new Set();
for (const r of REGIMENS) {
  if (regIds.has(r.id)) bad(`Regimen id "${r.id}" is used twice.`);
  regIds.add(r.id);
  if (new Set(r.palette).size !== r.palette.length) bad(`Regimen ${r.id}: repeated palette entry.`);
  if (!r.accept.length) bad(`Regimen ${r.id}: needs at least one accepted answer.`);
  for (const a of r.accept) {
    if (!a.length) bad(`Regimen ${r.id}: an accepted answer is empty.`);
    for (const x of a) if (!r.palette.includes(x)) bad(`Regimen ${r.id}: accepted "${x}" isn't on the palette (check spelling).`);
  }
  const used = new Set(r.accept.flat());
  if (r.palette.length - used.size < 2) bad(`Regimen ${r.id}: add at least 2 wrong options to the palette.`);
  if (!r.drugs.length) bad(`Regimen ${r.id}: list the drug ids it uses in "drugs".`);
  for (const d of r.drugs) known(d, `regimen ${r.id}`);
  if (r.drug) known(r.drug, `regimen ${r.id}`);
}

if (problems.length) {
  console.error(`Found ${problems.length} problem(s) in the study content:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Content OK: ${DRUGS.length} drugs, ${CASES.length} cases, ${REGIMENS.length} regimens, ${TOX.length} toxicities, ${Object.keys(SITES).length} map sites.`);
