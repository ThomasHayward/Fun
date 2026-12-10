// Content for the patient simulator (sim.ts). A simplified teaching model, not a pharmacology
// engine: drugs work by the coverage grid in abx.ts, then the rules here adjust for where the
// infection is, the bug, and the patient. Edit freely; `npm run check` validates every id.

export type Organ = 'brain' | 'lungs' | 'heart' | 'kidney' | 'bladder' | 'skin' | 'belly' | 'colon' | 'blood';

export interface SimSite {
  id: string;
  name: string;
  organ: Organ;
  orgs: string[]; // organisms that can cause it here (first one is the default)
  lethal: boolean; // can the patient die of it (any site can at severity 3 or 4)
  maxSeverity?: number; // 1 mild · 2 moderate · 3 sepsis · 4 septic shock
  source?: string; // source-control procedure offered in the cabinet
  sourceNeeded?: boolean; // drugs alone can't cure it (abscess, perforation)
  abscessOption?: boolean; // show an "abscess" toggle; when on, source control is needed
  drainCures?: boolean; // after source control the body can often finish the job alone
  duration: string; // usual length of treatment, shown in the debrief
}

export interface SimOrg {
  id: string;
  name: string;
  need?: string[]; // coverage columns (abx.ts) that must all be covered, e.g. ['gnr', 'anaer']
  drugs?: string[]; // instead of `need`: the drugs that reliably work
  partial?: string[]; // drugs that only partly work
  full?: string[]; // drugs that fully work even though the grid says "variable"
  weaker?: Record<string, number>; // drug id -> how well it works compared with the best (0 to 1)
  bestCombo?: string[]; // together these work fully, even if each alone is weaker
  minActive?: number; // needs at least this many active drugs at once (TB)
  slow?: boolean; // improves over weeks, so day 14 shows "getting better", not cured
  immune?: number; // the body clears it on its own this well (0 to 1), as with influenza
  clue: string; // early result, a couple of hours in (Gram stain, smear, imaging)
  result: string; // culture or test result at hour 48
  firstLine: string; // the usual first choice, for the debrief
}

export interface Penetration {
  drugs: string[];
  mult: number; // multiply the drug's effect by this
  sites?: string[]; // only at these sites
  notSites?: string[]; // everywhere except these sites
  minSeverity?: number; // only at this severity or worse
  why: string;
}

export const SITES: SimSite[] = [
  { id: 'mening', name: 'Meningitis', organ: 'brain', orgs: ['pneumo', 'nmen', 'listeria', 'hsv', 'crypto'], lethal: true, duration: 'About 10–14 days for pneumococcus, 7 for meningococcus, 21 for Listeria, 14–21 days of acyclovir for HSV, and months of antifungals for Cryptococcus.' },
  { id: 'pneu', name: 'Pneumonia', organ: 'lungs', orgs: ['pneumo', 'mssa', 'mrsa', 'pseud', 'legion', 'flu', 'asp', 'mtb'], lethal: true, duration: 'Usually 5–7 days once stable. TB takes 6 months; invasive aspergillosis at least 6–12 weeks.' },
  { id: 'pyelo', name: 'Pyelonephritis / urosepsis', organ: 'kidney', orgs: ['ecoli', 'esbl', 'pseud', 'efaecalis', 'cre'], lethal: true, duration: '7–14 days, depending on the drug and how fast they improve.' },
  { id: 'cyst', name: 'Cystitis', organ: 'bladder', orgs: ['ecoli', 'esbl', 'efaecalis'], lethal: false, maxSeverity: 1, duration: '3–5 days (nitrofurantoin 5, TMP-SMX 3, fosfomycin one dose).' },
  { id: 'skin', name: 'Cellulitis / abscess', organ: 'skin', orgs: ['gas', 'mssa', 'mrsa'], lethal: false, abscessOption: true, drainCures: true, source: 'Incision and drainage', duration: '5–10 days. A small drained abscess may need no antibiotics at all.' },
  { id: 'endo', name: 'Bacteremia / endocarditis', organ: 'heart', orgs: ['mssa', 'mrsa', 'viridans', 'efaecalis', 'vre', 'candida'], lethal: true, duration: 'At least 2 weeks for bacteremia, 4–6 weeks for endocarditis.' },
  { id: 'iai', name: 'Perforated appendix with abscess', organ: 'belly', orgs: ['mixed'], lethal: true, source: 'Surgery or drain', sourceNeeded: true, duration: 'About 4 days after good source control.' },
  { id: 'cdiff', name: 'C. difficile colitis', organ: 'colon', orgs: ['cdiff'], lethal: true, duration: '10 days.' },
  { id: 'malaria', name: 'Malaria', organ: 'blood', orgs: ['falc'], lethal: true, duration: '3 days of artemether-lumefantrine, or IV artesunate until they can take pills.' },
];

export const ORGS: SimOrg[] = [
  { id: 'pneumo', name: 'Streptococcus pneumoniae', need: ['strep'], clue: 'Gram stain: gram-positive diplococci.', result: 'S. pneumoniae, penicillin- and ceftriaxone-susceptible.', firstLine: 'Ceftriaxone (meningitis: plus vancomycin until susceptibilities, plus dexamethasone). Narrow to penicillin or amoxicillin once susceptible.' },
  { id: 'nmen', name: 'Neisseria meningitidis', drugs: ['pen', 'amp', 'ctx', 'cefep', 'mero'], clue: 'Gram stain: gram-negative diplococci. There is a purple, non-blanching rash.', result: 'N. meningitidis, penicillin-susceptible.', firstLine: 'Ceftriaxone, or penicillin G once susceptible. Close contacts get prophylaxis.' },
  { id: 'listeria', name: 'Listeria monocytogenes', drugs: ['amp', 'pen', 'mero', 'tmpsmx'], clue: 'Gram stain: gram-positive rods.', result: 'Listeria monocytogenes.', firstLine: 'Ampicillin, often with gentamicin. TMP-SMX if there is a severe penicillin allergy. Cephalosporins never cover Listeria.' },
  { id: 'hsv', name: 'Herpes simplex virus (encephalitis)', need: ['hsv'], clue: 'CSF: lymphocytes and red cells, normal glucose. MRI: temporal lobe changes.', result: 'CSF PCR positive for HSV-1.', firstLine: 'IV acyclovir, started as soon as HSV encephalitis is possible.' },
  { id: 'crypto', name: 'Cryptococcus neoformans', need: ['crypto'], bestCombo: ['ampho', 'flucyt'], weaker: { ampho: 0.8, fluc: 0.55, vori: 0.55 }, clue: 'India ink: encapsulated yeast. Opening pressure is high.', result: 'Cryptococcus neoformans. CSF cryptococcal antigen strongly positive.', firstLine: 'Amphotericin B plus flucytosine for induction, then fluconazole. Repeat lumbar punctures for high pressure.' },
  { id: 'mssa', name: 'Staphylococcus aureus (MSSA)', need: ['mssa'], weaker: { vanc: 0.75 }, clue: 'Gram stain: gram-positive cocci in clusters.', result: 'S. aureus, oxacillin-susceptible (MSSA).', firstLine: 'Cefazolin or nafcillin. Vancomycin does worse than these for MSSA.' },
  { id: 'mrsa', name: 'Staphylococcus aureus (MRSA)', need: ['mrsa'], clue: 'Gram stain: gram-positive cocci in clusters.', result: 'S. aureus, oxacillin-resistant (MRSA). Susceptible to vancomycin, daptomycin, linezolid, TMP-SMX, doxycycline.', firstLine: 'Vancomycin or daptomycin for bacteremia; vancomycin or linezolid for pneumonia; TMP-SMX or doxycycline for a mild skin infection.' },
  { id: 'gas', name: 'Streptococcus pyogenes (group A)', need: ['strep'], clue: 'No pus to culture. Spreading, sharply bordered redness.', result: 'Blood culture: Streptococcus pyogenes.', firstLine: 'Penicillin, cephalexin, or cefazolin.' },
  { id: 'viridans', name: 'Viridans streptococci', need: ['strep'], clue: 'Gram stain: gram-positive cocci in chains.', result: 'Streptococcus mitis (viridans group), penicillin-susceptible.', firstLine: 'Penicillin G or ceftriaxone.' },
  { id: 'efaecalis', name: 'Enterococcus faecalis', need: ['entero'], full: ['nitro'], clue: 'Gram stain: gram-positive cocci in pairs and short chains.', result: 'E. faecalis, ampicillin-susceptible.', firstLine: 'Ampicillin or amoxicillin (endocarditis: ampicillin plus ceftriaxone). Nitrofurantoin for cystitis. Cephalosporins never cover enterococci.' },
  { id: 'vre', name: 'Vancomycin-resistant Enterococcus faecium', need: ['vre'], clue: 'Gram stain: gram-positive cocci in pairs and chains.', result: 'E. faecium, resistant to vancomycin and ampicillin (VRE).', firstLine: 'Daptomycin (high dose) or linezolid.' },
  { id: 'ecoli', name: 'Escherichia coli', need: ['gnr'], full: ['nitro', 'tmpsmx'], clue: 'Gram stain: gram-negative rods.', result: 'E. coli, susceptible to ceftriaxone, ciprofloxacin, TMP-SMX, and nitrofurantoin.', firstLine: 'Ceftriaxone for pyelonephritis. Nitrofurantoin, TMP-SMX, or fosfomycin for cystitis.' },
  { id: 'esbl', name: 'ESBL-producing Klebsiella', need: ['esbl'], full: ['nitro'], clue: 'Gram stain: gram-negative rods.', result: 'Klebsiella pneumoniae, ESBL-producing. Resistant to ceftriaxone, cefepime, ciprofloxacin. Susceptible to carbapenems and nitrofurantoin.', firstLine: 'A carbapenem (meropenem or ertapenem). Nitrofurantoin or fosfomycin for cystitis.' },
  { id: 'pseud', name: 'Pseudomonas aeruginosa', need: ['pseud'], clue: 'Gram stain: gram-negative rods.', result: 'Pseudomonas aeruginosa, susceptible to cefepime, piperacillin-tazobactam, meropenem.', firstLine: 'Cefepime, piperacillin-tazobactam, or meropenem (by susceptibility).' },
  { id: 'cre', name: 'Carbapenem-resistant Klebsiella (KPC)', drugs: ['cazavi'], partial: ['polymyx', 'amino'], clue: 'Gram stain: gram-negative rods.', result: 'K. pneumoniae, KPC carbapenemase. Resistant to all β-lactams except ceftazidime-avibactam.', firstLine: 'Ceftazidime-avibactam (or meropenem-vaborbactam). Polymyxins are a toxic last resort.' },
  { id: 'legion', name: 'Legionella pneumophila', need: ['atyp'], clue: 'Gram stain: few organisms. Sodium is low.', result: 'Urine Legionella antigen positive.', firstLine: 'Azithromycin or levofloxacin. β-lactams don\'t work against atypicals.' },
  { id: 'flu', name: 'Influenza A', need: ['flu'], immune: 0.55, clue: 'Rapid influenza PCR is positive.', result: 'Influenza A confirmed. Bacterial cultures negative.', firstLine: 'Oseltamivir. Antibiotics don\'t treat a virus.' },
  { id: 'asp', name: 'Aspergillus fumigatus', need: ['asp'], clue: 'CT: nodules with a halo of ground glass. Serum galactomannan positive.', result: 'Bronchoscopy: Aspergillus fumigatus.', firstLine: 'Voriconazole (or isavuconazole).' },
  { id: 'mtb', name: 'Mycobacterium tuberculosis', need: ['mtb'], minActive: 3, slow: true, clue: 'Sputum AFB smear positive. Upper lobe cavity.', result: 'M. tuberculosis, susceptible to all first-line drugs.', firstLine: 'RIPE: rifampin, isoniazid, pyrazinamide, and ethambutol, then rifampin and isoniazid. 6 months in all.' },
  { id: 'mixed', name: 'E. coli + Bacteroides fragilis (mixed gut flora)', need: ['gnr', 'anaer'], clue: 'CT: a walled-off abscess next to the appendix.', result: 'Abscess fluid: E. coli and Bacteroides fragilis.', firstLine: 'Source control, plus ceftriaxone with metronidazole or piperacillin-tazobactam alone.' },
  { id: 'cdiff', name: 'Clostridioides difficile', need: ['cdiff'], clue: 'C. difficile toxin test positive.', result: 'C. difficile toxin positive.', firstLine: 'Oral vancomycin or fidaxomicin, and stop the antibiotic that caused it if possible.' },
  { id: 'candida', name: 'Candida albicans', need: ['calb'], weaker: { flucyt: 0.4 }, clue: 'Blood culture: yeast.', result: 'Candida albicans, fluconazole-susceptible.', firstLine: 'An echinocandin, then fluconazole once stable. Remove the central line and check the eyes.' },
  { id: 'falc', name: 'Plasmodium falciparum', need: ['falc'], clue: 'Thick smear: ring forms. Parasitemia 6%.', result: 'P. falciparum confirmed.', firstLine: 'Severe: IV artesunate. Uncomplicated: artemether-lumefantrine or atovaquone-proguanil. Chloroquine resistance is widespread.' },
];

const CNS_POOR = ['cefaz', 'piptazo', 'amc', 'erta', 'dapto', 'amino', 'clinda', 'macro', 'echino', 'itra', 'nitro', 'polymyx', 'vancpo', 'fidax'];

export const PENETRATION: Penetration[] = [
  { drugs: CNS_POOR, mult: 0, sites: ['mening'], why: 'doesn\'t reach the cerebrospinal fluid well enough to treat meningitis' },
  { drugs: ['dapto'], mult: 0, sites: ['pneu'], why: 'is inactivated by lung surfactant, so it never treats pneumonia' },
  { drugs: ['nitro'], mult: 0, notSites: ['cyst'], why: 'only reaches useful levels in the bladder, not the kidney, blood, or tissue' },
  { drugs: ['moxi'], mult: 0.5, sites: ['pyelo', 'cyst'], why: 'barely gets into urine, unlike ciprofloxacin and levofloxacin' },
  { drugs: ['echino'], mult: 0.3, sites: ['pyelo', 'cyst'], why: 'barely gets into urine' },
  { drugs: ['amino'], mult: 0.5, notSites: ['pyelo', 'cyst'], why: 'penetrates tissue poorly; used alone it\'s only reliable for urinary infections' },
  { drugs: ['doxy', 'clinda', 'macro'], mult: 0.5, sites: ['endo'], why: 'is bacteriostatic, so it isn\'t reliable for bacteremia or endocarditis' },
  { drugs: ['artlum', 'atovprog', 'chloro', 'meflo'], mult: 0.4, sites: ['malaria'], minSeverity: 3, why: 'is oral; severe malaria needs IV artesunate' },
  { drugs: ['vancpo', 'fidax'], mult: 0, notSites: ['cdiff'], why: 'stays in the gut and isn\'t absorbed' },
];

// Patient factors
export const PENICILLINS = ['pen', 'naf', 'amp', 'amc', 'piptazo'];
export const CEPHALOSPORINS = ['cefaz', 'ctx', 'ceftaz', 'cefep', 'ceftaro', 'cazavi'];
export const AVOID_PREGNANCY: Record<string, string> = {
  doxy: 'stains teeth and affects fetal bone', cipro: 'fluoroquinolones are avoided in pregnancy', levo: 'fluoroquinolones are avoided in pregnancy', moxi: 'fluoroquinolones are avoided in pregnancy',
  amino: 'can cause fetal hearing loss', tmpsmx: 'is a folate antagonist, avoided in the first trimester and near term', vori: 'is teratogenic', posa: 'is avoided in pregnancy',
  flucyt: 'is teratogenic', ganc: 'is teratogenic', prima: 'can cause hemolysis in a G6PD-deficient fetus',
};
export const WARFARIN_UP = ['tmpsmx', 'metro', 'fluc', 'vori', 'cipro', 'levo', 'moxi', 'macro'];
export const MYASTHENIA = ['amino', 'cipro', 'levo', 'moxi', 'macro', 'polymyx'];
export const HEPATOTOXIC_TB = ['inh', 'rif', 'pza'];
// Stacking drugs: past what an infection needs, each extra drug adds side effects and no benefit.
export const BETA_LACTAMS = ['pen', 'naf', 'amp', 'amc', 'piptazo', 'cefaz', 'ctx', 'ceftaz', 'cefep', 'ceftaro', 'cazavi', 'mero', 'erta'];
export const AZOLES = ['fluc', 'itra', 'vori', 'posa'];
export const HEPATOTOXIC = ['fluc', 'itra', 'vori', 'posa', 'amc', 'naf', 'terb', 'pi', 'efav', 'meflo'];
export const CDIFF_RISK = ['clinda', 'cipro', 'levo', 'moxi', 'ctx', 'cefep', 'ceftaz', 'piptazo', 'mero', 'erta', 'amc'];

/** Ready-made patients, for a quick start or a fixed scenario. */
export interface SimPreset { name: string; story: string; site: string; org: string; mystery?: boolean; age?: number; sev?: number; crcl?: number; liver?: number; qtc?: number; allergy?: 'none' | 'rash' | 'anaph'; pregnant?: boolean; ssri?: boolean; warfarin?: boolean; g6pd?: boolean; mg?: boolean; abscess?: boolean }

export const PRESETS: SimPreset[] = [
  { name: 'Confused 74-year-old', story: 'Fever, stiff neck, and confusion. CSF has neutrophils.', site: 'mening', org: 'listeria', mystery: true, age: 74, sev: 3 },
  { name: 'Ward pneumonia', story: 'Cough, fever, and a lobar infiltrate. No MRSA or Pseudomonas risk.', site: 'pneu', org: 'pneumo', mystery: true, age: 67, sev: 2 },
  { name: 'Urosepsis after a hospital stay', story: 'Flank pain and low blood pressure, recently on antibiotics.', site: 'pyelo', org: 'esbl', mystery: true, age: 58, sev: 3 },
  { name: 'Fever and a new murmur', story: 'Injects drugs. Four of four blood culture bottles are growing.', site: 'endo', org: 'mssa', mystery: true, age: 34, sev: 3 },
  { name: 'Thigh abscess', story: 'A 4-cm fluctuant, painful lump with surrounding redness.', site: 'skin', org: 'mrsa', abscess: true, age: 40, sev: 1 },
  { name: 'Perforated appendix', story: 'Five days of belly pain; CT shows an abscess.', site: 'iai', org: 'mixed', age: 45, sev: 3 },
  { name: 'Diarrhea on day 6 of cefepime', story: 'Seven watery stools today, white count 18,000.', site: 'cdiff', org: 'cdiff', age: 71, sev: 2 },
  { name: 'Back from West Africa', story: 'Fever and confusion a week after the trip. No malaria prophylaxis.', site: 'malaria', org: 'falc', age: 29, sev: 3 },
  { name: 'Headache in advanced HIV', story: 'CD4 count 25 and two weeks of worsening headache.', site: 'mening', org: 'crypto', age: 36, sev: 2 },
  { name: 'Dialysis patient with pneumonia', story: 'Ventilated, with kidney failure.', site: 'pneu', org: 'pseud', age: 80, sev: 3, crcl: 15 },
  { name: 'Pneumonia with a long QT', story: 'Diarrhea, confusion, and low sodium. QTc 490 on admission.', site: 'pneu', org: 'legion', age: 62, sev: 2, qtc: 490 },
  { name: 'VRE in someone on sertraline', story: 'Line infection while taking an SSRI for depression.', site: 'endo', org: 'vre', age: 55, sev: 2, ssri: true },
  { name: 'Bladder infection on warfarin', story: 'Burning and frequency. On warfarin for atrial fibrillation.', site: 'cyst', org: 'ecoli', age: 77, sev: 1, warfarin: true },
  { name: 'Cellulitis with penicillin anaphylaxis', story: 'Spreading redness on the shin. Throat swelled with amoxicillin years ago.', site: 'skin', org: 'gas', age: 50, sev: 1, allergy: 'anaph' },
  { name: 'Pregnant with pyelonephritis', story: '24 weeks pregnant, fever and flank pain.', site: 'pyelo', org: 'ecoli', age: 28, sev: 2, pregnant: true },
];
