# Notes for Claude (and anyone editing this repo)

This repo holds small web apps. The main one is **Bugs & Drugs** in `shelf-prep/`, an antimicrobials study game used by two people who edit it by asking Claude for changes. Keep it easy for them to keep editing: small, readable changes, and plain-language explanations of what changed.

## How the app is built
- Plain TypeScript, no framework and no bundler. `npm run build` compiles to `dist/` and `main` deploys to GitHub Pages, so **a merge to `main` goes live**.
- Views return HTML strings. Clicks are handled through `data-action="..."` attributes, changes through `data-input="..."`, and screens through the URL hash (`#drugs/...`).
- `shelf-prep/app.ts` wires everything up. `drugs.ts` has the original games (Sprint, Pimp me, Empiric Rx, Codex, Grid). `trainer.ts` has the customizable Custom drill, Mechanism Map, Write the orders, and Tox Match. `study.ts` has Fill the grid and Hospital course. `sim.ts` is the patient simulator. `rewards.ts` has XP, ranks, badges, and streaks. `store.ts` is saved progress (localStorage key `shelfprep.v1`, which must not change or everyone loses progress).
- Action names are prefixed by file: `d-` (drugs.ts), `t-` (trainer.ts), `s-` (study.ts), `s-sim-` (sim.ts), `r-` (rewards.ts).
- Feature files (trainer, study, sim) each export `handles(rest)`, `view`, `afterRender`, `actions`, `onKey`, `reset`, and are listed in `modules` in `app.ts`. A new mode can follow the same shape.
- When you add a new compiled file, add it to `FILES` in `shelf-prep/sw.ts`, or the offline app won't get it. The build stamps every link between the app's files with `?v=<build hash>` and renames `CACHE` to match, so each deploy reaches phones as one matching set; there's no version to bump by hand.

## Where the study content lives
All questions are generated from data, so adding data adds questions everywhere.

| What | File | Notes |
| --- | --- | --- |
| Drugs (mechanism, coverage, uses, toxicities, pearls, clues) | `shelf-prep/abx.ts`, `DRUGS` | `cov` is a space-separated list of coverage column keys from `COLUMNS`; `~key` means "sometimes" and is never quizzed. `skip` lists columns that are debatable for that drug. `clues` feed "Name that drug". `mg` stops drugs with the same mechanism from being wrong answers for each other. |
| Empiric cases | `shelf-prep/abx.ts`, `CASES` | The first choice is correct; choices are shuffled on screen. `drug` is the drug credited for mastery. |
| Where each drug acts | `shelf-prep/trainer-data.ts`, `SITES` and `MAPS` | Every map target needs at least one drug. Leave a drug out of `SITES` if it doesn't fit a target cleanly. |
| Signature toxicities | `shelf-prep/trainer-data.ts`, `TOX` | `drugs` can be the answer; `also` lists other drugs that cause it, which are never used as wrong answers. When in doubt, add a drug to `also`. |
| Write the orders | `shelf-prep/trainer-data.ts`, `REGIMENS` | `accept` lists every right answer as a set of palette labels (order doesn't matter, spelling must match). The palette needs at least 2 wrong options. |
| Hospital courses (day-by-day cases) | `shelf-prep/course-data.ts`, `COURSES` | Each step works like Write the orders: `update` and `labs` are the day's news, `accept` lists every right set of palette labels. Each step's palette needs at least 2 wrong options. |
| Patient simulator | `shelf-prep/sim-data.ts` | `SITES` are infections, `ORGS` are bugs (`need` = coverage columns from `abx.ts`, or `drugs` = an explicit list), `PENETRATION` adjusts a drug at a site (meningitis, lung, urine, endocarditis), and `PRESETS` are ready-made patients. Reaction rules (kidney injury, QT, serotonin syndrome, INR, G6PD, myasthenia, hepatitis, C. difficile) are in `simulate()` in `sim.ts`. |
| Fill the grid | nothing extra | Uses `cov` and `skip` from `DRUGS`. |

## Accuracy rules
- This is for studying, not prescribing: no doses. Follow current major guidelines (IDSA, ATS, CDC, ACG) and say in `why` what the choice depends on.
- A question must have exactly one defensible answer, or list every defensible answer in `accept`. If a combination is debatable, leave it out of quizzing (`~key`, `skip`, or `also`).
- When adding a regimen, think about what a well-read student might reasonably pick, and either accept it or explain in `why` why it's wrong.
- The simulator is a teaching model. Keep it deterministic (no dice), so the same patient and orders always play out the same way and one change shows its effect. When you change a rule, run a few scenarios (the right drug, a near miss, nothing) and check the outcome still makes sense.

## Before you commit
1. `npm run typecheck`
2. `npm run check` builds and validates the content (unknown drug ids, map targets with no drugs, regimen and course answers not on the palette, simulator organisms, sites and patients that don't line up, repeated ids). The deploy runs it too and stops if it fails.
3. Try the change at http://localhost:8000/shelf-prep/ with `npm run dev`, on a phone-sized window as well as desktop.
