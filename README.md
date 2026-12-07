# Fun
A little place for me to test new fun ideas with Claude

Each app lives in its own folder. `index.html` at the root is a launcher page that links to them.
The web apps are written in TypeScript. `npm run build` compiles them into `dist/`, which is the folder that gets published.

| App | Folder | How it runs |
| --- | --- | --- |
| Shelf Prep | [`shelf-prep/`](shelf-prep/) | TypeScript web app, built into `dist/` and published to GitHub Pages |

Every app has its own README section or file explaining how to run it. A web app can be published with GitHub Pages. A script, bot or server can sit in its own folder with its own run instructions; it just won't be on Pages.

### Developing
You'll need [Node.js](https://nodejs.org) 22 or newer.
```
npm install        # once
npm run dev        # build, then serve at http://localhost:8000
npm run typecheck  # check types without building
```

### Publishing with GitHub Pages
1. On GitHub, go to repo **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Every push to `main` runs `.github/workflows/pages.yml`, which builds the site and publishes it.
3. The launcher is at `https://<your-username>.github.io/<repo-name>/`, and each app is at `…/<folder>/`, e.g. `…/shelf-prep/`.

All apps on Pages share one site, so they also share browser storage. Each app should save under its own key, the way Shelf Prep uses `shelfprep.v1`.

## Shelf Prep

Practice for the Internal Medicine shelf exam. It works on a PC and on an iPhone as an installable web app.

### Features
- **Rounds (the default screen)**: a game layer over the question bank, for when plain question blocks get hard to sit through.
  - **Shifts**: each question is a patient. A missed patient "bounces back" a few patients later with the choices reshuffled, until you get it right (after 2 bounces it moves to Readmissions).
  - **Confidence bets**: lock in each answer as Sure, Leaning, or Guessing. Being sure and right pays the most. Being sure and wrong costs a little XP and saves the question as a **blind spot** to drill later.
  - **XP and ranks** from MS3 to Department Chair, combo multipliers, a shelf-pace speed bonus, a daily streak and question goal, and 21 badges.
  - **Readmissions**: every question whose latest try was wrong, played as its own shift for bonus XP.
  - **Lightning pimp round**: 60 seconds of rapid-fire flashcard questions. Missed cards come due again in Flashcards.
  - **Turn a UWorld miss into a card**: write the takeaway in your own words; it becomes a flashcard in spaced review and lightning rounds.
  - **Shift report**: first-try accuracy and a "sign-out" list of the takeaways for everything you missed.
- **Bugs & Drugs (💊 tab)**: learn antimicrobials (antibacterials, antifungals, antivirals, and antiparasitics). It shares XP, rank, streak, and badges with Rounds.
  - **Spectrum Sprint**: "Does ceftriaxone cover Pseudomonas?" Yes or no, for 60 seconds. Combinations that are debatable are never asked.
  - **Pimp me**: 10-question sets generated from the drug data: name the drug from a clue, its mechanism, and "which one covers / doesn't cover...". Drugs you miss come up more often.
  - **Empiric Rx**: short clinical cases where you pick the drug, with an explanation. Cases you haven't gotten right come first.
  - **Drug Codex**: a card for every drug (mechanism, spectrum, uses, toxicities, pearls, buzzwords) with mastery stars and a "Quiz me" button.
  - **Spectrum Grid**: a coverage heatmap per drug class, with a quiz mode that hides the answers until you tap.
- **Body map**: tap an organ to study that system. Organs are colored by how well that system's questions are going.
- **Board-style questions**: clinical vignettes with five choices. Every choice has an explanation, plus a one-line takeaway.
  - **Tutor mode** shows the answer after each question.
  - **Timed mode** gives 90 seconds per question, like the shelf, with marking and a review at the end.
  - You can cross out choices and use keyboard shortcuts on a PC.
- **Flashcards with spaced repetition**: rate a card Again, Hard, Good or Easy, and it comes back sooner or later accordingly, Anki-style.
- **Progress**: accuracy by system and topic (first tries only, including Rounds), your weakest topics, and a "retry missed questions" option.
- **Library**: edit any question or card, add your own, and import flashcards from Anki or a spreadsheet.
  - **Flag**: mark anything that looks wrong so you can find it later.
  - **Backup**: export or import your progress.

### Content
`shelf-prep/content.ts` and `shelf-prep/cases.ts` hold the starter bank: 97 original questions and 102 flashcards across 9 systems (cardiology, pulmonology, GI, renal, endocrine, heme/onc, ID, rheumatology, neurology), including ambulatory topics like screening and prevention.

`shelf-prep/abx.ts` holds the Bugs & Drugs data: 75 antimicrobials (or drug groups) with coverage, and 65 empiric-therapy cases. It leaves out doses and local resistance patterns, so it is for studying, not prescribing.
- **Accuracy:** the starter bank was written by an AI for practice and can contain mistakes. It's not a substitute for vetted resources like UWorld or the NBME practice exams. Check anything surprising and flag it.
- **Your edits:** edits made in the app are stored separately, so the original stays available through "Restore original".

### Run locally
Run `npm run dev`, then open http://localhost:8000/shelf-prep/.

### On your iPhone
Open the Pages URL for `shelf-prep/` in **Safari**, tap **Share**, then **Add to Home Screen**.
