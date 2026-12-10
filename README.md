# Fun
A little place for me to test new fun ideas with Claude

Each app lives in its own folder. `index.html` at the root is a launcher page that links to them.
The web apps are written in TypeScript. `npm run build` compiles them into `dist/`, which is the folder that gets published.

| App | Folder | How it runs |
| --- | --- | --- |
| Bugs & Drugs | [`shelf-prep/`](shelf-prep/) | TypeScript web app, built into `dist/` and published to GitHub Pages |

Every app has its own README section or file explaining how to run it. A web app can be published with GitHub Pages. A script, bot or server can sit in its own folder with its own run instructions; it just won't be on Pages.

### Developing
You'll need [Node.js](https://nodejs.org) 22 or newer.
```
npm install        # once
npm run dev        # build, then serve at http://localhost:8000
npm run typecheck  # check types without building
npm run check      # build, then validate the study content
```

### Publishing with GitHub Pages
1. On GitHub, go to repo **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Every push to `main` runs `.github/workflows/pages.yml`, which builds the site and publishes it.
3. The launcher is at `https://<your-username>.github.io/<repo-name>/`, and each app is at `…/<folder>/`, e.g. `…/shelf-prep/`.

All apps on Pages share one site, so they also share browser storage. Each app should save under its own key, the way Bugs & Drugs uses `shelfprep.v1`.

## Bugs & Drugs

Learn the antimicrobials (antibacterials, antifungals, antivirals, and antiparasitics) through quick games. It works on a PC and on an iPhone as an installable web app. It lives in `shelf-prep/` because it grew out of an earlier shelf-exam app; the folder name keeps existing links, home-screen icons, and saved progress working.

### Features
- **Play**
  - **Spectrum Sprint**: "Does ceftriaxone cover Pseudomonas?" Yes or no, for 60 seconds. Combinations that are debatable are never asked.
  - **Pimp me**: 10-question sets generated from the drug data: name the drug from a clue, its mechanism, and "which one covers / doesn't cover...". Drugs you miss come up more often, and a missed question comes back a few questions later.
  - **Empiric Rx**: short clinical cases where you pick the drug, with an explanation. Cases you haven't gotten right come first.
- **Drill** (Custom drill): set up your own block like a question bank or an EKG practice site.
  - Pick drug classes, any of 10 question types, the length (10, 20, 40, or endless), a timer per question, and tutor mode (explain after each) or exam mode (review at the end). Settings are remembered, and you can save them as presets.
  - Question types: name that drug, mechanism, where it acts (tap a cell diagram), which one covers, select all that cover, build a drug's spectrum, toxicity → drug, drug → toxicity, empiric cases, and write the orders.
  - The report shows your score by question type, every miss with its answer, and a button to drill just the drugs you missed.
- **Patient** (patient simulator): a patient in the middle of the screen. Pick the infection and organism (or a mystery bug that cultures reveal on Day 2), set age, severity, kidney and liver function, and QTc with sliders, and toggle a penicillin allergy, pregnancy, an SSRI, warfarin, G6PD deficiency, or myasthenia. Give drugs (and drainage or dexamethasone) from the cabinet, then watch minutes to two weeks play out: vitals, labs, the infected organ, and reactions such as anaphylaxis, kidney injury, a long QT, or serotonin syndrome. Change the orders whenever you pause, scrub back in time, and get a debrief of what worked and why. A simplified, deterministic teaching model; 15 ready-made patients.
- **Hospital course**: 10 patients followed day by day. Cultures and susceptibilities come back, and you narrow, switch, add, or stop.
- **Map** (Mechanism Map, from the Play screen): bacterial, fungal, and viral targets drawn as a diagram. Tap a target to see every drug that hits it, or quiz yourself by tapping where a drug acts.
- **Write the orders**: 30 ward and clinic scenarios where you tap drugs onto an order sheet to build the full regimen.
- **Tox Match**: pair 5 drugs with their signature toxicities, 3 boards against the clock.
- **Codex**: a card for every drug (mechanism, spectrum, uses, toxicities, pearls, buzzwords) with mastery stars (5 right in a row earns ★★★) and a "Quiz me" button.
- **Grid**: a coverage heatmap per drug class, with a quiz mode that hides the answers until you tap, and **Fill the grid**: get 5 drugs and a blank grid, mark what each covers, and check it.
- **Me**: XP ranks from MS3 to Antimicrobial Legend, 12 badges, a daily streak and answer goal, sound effects, and backup export/import.

### Content
`shelf-prep/abx.ts` holds 75 antimicrobials (or drug groups) with coverage, and 65 empiric-therapy cases. `shelf-prep/trainer-data.ts` holds where each drug acts, 38 signature toxicities, and 30 regimens. `shelf-prep/course-data.ts` holds the hospital courses, and `shelf-prep/sim-data.ts` the simulator's infections, organisms, and patients. Questions are generated from this data, so anything you add shows up in every game. [`CLAUDE.md`](CLAUDE.md) explains how to add content; ask Claude to "add a regimen for..." or "add a toxicity for...", then run `npm run check`.
- **Accuracy:** the content was written by an AI for study and can contain mistakes. Check anything surprising against a vetted resource.
- **Not for prescribing:** it leaves out doses, and local resistance patterns vary.

### Run locally
Run `npm run dev`, then open http://localhost:8000/shelf-prep/.

### On your iPhone
Open the Pages URL for `shelf-prep/` in **Safari**, tap **Share**, then **Add to Home Screen**.
