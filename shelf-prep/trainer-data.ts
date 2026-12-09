// Extra study data for the Trainer: where each drug acts (Mechanism Map), signature toxicities,
// and "write the orders" regimens. Drug ids refer to DRUGS in abx.ts.
// Written for study, not prescribing. `npm run check` validates the ids and answer lists after edits.

// ============================================================================
// Mechanism Map: one diagram per kind of organism, made of tappable target zones.
// x, y, w, h are in a coordinate space 360 wide; the diagram is as tall as its lowest zone.
export type MapId = 'bact' | 'fungal' | 'viral';

export interface Zone { id: string; label: string; sub: string; x: number; y: number; w: number; h: number }

export const MAPS: Record<MapId, { name: string; icon: string; blurb: string; zones: Zone[] }> = {
  bact: {
    name: 'Bacteria', icon: '🦠', blurb: 'A bacterium, with a mycobacterial wall inset at the bottom.',
    zones: [
      { id: 'pbp', label: 'Cell wall: PBPs', sub: 'Transpeptidase cross-linking of peptidoglycan', x: 14, y: 14, w: 160, h: 56 },
      { id: 'dala', label: 'Cell wall: D-Ala-D-Ala', sub: 'Peptidoglycan precursors', x: 186, y: 14, w: 160, h: 56 },
      { id: 'membrane', label: 'Cell membrane', sub: 'Depolarized or disrupted', x: 14, y: 80, w: 332, h: 40 },
      { id: '30s', label: '30S ribosome', sub: 'Protein synthesis', x: 24, y: 132, w: 98, h: 64 },
      { id: '50s', label: '50S ribosome', sub: 'Protein synthesis', x: 130, y: 132, w: 98, h: 64 },
      { id: 'rnapol', label: 'RNA polymerase', sub: 'Transcription', x: 236, y: 132, w: 100, h: 64 },
      { id: 'gyrase', label: 'DNA gyrase / topo IV', sub: 'DNA supercoiling', x: 24, y: 208, w: 150, h: 64 },
      { id: 'dnadmg', label: 'DNA damage', sub: 'Toxic radicals made inside the bug', x: 186, y: 208, w: 150, h: 64 },
      { id: 'folate', label: 'Folate synthesis', sub: 'PABA → DHF → THF', x: 24, y: 284, w: 312, h: 52 },
      { id: 'mycolic', label: 'Mycolic acid', sub: 'Mycobacterial wall lipids', x: 24, y: 362, w: 150, h: 60 },
      { id: 'arabino', label: 'Arabinogalactan', sub: 'Mycobacterial wall sugar layer', x: 186, y: 362, w: 150, h: 60 },
    ],
  },
  fungal: {
    name: 'Fungi', icon: '🍄', blurb: 'A fungal cell: wall, membrane, the ergosterol pathway, and the nucleus.',
    zones: [
      { id: 'glucan', label: 'Cell wall: β-glucan', sub: 'β-(1,3)-D-glucan synthase', x: 14, y: 14, w: 332, h: 60 },
      { id: 'ergobind', label: 'Membrane ergosterol', sub: 'Binds it and punches pores', x: 14, y: 84, w: 332, h: 60 },
      { id: 'squalene', label: 'Squalene epoxidase', sub: 'Squalene → lanosterol', x: 24, y: 160, w: 150, h: 76 },
      { id: 'ergosynth', label: '14α-demethylase', sub: 'Lanosterol → ergosterol (CYP51)', x: 186, y: 160, w: 150, h: 76 },
      { id: 'nucleic', label: 'DNA / RNA synthesis', sub: 'Converted to 5-FU inside the cell', x: 24, y: 256, w: 312, h: 76 },
    ],
  },
  viral: {
    name: 'Viruses', icon: '🧬', blurb: 'One generic life cycle: herpesviruses, HIV, hepatitis B and C, influenza, and SARS-CoV-2.',
    zones: [
      { id: 'endonuclease', label: 'Cap-dependent endonuclease', sub: 'Influenza "cap snatching"', x: 14, y: 14, w: 160, h: 64 },
      { id: 'rt', label: 'Reverse transcriptase', sub: 'HIV RT; HBV polymerase', x: 186, y: 14, w: 160, h: 64 },
      { id: 'integrase', label: 'Integrase', sub: 'Viral DNA into host DNA', x: 14, y: 90, w: 160, h: 64 },
      { id: 'viralpol', label: 'Viral DNA polymerase', sub: 'Herpesviruses (HSV, VZV, CMV)', x: 186, y: 90, w: 160, h: 64 },
      { id: 'rdrp', label: 'RNA-dependent RNA polymerase', sub: 'SARS-CoV-2; HCV NS5B', x: 14, y: 166, w: 160, h: 64 },
      { id: 'protease', label: 'Viral protease', sub: 'Cuts viral polyproteins', x: 186, y: 166, w: 160, h: 64 },
      { id: 'terminase', label: 'Terminase', sub: 'CMV DNA packaging', x: 14, y: 242, w: 160, h: 64 },
      { id: 'neuraminidase', label: 'Neuraminidase', sub: 'Influenza release from the cell', x: 186, y: 242, w: 160, h: 64 },
    ],
  },
};

/** Where each drug acts. Drugs missing here (mixed groups, unclear mechanism, antiparasitics) are never asked on the map. */
export const SITES: Record<string, { map: MapId; zone: string }> = {
  // β-lactams
  pen: { map: 'bact', zone: 'pbp' }, naf: { map: 'bact', zone: 'pbp' }, amp: { map: 'bact', zone: 'pbp' },
  amc: { map: 'bact', zone: 'pbp' }, piptazo: { map: 'bact', zone: 'pbp' }, cefaz: { map: 'bact', zone: 'pbp' },
  ctx: { map: 'bact', zone: 'pbp' }, ceftaz: { map: 'bact', zone: 'pbp' }, cefep: { map: 'bact', zone: 'pbp' },
  ceftaro: { map: 'bact', zone: 'pbp' }, cazavi: { map: 'bact', zone: 'pbp' }, mero: { map: 'bact', zone: 'pbp' },
  erta: { map: 'bact', zone: 'pbp' }, aztreo: { map: 'bact', zone: 'pbp' },
  // other cell wall and membrane
  vanc: { map: 'bact', zone: 'dala' }, vancpo: { map: 'bact', zone: 'dala' },
  dapto: { map: 'bact', zone: 'membrane' }, polymyx: { map: 'bact', zone: 'membrane' },
  // protein synthesis
  amino: { map: 'bact', zone: '30s' }, doxy: { map: 'bact', zone: '30s' },
  macro: { map: 'bact', zone: '50s' }, clinda: { map: 'bact', zone: '50s' }, linez: { map: 'bact', zone: '50s' },
  // nucleic acids and folate
  rif: { map: 'bact', zone: 'rnapol' }, fidax: { map: 'bact', zone: 'rnapol' },
  cipro: { map: 'bact', zone: 'gyrase' }, levo: { map: 'bact', zone: 'gyrase' }, moxi: { map: 'bact', zone: 'gyrase' },
  metro: { map: 'bact', zone: 'dnadmg' }, nitro: { map: 'bact', zone: 'dnadmg' },
  tmpsmx: { map: 'bact', zone: 'folate' }, dapsone: { map: 'bact', zone: 'folate' },
  // mycobacteria (pyrazinamide's mechanism is unsettled, so it isn't asked)
  inh: { map: 'bact', zone: 'mycolic' }, emb: { map: 'bact', zone: 'arabino' },
  // antifungals (the nystatin / clotrimazole card mixes two mechanisms, so it isn't asked)
  fluc: { map: 'fungal', zone: 'ergosynth' }, itra: { map: 'fungal', zone: 'ergosynth' },
  vori: { map: 'fungal', zone: 'ergosynth' }, posa: { map: 'fungal', zone: 'ergosynth' },
  terb: { map: 'fungal', zone: 'squalene' }, ampho: { map: 'fungal', zone: 'ergobind' },
  echino: { map: 'fungal', zone: 'glucan' }, flucyt: { map: 'fungal', zone: 'nucleic' },
  // antivirals (the HCV DAA card mixes three targets, so it isn't asked)
  acyc: { map: 'viral', zone: 'viralpol' }, ganc: { map: 'viral', zone: 'viralpol' },
  fosc: { map: 'viral', zone: 'viralpol' }, cidof: { map: 'viral', zone: 'viralpol' },
  leterm: { map: 'viral', zone: 'terminase' }, osel: { map: 'viral', zone: 'neuraminidase' },
  balox: { map: 'viral', zone: 'endonuclease' }, paxlovid: { map: 'viral', zone: 'protease' },
  remdes: { map: 'viral', zone: 'rdrp' }, pi: { map: 'viral', zone: 'protease' },
  tenof: { map: 'viral', zone: 'rt' }, ftc: { map: 'viral', zone: 'rt' }, abac: { map: 'viral', zone: 'rt' },
  efav: { map: 'viral', zone: 'rt' }, entec: { map: 'viral', zone: 'rt' }, insti: { map: 'viral', zone: 'integrase' },
};

// ============================================================================
// Signature toxicities. `drugs` are the drugs it's classically tested for: any of them can be the answer.
// `also` are drugs that can cause it too: they are never offered as wrong answers for it.
export interface ToxTag { id: string; label: string; drugs: string[]; also?: string[] }

const BETA_LACTAMS = ['pen', 'naf', 'amp', 'amc', 'piptazo', 'cefaz', 'ctx', 'ceftaz', 'cefep', 'ceftaro', 'cazavi', 'mero', 'erta', 'aztreo'];
const FQS = ['cipro', 'levo', 'moxi'];
const AZOLES = ['fluc', 'itra', 'vori', 'posa'];

export const TOX: ToxTag[] = [
  { id: 'redman', label: 'Flushing and itching when infused too fast (vancomycin infusion reaction)', drugs: ['vanc'] },
  { id: 'ototox', label: 'Ototoxicity: hearing loss and vestibular damage', drugs: ['amino'], also: ['vanc', 'macro', 'polymyx'] },
  { id: 'nmblock', label: 'Neuromuscular blockade; can worsen myasthenia gravis', drugs: ['amino'], also: [...FQS, 'macro', 'polymyx'] },
  { id: 'shakebake', label: 'Fever and rigors during infusion, with renal potassium and magnesium wasting', drugs: ['ampho'], also: ['fosc', 'cidof'] },
  { id: 'divalent', label: 'Low calcium and magnesium (chelates divalent cations), with seizures', drugs: ['fosc'], also: ['ampho', 'polymyx', 'pentam'] },
  { id: 'probenecid', label: 'Nephrotoxicity: given with probenecid and IV fluids', drugs: ['cidof'], also: ['fosc', 'ampho', 'tenof'] },
  { id: 'qt', label: 'QT prolongation', drugs: ['macro', ...FQS], also: [...AZOLES, 'chloro', 'meflo', 'pentam', 'artlum', 'efav', 'tmpsmx', 'metro', 'prima', 'pi', 'fosc'] },
  { id: 'tendon', label: 'Tendinopathy and Achilles tendon rupture', drugs: FQS },
  { id: 'disulfiram', label: 'Disulfiram-like reaction with alcohol', drugs: ['metro'] },
  { id: 'teeth', label: 'Tooth discoloration in young children and pill esophagitis', drugs: ['doxy'] },
  { id: 'chelation', label: 'Absorption blocked by antacids, calcium, and iron (chelation)', drugs: ['doxy', ...FQS, 'insti'] },
  { id: 'serotonin', label: 'Serotonin syndrome with SSRIs (weak MAO inhibitor)', drugs: ['linez'] },
  { id: 'cpk', label: 'CPK elevation and myopathy (hold statins)', drugs: ['dapto'] },
  { id: 'cdiff', label: 'The classic cause of C. difficile colitis', drugs: ['clinda'], also: [...BETA_LACTAMS, ...FQS, 'macro', 'tmpsmx'] },
  { id: 'hyperk', label: 'Hyperkalemia (blocks the ENaC sodium channel, like amiloride)', drugs: ['tmpsmx'], also: ['pentam'] },
  { id: 'g6pd', label: 'Hemolysis in G6PD deficiency', drugs: ['prima', 'dapsone'], also: ['tmpsmx', 'nitro', 'chloro', 'pyrsulf'] },
  { id: 'methemo', label: 'Methemoglobinemia', drugs: ['dapsone', 'prima'] },
  { id: 'hlab', label: 'Hypersensitivity predicted by HLA-B*57:01 testing', drugs: ['abac'] },
  { id: 'fanconi', label: 'Proximal tubule damage (Fanconi syndrome) and bone loss', drugs: ['tenof'], also: ['cidof'] },
  { id: 'hbvflare', label: 'Hepatitis B flare when the drug is stopped', drugs: ['tenof', 'ftc', 'entec'] },
  { id: 'hbvreact', label: 'Hepatitis B reactivation when treating hepatitis C', drugs: ['daa'] },
  { id: 'vision', label: 'Transient visual disturbances and visual hallucinations', drugs: ['vori'] },
  { id: 'optic', label: 'Optic neuritis with red-green color blindness', drugs: ['emb'], also: ['linez'] },
  { id: 'orange', label: 'Orange-red urine, tears, and sweat', drugs: ['rif'] },
  { id: 'b6', label: 'Peripheral neuropathy prevented by pyridoxine (vitamin B6)', drugs: ['inh'] },
  { id: 'urate', label: 'Hyperuricemia and gout flares', drugs: ['pza'], also: ['emb'] },
  { id: 'crystal', label: 'Crystal nephropathy with IV dosing (hydrate well)', drugs: ['acyc'], also: ['pyrsulf', 'pi', 'tmpsmx'] },
  { id: 'marrow', label: 'Bone marrow suppression, especially neutropenia', drugs: ['ganc'], also: ['tmpsmx', 'linez', 'flucyt', 'pyrsulf', 'dapsone', 'cidof', 'piptazo', 'naf', 'ampho', 'prima'] },
  { id: 'neuropsych', label: 'Vivid dreams and neuropsychiatric effects', drugs: ['efav', 'meflo'], also: ['insti', 'chloro', ...FQS, 'osel'] },
  { id: 'cyp3a4', label: 'Many drug interactions from strong CYP3A4 inhibition (ritonavir)', drugs: ['pi', 'paxlovid'], also: [...AZOLES, 'macro', 'efav', 'insti'] },
  { id: 'retina', label: 'Retinopathy with long-term use', drugs: ['chloro'] },
  { id: 'glucose', label: 'Hypoglycemia and pancreatitis', drugs: ['pentam'], also: [...FQS] },
  { id: 'seizure', label: 'Seizures (classically imipenem, especially in kidney failure)', drugs: ['mero'], also: ['cefep', 'pen', 'fosc', ...FQS, 'metro', 'inh'] },
  { id: 'biliary', label: 'Biliary sludge; precipitates with IV calcium in neonates', drugs: ['ctx'] },
  { id: 'monorash', label: 'Rash when given during infectious mononucleosis', drugs: ['amp'], also: ['amc'] },
  { id: 'jh', label: 'Jarisch-Herxheimer reaction when treating syphilis', drugs: ['pen'], also: ['doxy', 'ctx', 'amp', 'amc'] },
  { id: 'lung', label: 'Pulmonary toxicity: acute pneumonitis or chronic fibrosis with long use', drugs: ['nitro'], also: ['dapto'] },
  { id: 'delayedhemolysis', label: 'Delayed hemolysis 1 to 3 weeks after treatment', drugs: ['artesun'], also: ['artlum'] },
];

// ============================================================================
// "Write the orders": tap drugs from a palette to build the regimen. Any set in `accept` is right
// (order doesn't matter). `drug` is the drug credited for mastery. Labels must match the palette exactly.
export interface Regimen {
  id: string;
  title: string;
  stem: string;
  palette: string[];
  accept: string[][];
  why: string;
  drug?: string;
  drugs: string[]; // every drug id involved, so a custom drill can include it when any of them is in scope
}

export const REGIMENS: Regimen[] = [
  {
    id: 'reg-mening-young', title: 'Bacterial meningitis, age 30', drug: 'ctx', drugs: ['vanc', 'ctx'],
    stem: 'A 30-year-old with no medical history has fever, neck stiffness, and a CSF with neutrophils and low glucose. Write the empiric orders.',
    palette: ['Vancomycin', 'Ceftriaxone', 'Dexamethasone', 'Ampicillin', 'Acyclovir', 'Metronidazole', 'Gentamicin'],
    accept: [['Vancomycin', 'Ceftriaxone', 'Dexamethasone']],
    why: 'Ceftriaxone for pneumococcus and meningococcus, vancomycin for resistant pneumococcus, and dexamethasone with or just before the first dose. Ampicillin (Listeria) is only added over 50, in pregnancy, or when immunocompromised.',
  },
  {
    id: 'reg-mening-old', title: 'Bacterial meningitis, age 72', drug: 'amp', drugs: ['vanc', 'ctx', 'amp'],
    stem: 'A 72-year-old has fever, confusion, and a stiff neck. CSF shows neutrophilic pleocytosis. Write the empiric orders.',
    palette: ['Vancomycin', 'Ceftriaxone', 'Ampicillin', 'Dexamethasone', 'Cefepime', 'Metronidazole', 'Acyclovir'],
    accept: [['Vancomycin', 'Ceftriaxone', 'Ampicillin', 'Dexamethasone']],
    why: 'Over 50 adds ampicillin for Listeria, which no cephalosporin covers. Vancomycin, ceftriaxone, and dexamethasone stay.',
  },
  {
    id: 'reg-cap-out-healthy', title: 'Outpatient CAP, healthy', drug: 'amp', drugs: ['amp', 'doxy'],
    stem: 'A healthy 28-year-old with no recent antibiotics has community-acquired pneumonia and is well enough to go home. Pick one drug.',
    palette: ['Amoxicillin', 'Doxycycline', 'Levofloxacin', 'Ceftriaxone', 'Vancomycin', 'Clindamycin'],
    accept: [['Amoxicillin'], ['Doxycycline']],
    why: 'Healthy outpatients: high-dose amoxicillin or doxycycline (a macrolide only where pneumococcal resistance is under 25%). Fluoroquinolones are saved for patients with comorbidities.',
  },
  {
    id: 'reg-cap-out-comorb', title: 'Outpatient CAP with comorbidities', drug: 'amc', drugs: ['amc', 'macro', 'doxy', 'levo'],
    stem: 'A 66-year-old with COPD and diabetes has community-acquired pneumonia and can be treated at home. Write the orders.',
    palette: ['Amoxicillin-clavulanate', 'Azithromycin', 'Doxycycline', 'Levofloxacin', 'Ciprofloxacin', 'Vancomycin', 'Cefazolin'],
    accept: [['Amoxicillin-clavulanate', 'Azithromycin'], ['Amoxicillin-clavulanate', 'Doxycycline'], ['Levofloxacin']],
    why: 'With comorbidities: a β-lactam (amoxicillin-clavulanate) plus a macrolide or doxycycline, or a respiratory fluoroquinolone alone. Ciprofloxacin covers pneumococcus poorly.',
  },
  {
    id: 'reg-cap-ward', title: 'Inpatient CAP, ward', drug: 'ctx', drugs: ['ctx', 'macro', 'doxy', 'levo'],
    stem: 'A 58-year-old is admitted to the ward with community-acquired pneumonia. No MRSA or Pseudomonas risk factors. Write the orders.',
    palette: ['Ceftriaxone', 'Azithromycin', 'Doxycycline', 'Levofloxacin', 'Vancomycin', 'Piperacillin-tazobactam', 'Ciprofloxacin'],
    accept: [['Ceftriaxone', 'Azithromycin'], ['Ceftriaxone', 'Doxycycline'], ['Levofloxacin']],
    why: 'Non-ICU inpatient CAP: a β-lactam plus a macrolide (or doxycycline), or a respiratory fluoroquinolone alone. Vancomycin and piperacillin-tazobactam need risk factors.',
  },
  {
    id: 'reg-cap-icu', title: 'Severe CAP in the ICU', drug: 'ctx', drugs: ['ctx', 'macro', 'levo'],
    stem: 'A 61-year-old with community-acquired pneumonia needs vasopressors in the ICU. No MRSA or Pseudomonas risk factors. Write the orders.',
    palette: ['Ceftriaxone', 'Azithromycin', 'Levofloxacin', 'Doxycycline', 'Vancomycin', 'Piperacillin-tazobactam', 'Amoxicillin'],
    accept: [['Ceftriaxone', 'Azithromycin'], ['Ceftriaxone', 'Levofloxacin']],
    why: 'Severe CAP: a β-lactam plus either a macrolide or a respiratory fluoroquinolone. A fluoroquinolone alone is not enough in the ICU, and doxycycline is not a preferred partner here.',
  },
  {
    id: 'reg-vap', title: 'Ventilator-associated pneumonia', drug: 'piptazo', drugs: ['vanc', 'linez', 'piptazo', 'cefep', 'mero'],
    stem: 'A 70-year-old ventilated for 6 days has a new infiltrate and fever. The ICU has a high MRSA rate, and most of its Pseudomonas is susceptible. Write the orders.',
    palette: ['Vancomycin', 'Linezolid', 'Piperacillin-tazobactam', 'Cefepime', 'Meropenem', 'Ceftriaxone', 'Azithromycin', 'Ertapenem'],
    accept: [
      ['Vancomycin', 'Piperacillin-tazobactam'], ['Vancomycin', 'Cefepime'], ['Vancomycin', 'Meropenem'],
      ['Linezolid', 'Piperacillin-tazobactam'], ['Linezolid', 'Cefepime'], ['Linezolid', 'Meropenem'],
    ],
    why: 'One MRSA drug (vancomycin or linezolid) plus one antipseudomonal β-lactam. Ceftriaxone and ertapenem miss Pseudomonas. A second antipseudomonal drug from another class is added only when resistance is common (over 10% of gram-negative isolates) or the patient is in shock.',
  },
  {
    id: 'reg-neutropenic', title: 'Neutropenic fever, stable', drug: 'cefep', drugs: ['cefep', 'piptazo', 'mero'],
    stem: 'Ten days after chemotherapy, a patient has a temperature of 38.6 °C and an ANC of 200. Blood pressure is normal, the port site is clean, and there is no pneumonia or skin infection. Pick one drug.',
    palette: ['Cefepime', 'Piperacillin-tazobactam', 'Meropenem', 'Vancomycin', 'Ceftriaxone', 'Fluconazole'],
    accept: [['Cefepime'], ['Piperacillin-tazobactam'], ['Meropenem']],
    why: 'Monotherapy with an antipseudomonal β-lactam. Vancomycin is added only for instability, a line or skin infection, pneumonia, or known MRSA. Ceftriaxone misses Pseudomonas.',
  },
  {
    id: 'reg-neutropenic-shock', title: 'Neutropenic fever with hypotension', drug: 'vanc', drugs: ['vanc', 'cefep', 'piptazo', 'mero'],
    stem: 'A neutropenic patient after chemotherapy has a fever and a blood pressure of 82/50 despite fluids. Write the orders.',
    palette: ['Vancomycin', 'Cefepime', 'Piperacillin-tazobactam', 'Meropenem', 'Ceftriaxone', 'Fluconazole', 'Clindamycin'],
    accept: [['Vancomycin', 'Cefepime'], ['Vancomycin', 'Piperacillin-tazobactam'], ['Vancomycin', 'Meropenem']],
    why: 'Hemodynamic instability is an indication to add vancomycin to the antipseudomonal β-lactam (many centers broaden to a carbapenem).',
  },
  {
    id: 'reg-iai', title: 'Community intra-abdominal infection', drug: 'metro', drugs: ['ctx', 'cipro', 'metro', 'erta'],
    stem: 'A 34-year-old has perforated appendicitis with a small abscess that was drained. Not septic. Write the orders.',
    palette: ['Ceftriaxone', 'Metronidazole', 'Ciprofloxacin', 'Ertapenem', 'Vancomycin', 'Cefazolin', 'Azithromycin'],
    accept: [['Ceftriaxone', 'Metronidazole'], ['Ciprofloxacin', 'Metronidazole'], ['Ertapenem']],
    why: 'Cover enteric gram-negatives and anaerobes: ceftriaxone or ciprofloxacin plus metronidazole, or ertapenem alone. Ceftriaxone alone misses B. fragilis.',
  },
  {
    id: 'reg-cystitis', title: 'Uncomplicated cystitis', drug: 'nitro', drugs: ['nitro', 'tmpsmx'],
    stem: 'A healthy, non-pregnant 24-year-old woman has 2 days of dysuria and frequency, no fever or flank pain. Pick one drug.',
    palette: ['Nitrofurantoin', 'TMP-SMX', 'Fosfomycin', 'Ciprofloxacin', 'Ceftriaxone', 'Amoxicillin'],
    accept: [['Nitrofurantoin'], ['TMP-SMX'], ['Fosfomycin']],
    why: 'First-line: nitrofurantoin, TMP-SMX (if local resistance is under 20%), or single-dose fosfomycin. Fluoroquinolones are saved for more serious infections.',
  },
  {
    id: 'reg-pyelo', title: 'Pyelonephritis, outpatient', drug: 'cipro', drugs: ['cipro', 'levo'],
    stem: 'A 30-year-old has fever, flank pain, and pyuria but is eating and drinking and can go home. Pick one drug.',
    palette: ['Ciprofloxacin', 'Levofloxacin', 'Nitrofurantoin', 'Fosfomycin', 'Amoxicillin', 'Cefazolin'],
    accept: [['Ciprofloxacin'], ['Levofloxacin']],
    why: 'An oral fluoroquinolone (often after one dose of IV ceftriaxone). Nitrofurantoin and fosfomycin don\'t reach the kidney.',
  },
  {
    id: 'reg-gc', title: 'Urethritis', drug: 'ctx', drugs: ['ctx', 'doxy'],
    stem: 'A 22-year-old man has purulent urethral discharge. Gram stain shows gram-negative diplococci; chlamydia testing is pending. Write the orders.',
    palette: ['Ceftriaxone', 'Doxycycline', 'Azithromycin', 'Ciprofloxacin', 'Penicillin G', 'Metronidazole'],
    accept: [['Ceftriaxone', 'Doxycycline']],
    why: 'Ceftriaxone IM for gonorrhea, plus doxycycline for 7 days because chlamydia hasn\'t been excluded. Azithromycin is the alternative in pregnancy.',
  },
  {
    id: 'reg-pid', title: 'PID, outpatient', drug: 'ctx', drugs: ['ctx', 'doxy', 'metro'],
    stem: 'A 21-year-old has lower abdominal pain, cervical motion tenderness, and adnexal tenderness. She is well enough for outpatient treatment. Write the orders.',
    palette: ['Ceftriaxone', 'Doxycycline', 'Metronidazole', 'Azithromycin', 'Ciprofloxacin', 'Fluconazole'],
    accept: [['Ceftriaxone', 'Doxycycline', 'Metronidazole']],
    why: 'Ceftriaxone IM once, plus 14 days of doxycycline and metronidazole (the metronidazole covers anaerobes and BV).',
  },
  {
    id: 'reg-tb', title: 'Active pulmonary TB', drug: 'rif', drugs: ['rif', 'inh', 'pza', 'emb'],
    stem: 'A 45-year-old has cough, night sweats, a cavitary upper-lobe lesion, and AFB-positive sputum. No resistance is known yet. Write the initial orders.',
    palette: ['Rifampin', 'Isoniazid', 'Pyrazinamide', 'Ethambutol', 'Pyridoxine (B6)', 'Levofloxacin', 'Azithromycin', 'Linezolid'],
    accept: [['Rifampin', 'Isoniazid', 'Pyrazinamide', 'Ethambutol', 'Pyridoxine (B6)'], ['Rifampin', 'Isoniazid', 'Pyrazinamide', 'Ethambutol']],
    why: 'RIPE for 2 months, then rifampin and isoniazid for 4 more. Pyridoxine with isoniazid prevents neuropathy (counted right with or without it here).',
  },
  {
    id: 'reg-necfasc', title: 'Necrotizing fasciitis', drug: 'clinda', drugs: ['vanc', 'piptazo', 'mero', 'clinda'],
    stem: 'A 52-year-old with diabetes has rapidly spreading thigh pain out of proportion to exam, with crepitus. Surgery is called. Write the antibiotic orders.',
    palette: ['Vancomycin', 'Piperacillin-tazobactam', 'Meropenem', 'Clindamycin', 'Ceftriaxone', 'Cefazolin', 'Doxycycline'],
    accept: [['Vancomycin', 'Piperacillin-tazobactam', 'Clindamycin'], ['Vancomycin', 'Meropenem', 'Clindamycin']],
    why: 'Broad coverage (vancomycin plus piperacillin-tazobactam or a carbapenem) plus clindamycin to shut down toxin production. Surgery is the main treatment.',
  },
  {
    id: 'reg-efaecalis', title: 'E. faecalis endocarditis', drug: 'amp', drugs: ['amp', 'ctx', 'amino'],
    stem: 'A 74-year-old with chronic kidney disease has native mitral valve endocarditis with ampicillin-susceptible Enterococcus faecalis. Write the orders.',
    palette: ['Ampicillin', 'Ceftriaxone', 'Gentamicin', 'Vancomycin', 'Cefazolin', 'Daptomycin'],
    accept: [['Ampicillin', 'Ceftriaxone']],
    why: 'Double β-lactam (ampicillin plus ceftriaxone) is synergistic and avoids the kidney toxicity of gentamicin, which matters with CKD. Cephalosporins alone never cover enterococcus.',
  },
  {
    id: 'reg-mssa', title: 'MSSA bacteremia', drug: 'cefaz', drugs: ['cefaz', 'naf'],
    stem: 'Blood cultures from a 60-year-old grow methicillin-susceptible S. aureus. She is on empiric vancomycin and has no allergies. Pick the definitive drug.',
    palette: ['Cefazolin', 'Nafcillin', 'Vancomycin', 'Ceftriaxone', 'Daptomycin', 'Linezolid'],
    accept: [['Cefazolin'], ['Nafcillin']],
    why: 'For MSSA, cefazolin or an antistaphylococcal penicillin beats vancomycin. Switch as soon as susceptibility returns.',
  },
  {
    id: 'reg-pjp', title: 'Severe PJP', drug: 'tmpsmx', drugs: ['tmpsmx'],
    stem: 'A man with HIV (CD4 60) has dyspnea, bilateral interstitial infiltrates, and a PaO₂ of 62 mm Hg on room air. No sulfa allergy. Write the orders.',
    palette: ['TMP-SMX', 'Prednisone', 'Pentamidine', 'Atovaquone', 'Clindamycin', 'Primaquine', 'Fluconazole'],
    accept: [['TMP-SMX', 'Prednisone']],
    why: 'TMP-SMX, plus steroids because the PaO₂ is under 70 (or the A-a gradient is 35 or more). Clindamycin plus primaquine is the alternative for sulfa allergy.',
  },
  {
    id: 'reg-hiv-ppx', title: 'HIV, CD4 45, starting ART', drug: 'tmpsmx', drugs: ['tmpsmx'],
    stem: 'A patient newly diagnosed with HIV has a CD4 count of 45 and a positive Toxoplasma IgG. ART starts today. Which prophylaxis?',
    palette: ['TMP-SMX', 'Azithromycin', 'Fluconazole', 'Valganciclovir', 'Pyrimethamine', 'Acyclovir'],
    accept: [['TMP-SMX']],
    why: 'Daily TMP-SMX covers both PJP (CD4 under 200) and Toxoplasma (CD4 under 100 with positive IgG). MAC prophylaxis with azithromycin isn\'t needed when ART starts right away.',
  },
  {
    id: 'reg-hpylori', title: 'H. pylori, first treatment', drug: 'metro', drugs: ['metro', 'doxy'],
    stem: 'A 45-year-old has a duodenal ulcer and a positive H. pylori stool antigen. No prior treatment or penicillin allergy; clarithromycin susceptibility is unknown. Write the orders.',
    palette: ['PPI', 'Bismuth', 'Tetracycline', 'Metronidazole', 'Clarithromycin', 'Amoxicillin', 'Levofloxacin'],
    accept: [['PPI', 'Bismuth', 'Tetracycline', 'Metronidazole']],
    why: 'Bismuth quadruple therapy (PPI, bismuth, tetracycline, metronidazole) for 14 days is preferred. Clarithromycin triple therapy is only for proven susceptibility.',
  },
  {
    id: 'reg-cdiff', title: 'C. difficile, first episode', drug: 'fidax', drugs: ['fidax', 'vancpo'],
    stem: 'A 66-year-old has 7 watery stools a day after antibiotics and a positive C. difficile test. WBC 12,000, creatinine normal. Pick one drug.',
    palette: ['Fidaxomicin', 'Oral vancomycin', 'IV vancomycin', 'Metronidazole', 'Loperamide', 'Ciprofloxacin'],
    accept: [['Fidaxomicin'], ['Oral vancomycin']],
    why: 'Fidaxomicin (fewer recurrences) or oral vancomycin. IV vancomycin doesn\'t reach the colon, and antimotility drugs are avoided.',
  },
  {
    id: 'reg-cdiff-fulminant', title: 'Fulminant C. difficile', drug: 'vancpo', drugs: ['vancpo', 'metro'],
    stem: 'A patient with C. difficile is hypotensive with an ileus and a distended abdomen. Write the antibiotic orders.',
    palette: ['Oral vancomycin', 'IV metronidazole', 'IV vancomycin', 'Fidaxomicin', 'Piperacillin-tazobactam', 'Ciprofloxacin'],
    accept: [['Oral vancomycin', 'IV metronidazole']],
    why: 'High-dose oral vancomycin (rectal too if there\'s an ileus) plus IV metronidazole, and a surgery consult.',
  },
  {
    id: 'reg-crypto', title: 'Cryptococcal meningitis', drug: 'ampho', drugs: ['ampho', 'flucyt', 'fluc'],
    stem: 'A patient with AIDS has headache and a positive CSF cryptococcal antigen with a high opening pressure. Write the induction orders.',
    palette: ['Amphotericin B', 'Flucytosine', 'Fluconazole', 'Voriconazole', 'Micafungin', 'Ceftriaxone'],
    accept: [['Amphotericin B', 'Flucytosine']],
    why: 'Induction: liposomal amphotericin B plus flucytosine, with serial lumbar punctures for the pressure. Fluconazole comes later for consolidation. Echinocandins don\'t cover Cryptococcus.',
  },
  {
    id: 'reg-falc', title: 'Uncomplicated falciparum malaria', drug: 'artlum', drugs: ['artlum', 'atovprog'],
    stem: 'A traveler back from Nigeria has 1% P. falciparum parasitemia, is alert, and can take pills. Pick one drug.',
    palette: ['Artemether-lumefantrine', 'Atovaquone-proguanil', 'Chloroquine', 'Primaquine', 'IV artesunate', 'Doxycycline'],
    accept: [['Artemether-lumefantrine'], ['Atovaquone-proguanil']],
    why: 'Uncomplicated chloroquine-resistant falciparum: artemether-lumefantrine or atovaquone-proguanil. IV artesunate is for severe malaria.',
  },
  {
    id: 'reg-vivax', title: 'P. vivax malaria', drug: 'prima', drugs: ['chloro', 'prima', 'artlum'],
    stem: 'A traveler from Honduras (chloroquine-sensitive area) has P. vivax malaria. G6PD activity is normal. Write the orders.',
    palette: ['Chloroquine', 'Primaquine', 'Artemether-lumefantrine', 'Mefloquine', 'Doxycycline', 'IV artesunate'],
    accept: [['Chloroquine', 'Primaquine'], ['Artemether-lumefantrine', 'Primaquine']],
    why: 'Treat the blood stage (chloroquine where it still works, or an artemisinin combination), then primaquine (or tafenoquine) for the liver hypnozoites once G6PD is normal.',
  },
  {
    id: 'reg-neurosyph', title: 'Neurosyphilis', drug: 'pen', drugs: ['pen'],
    stem: 'A patient has a reactive RPR, a positive CSF VDRL, and new vision changes. No penicillin allergy. Pick the drug.',
    palette: ['IV aqueous penicillin G', 'IM benzathine penicillin G', 'Doxycycline', 'Ceftriaxone', 'Azithromycin'],
    accept: [['IV aqueous penicillin G']],
    why: 'Neurosyphilis and ocular syphilis need IV aqueous penicillin G for 10 to 14 days. Benzathine doesn\'t reach the CSF.',
  },
  {
    id: 'reg-catbite', title: 'Cat bite', drug: 'amc', drugs: ['amc'],
    stem: 'A 30-year-old was bitten on the hand by a cat this morning. The wound is cleaned. Pick the prophylactic antibiotic.',
    palette: ['Amoxicillin-clavulanate', 'Cephalexin', 'Clindamycin', 'Azithromycin', 'Doxycycline', 'Metronidazole'],
    accept: [['Amoxicillin-clavulanate']],
    why: 'Amoxicillin-clavulanate covers Pasteurella, staph, strep, and anaerobes. Cephalexin, clindamycin, and metronidazole all miss Pasteurella.',
  },
  {
    id: 'reg-abscess', title: 'Skin abscess after drainage', drug: 'tmpsmx', drugs: ['tmpsmx', 'doxy'],
    stem: 'A 25-year-old has a 4-cm abscess with surrounding cellulitis, drained in clinic. Pick one oral drug.',
    palette: ['TMP-SMX', 'Doxycycline', 'Cephalexin', 'Amoxicillin', 'Penicillin V', 'Ciprofloxacin'],
    accept: [['TMP-SMX'], ['Doxycycline']],
    why: 'Purulent skin infection is usually staph: TMP-SMX or doxycycline covers community MRSA. Cephalexin is for nonpurulent (strep) cellulitis.',
  },
  {
    id: 'reg-lyme', title: 'Early Lyme disease', drug: 'doxy', drugs: ['doxy', 'amp'],
    stem: 'A 34-year-old non-pregnant hiker has an expanding target-shaped rash 10 days after a tick bite in Connecticut. Pick one drug.',
    palette: ['Doxycycline', 'Amoxicillin', 'Azithromycin', 'Ciprofloxacin', 'TMP-SMX', 'Ceftriaxone'],
    accept: [['Doxycycline'], ['Amoxicillin']],
    why: 'Erythema migrans: doxycycline (also covers Anaplasma) or amoxicillin. IV ceftriaxone is for Lyme meningitis or high-degree heart block.',
  },
];
