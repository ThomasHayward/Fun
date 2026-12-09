# Notes for Claude (and anyone editing this repo)

This repo holds small web apps. The main one is **Bugs & Drugs** in `shelf-prep/`, an antimicrobials study game used by two people who edit it by asking Claude for changes. Keep it easy for them to keep editing: small, readable changes, and plain-language explanations of what changed.

## How the app is built
- Plain TypeScript, no framework and no bundler. `npm run build` compiles to `dist/` and `main` deploys to GitHub Pages, so **a merge to `main` goes live**.
- Views return HTML strings. Clicks are handled through `data-action="..."` attributes, changes through `data-input="..."`, and screens through the URL hash (`#drugs/...`).
- `shelf-prep/app.ts` wires everything up. `drugs.ts` has the original games (Sprint, Pimp me, Empiric Rx, Codex, Grid). `trainer.ts` has the customizable Custom drill, Mechanism Map, Write the orders, and Tox Match. `rewards.ts` has XP, ranks, badges, and streaks. `store.ts` is saved progress (localStorage key `shelfprep.v1`, which must not change or everyone loses progress).
- Action names are prefixed by file: `d-` (drugs.ts), `t-` (trainer.ts), `r-` (rewards.ts).
- When you add a new compiled file, add it to `FILES` in `shelf-prep/sw.ts` and bump `CACHE`, or the offline app won't get it.

## Where the study content lives
All questions are generated from data, so adding data adds questions everywhere.

| What | File | Notes |
| --- | --- | --- |
| Drugs (mechanism, coverage, uses, toxicities, pearls, clues) | `shelf-prep/abx.ts`, `DRUGS` | `cov` is a space-separated list of coverage column keys from `COLUMNS`; `~key` means "sometimes" and is never quizzed. `skip` lists columns that are debatable for that drug. `clues` feed "Name that drug". `mg` stops drugs with the same mechanism from being wrong answers for each other. |
| Empiric cases | `shelf-prep/abx.ts`, `CASES` | The first choice is correct; choices are shuffled on screen. `drug` is the drug credited for mastery. |
| Where each drug acts | `shelf-prep/trainer-data.ts`, `SITES` and `MAPS` | Every map target needs at least one drug. Leave a drug out of `SITES` if it doesn't fit a target cleanly. |
| Signature toxicities | `shelf-prep/trainer-data.ts`, `TOX` | `drugs` can be the answer; `also` lists other drugs that cause it, which are never used as wrong answers. When in doubt, add a drug to `also`. |
| Write the orders | `shelf-prep/trainer-data.ts`, `REGIMENS` | `accept` lists every right answer as a set of palette labels (order doesn't matter, spelling must match). The palette needs at least 2 wrong options. |

## Accuracy rules
- This is for studying, not prescribing: no doses. Follow current major guidelines (IDSA, ATS, CDC, ACG) and say in `why` what the choice depends on.
- A question must have exactly one defensible answer, or list every defensible answer in `accept`. If a combination is debatable, leave it out of quizzing (`~key`, `skip`, or `also`).
- When adding a regimen, think about what a well-read student might reasonably pick, and either accept it or explain in `why` why it's wrong.

## Before you commit
1. `npm run typecheck`
2. `npm run check` builds and validates the content (unknown drug ids, map targets with no drugs, regimen answers not on the palette, repeated ids). The deploy runs it too and stops if it fails.
3. Try the change at http://localhost:8000/shelf-prep/ with `npm run dev`, on a phone-sized window as well as desktop.
