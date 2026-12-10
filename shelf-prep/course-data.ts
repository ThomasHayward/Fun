// Hospital courses: one patient over several days. Each step gives the day's news (vitals, cultures,
// susceptibilities) and asks what to do, by tapping choices from a palette like "Write the orders".
// Any set in `accept` is right (order doesn't matter); labels must match the palette exactly.
// Written for study, not prescribing: no doses. `npm run check` validates labels and drug ids.

export interface CourseStep {
  day: string; // shown on the timeline, e.g. "Day 0", "Hour 36", "Week 8"
  update: string; // what happened since the last step
  labs?: string[]; // short result lines (cultures, susceptibilities, vitals)
  ask: string;
  palette: string[];
  accept: string[][];
  why: string;
}

export interface Course {
  id: string;
  title: string;
  patient: string; // one line about who they are
  drug: string; // drug id credited for mastery
  drugs: string[]; // every drug id involved
  steps: CourseStep[];
}

export const COURSES: Course[] = [
  {
    id: 'course-esbl-pyelo', title: 'Pyelonephritis that turns out to be ESBL', drug: 'erta', drugs: ['ctx', 'mero', 'erta', 'nitro'],
    patient: 'A 58-year-old woman with type 2 diabetes. No antibiotics or hospital stays in the past year.',
    steps: [
      {
        day: 'Day 0',
        update: 'She has fever, right flank pain, and vomiting. Blood pressure was 96/60 and came up with fluids. Urinalysis shows pyuria. Blood and urine cultures are sent.',
        labs: ['Temp 39.2 °C · HR 112 · BP 108/66 after fluids', 'WBC 17,000 · creatinine 1.0'],
        ask: 'Pick the empiric antibiotic.',
        palette: ['Ceftriaxone', 'Meropenem', 'Nitrofurantoin', 'Vancomycin', 'Azithromycin', 'Fosfomycin'],
        accept: [['Ceftriaxone']],
        why: 'Ceftriaxone covers community E. coli and Klebsiella and reaches the kidney. With no recent antibiotics or known resistant organisms, a carbapenem is broader than she needs. Nitrofurantoin and fosfomycin don\'t reach kidney tissue or blood.',
      },
      {
        day: 'Day 2',
        update: 'She is still febrile at 38.9 °C. Both blood and urine cultures grew the same organism.',
        labs: ['E. coli, ESBL-producing', 'Resistant: ceftriaxone, cefepime, ciprofloxacin, TMP-SMX', 'Susceptible: meropenem, ertapenem, piperacillin-tazobactam, nitrofurantoin'],
        ask: 'What do you change?',
        palette: ['Meropenem', 'Ertapenem', 'Piperacillin-tazobactam', 'Cefepime', 'Nitrofurantoin', 'Continue ceftriaxone'],
        accept: [['Meropenem'], ['Ertapenem']],
        why: 'A carbapenem is the drug of choice for ESBL bacteremia. Piperacillin-tazobactam tests susceptible but did worse than meropenem in a randomized trial (MERINO), so it isn\'t used for ESBL bloodstream infection. Nitrofurantoin only works in the bladder.',
      },
      {
        day: 'Day 5',
        update: 'She has been afebrile for 48 hours, is eating, and repeat blood cultures are negative. She wants to go home to finish treatment.',
        ask: 'How does she finish her course?',
        palette: ['Ertapenem as outpatient IV', 'Nitrofurantoin', 'Ciprofloxacin', 'Amoxicillin-clavulanate', 'Stop antibiotics now'],
        accept: [['Ertapenem as outpatient IV']],
        why: 'Her isolate is resistant to the usual oral step-downs (ciprofloxacin and TMP-SMX), and amoxicillin-clavulanate wasn\'t tested. Once-daily ertapenem works well for home IV therapy. Nitrofurantoin can\'t treat pyelonephritis or bacteremia.',
      },
    ],
  },
  {
    id: 'course-mssa', title: 'S. aureus bacteremia from injection drug use', drug: 'cefaz', drugs: ['vanc', 'dapto', 'cefaz', 'naf', 'amino', 'rif', 'linez'],
    patient: 'A 34-year-old man who injects drugs. No known allergies.',
    steps: [
      {
        day: 'Day 0',
        update: 'He has 3 days of fever and rigors and a new systolic murmur at the left lower sternal border. Blood cultures are drawn.',
        labs: ['Temp 39.4 °C · HR 118 · BP 112/70', 'Blood cultures pending'],
        ask: 'Pick the empiric antibiotic.',
        palette: ['Vancomycin', 'Daptomycin', 'Cefazolin', 'Ceftriaxone', 'Linezolid', 'Gentamicin'],
        accept: [['Vancomycin'], ['Daptomycin']],
        why: 'Endocarditis in someone who injects drugs is S. aureus until proven otherwise, and MRSA has to be covered until susceptibilities return. Linezolid is bacteriostatic, so it isn\'t used first for bacteremia. Cefazolin and ceftriaxone miss MRSA.',
      },
      {
        day: 'Day 2',
        update: 'All 4 blood culture bottles grew gram-positive cocci in clusters.',
        labs: ['Staphylococcus aureus', 'Oxacillin-susceptible (MSSA)'],
        ask: 'What is the definitive antibiotic?',
        palette: ['Cefazolin', 'Nafcillin', 'Continue vancomycin', 'Daptomycin', 'Ceftriaxone', 'Gentamicin'],
        accept: [['Cefazolin'], ['Nafcillin']],
        why: 'For MSSA, an antistaphylococcal β-lactam beats vancomycin, with lower death rates. Cefazolin and nafcillin work equally well, and cefazolin has fewer side effects. Ceftriaxone is less reliable for S. aureus bacteremia.',
      },
      {
        day: 'Day 4',
        update: 'An echocardiogram shows a tricuspid valve vegetation with no abscess. Repeat blood cultures from day 2 are negative so far.',
        ask: 'Should anything be added to his β-lactam?',
        palette: ['No change', 'Add gentamicin', 'Add rifampin', 'Add vancomycin'],
        accept: [['No change']],
        why: 'For native-valve S. aureus endocarditis, adding gentamicin causes kidney injury without improving outcomes, and rifampin is reserved for prosthetic valves or hardware.',
      },
    ],
  },
  {
    id: 'course-pneumococcus', title: 'Pneumonia with pneumococcal bacteremia', drug: 'amp', drugs: ['ctx', 'macro', 'doxy', 'levo', 'amp', 'vanc'],
    patient: 'A 67-year-old woman admitted to the ward. No MRSA or Pseudomonas risk factors.',
    steps: [
      {
        day: 'Day 0',
        update: 'She has fever, productive cough, and a right lower lobe consolidation.',
        labs: ['Temp 38.8 °C · RR 24 · SpO₂ 92% on room air', 'Blood cultures and urine Legionella antigen sent'],
        ask: 'Write the empiric orders.',
        palette: ['Ceftriaxone', 'Azithromycin', 'Doxycycline', 'Levofloxacin', 'Vancomycin', 'Piperacillin-tazobactam'],
        accept: [['Ceftriaxone', 'Azithromycin'], ['Ceftriaxone', 'Doxycycline'], ['Levofloxacin']],
        why: 'Ward pneumonia without MRSA or Pseudomonas risk: a β-lactam plus a macrolide (or doxycycline), or a respiratory fluoroquinolone alone.',
      },
      {
        day: 'Day 2',
        update: 'She is afebrile, eating, and back on room air. Blood cultures grew S. pneumoniae.',
        labs: ['Streptococcus pneumoniae, penicillin-susceptible', 'Urine Legionella antigen negative'],
        ask: 'Narrow the antibiotics.',
        palette: ['Amoxicillin', 'Ampicillin', 'Ceftriaxone', 'Azithromycin', 'Levofloxacin', 'Vancomycin'],
        accept: [['Amoxicillin'], ['Ampicillin'], ['Ceftriaxone']],
        why: 'Once a penicillin-susceptible pneumococcus is the cause and atypicals look unlikely, the macrolide can stop and a single β-lactam finishes the course. Oral amoxicillin is fine once she is stable and eating.',
      },
    ],
  },
  {
    id: 'course-neutropenic', title: 'Neutropenic fever that keeps going', drug: 'vori', drugs: ['cefep', 'piptazo', 'mero', 'vanc', 'fluc', 'vori', 'echino'],
    patient: 'A 52-year-old with acute myeloid leukemia, 10 days after induction chemotherapy.',
    steps: [
      {
        day: 'Day 0',
        update: 'He has a fever of 38.6 °C. Blood pressure is normal, his line site is clean, and his chest x-ray is clear.',
        labs: ['ANC 100', 'Blood cultures pending'],
        ask: 'Pick the empiric antibiotic.',
        palette: ['Cefepime', 'Piperacillin-tazobactam', 'Meropenem', 'Ceftriaxone', 'Vancomycin', 'Fluconazole'],
        accept: [['Cefepime'], ['Piperacillin-tazobactam'], ['Meropenem']],
        why: 'One antipseudomonal β-lactam, started within an hour. Vancomycin is added only for shock, a line or skin infection, pneumonia, or gram-positive cocci in the blood. Ceftriaxone misses Pseudomonas.',
      },
      {
        day: 'Day 3',
        update: 'He still spikes to 38.4 °C daily but feels about the same. Blood pressure is fine, cultures are negative, and there are no new findings.',
        ask: 'What do you change?',
        palette: ['No change', 'Add vancomycin', 'Add fluconazole', 'Switch to meropenem', 'Stop antibiotics'],
        accept: [['No change']],
        why: 'Persistent fever alone, in a stable patient with negative cultures, isn\'t a reason to add vancomycin or broaden. Antibiotics continue until the neutrophils recover.',
      },
      {
        day: 'Day 6',
        update: 'He is still febrile and now has a dry cough. CT of the chest shows several nodules with a surrounding halo of ground glass. Serum galactomannan is positive.',
        labs: ['ANC 100', 'Serum galactomannan positive'],
        ask: 'What do you add?',
        palette: ['Add voriconazole', 'Add fluconazole', 'Add micafungin', 'Add vancomycin', 'No change'],
        accept: [['Add voriconazole']],
        why: 'Nodules with a halo sign and a positive galactomannan in a neutropenic patient point to invasive aspergillosis. Voriconazole (or isavuconazole) is first-line. Fluconazole has no activity against Aspergillus, and echinocandins are only for salvage.',
      },
    ],
  },
  {
    id: 'course-cdiff', title: 'C. difficile after pneumonia treatment', drug: 'fidax', drugs: ['vancpo', 'fidax', 'metro', 'vanc', 'cefep'],
    patient: 'A 71-year-old on day 6 of cefepime for hospital-acquired pneumonia. Her pneumonia course is due to finish tomorrow.',
    steps: [
      {
        day: 'Day 0',
        update: 'She has 7 watery stools in 24 hours and a positive C. difficile test. She has no ileus and normal blood pressure.',
        labs: ['WBC 18,000 · creatinine 1.1'],
        ask: 'Write the orders.',
        palette: ['Oral vancomycin', 'Fidaxomicin', 'IV metronidazole', 'IV vancomycin', 'Loperamide', 'Stop cefepime', 'Continue cefepime'],
        accept: [['Oral vancomycin', 'Stop cefepime'], ['Fidaxomicin', 'Stop cefepime']],
        why: 'A white count of 15,000 or more makes this severe C. difficile, treated with oral vancomycin or fidaxomicin. Stopping the antibiotic that set it off lowers the risk of failure and recurrence, and her pneumonia course is essentially done. IV vancomycin doesn\'t reach the colon.',
      },
      {
        day: 'Week 8',
        update: 'She finished 10 days of oral vancomycin and did well. Now she has diarrhea again with a positive test: her first recurrence.',
        ask: 'Pick the treatment for this recurrence.',
        palette: ['Fidaxomicin', 'Oral vancomycin taper and pulse', 'Metronidazole', 'Fecal microbiota transplant', 'IV vancomycin'],
        accept: [['Fidaxomicin'], ['Oral vancomycin taper and pulse']],
        why: 'For a first recurrence, fidaxomicin or a tapered and pulsed course of oral vancomycin. Fecal microbiota therapy is for a second or later recurrence. Metronidazole is no longer recommended for recurrence.',
      },
    ],
  },
  {
    id: 'course-listeria', title: 'Meningitis in an older adult', drug: 'amp', drugs: ['vanc', 'ctx', 'amp', 'amino', 'tmpsmx'],
    patient: 'A 74-year-old with diabetes, brought in confused with fever and a stiff neck.',
    steps: [
      {
        day: 'Hour 0',
        update: 'CSF shows neutrophils, low glucose, and high protein. The Gram stain is pending.',
        ask: 'Write the empiric orders.',
        palette: ['Vancomycin', 'Ceftriaxone', 'Ampicillin', 'Dexamethasone', 'Cefazolin', 'Acyclovir', 'Metronidazole'],
        accept: [['Vancomycin', 'Ceftriaxone', 'Ampicillin', 'Dexamethasone']],
        why: 'Over 50, Listeria joins pneumococcus and meningococcus, and cephalosporins never cover Listeria, so ampicillin is added. Dexamethasone goes with or just before the first dose.',
      },
      {
        day: 'Day 2',
        update: 'The Gram stain showed gram-positive rods, and the CSF culture grew the organism.',
        labs: ['Listeria monocytogenes'],
        ask: 'What should he be on now?',
        palette: ['Ampicillin', 'Gentamicin', 'Vancomycin', 'Ceftriaxone', 'Dexamethasone', 'TMP-SMX'],
        accept: [['Ampicillin'], ['Ampicillin', 'Gentamicin']],
        why: 'Ampicillin treats Listeria, with gentamicin often added for synergy. Vancomycin and ceftriaxone can stop. Dexamethasone helps only in pneumococcal meningitis, so it stops too. TMP-SMX is the alternative for a severe penicillin allergy.',
      },
    ],
  },
  {
    id: 'course-mrsa-skin', title: 'Cellulitis that becomes an abscess', drug: 'tmpsmx', drugs: ['tmpsmx', 'doxy', 'cefaz', 'cipro', 'vanc', 'linez', 'rif'],
    patient: 'A 40-year-old man with no medical problems.',
    steps: [
      {
        day: 'Day 0',
        update: 'He has a warm, red, tender area on his lower leg with no pus and no fever. He can be treated at home.',
        ask: 'Pick one oral antibiotic.',
        palette: ['Cephalexin', 'Dicloxacillin', 'TMP-SMX', 'Ciprofloxacin', 'Doxycycline', 'Metronidazole'],
        accept: [['Cephalexin'], ['Dicloxacillin']],
        why: 'Cellulitis without pus is mostly streptococci, so a drug like cephalexin or dicloxacillin is enough. TMP-SMX and doxycycline are weak against streptococci when used alone.',
      },
      {
        day: 'Day 3',
        update: 'The redness has spread, and there is now a 3-cm fluctuant abscess. His temperature is 38.4 °C. It is drained and the pus is sent for culture.',
        ask: 'Pick the antibiotic to go with the drainage.',
        palette: ['TMP-SMX', 'Doxycycline', 'Continue cephalexin', 'Amoxicillin-clavulanate', 'Ciprofloxacin'],
        accept: [['TMP-SMX'], ['Doxycycline']],
        why: 'A purulent infection with fever is MRSA until proven otherwise. Drainage plus TMP-SMX or doxycycline covers community MRSA. Cephalexin and amoxicillin-clavulanate miss it.',
      },
      {
        day: 'Day 5',
        update: 'He is afebrile and the redness is shrinking. The culture is back.',
        labs: ['MRSA', 'Susceptible: TMP-SMX, doxycycline, clindamycin, vancomycin', 'Resistant: oxacillin, erythromycin'],
        ask: 'What do you change?',
        palette: ['No change', 'Switch to vancomycin', 'Add rifampin', 'Switch to linezolid'],
        accept: [['No change']],
        why: 'He is improving on a drug the isolate is susceptible to, so nothing needs to change. IV vancomycin and linezolid are for more serious infections, and rifampin is never used alone or added routinely.',
      },
    ],
  },
  {
    id: 'course-tb', title: 'Pulmonary TB, from start to continuation', drug: 'inh', drugs: ['rif', 'inh', 'pza', 'emb', 'levo'],
    patient: 'A 45-year-old with a cavitary right upper lobe lesion and AFB-positive sputum. HIV negative.',
    steps: [
      {
        day: 'Day 0',
        update: 'No resistance is known yet. He is started in respiratory isolation.',
        ask: 'Write the initial orders.',
        palette: ['Rifampin', 'Isoniazid', 'Pyrazinamide', 'Ethambutol', 'Pyridoxine (B6)', 'Levofloxacin', 'Azithromycin'],
        accept: [['Rifampin', 'Isoniazid', 'Pyrazinamide', 'Ethambutol', 'Pyridoxine (B6)'], ['Rifampin', 'Isoniazid', 'Pyrazinamide', 'Ethambutol']],
        why: 'The intensive phase is RIPE (rifampin, isoniazid, pyrazinamide, ethambutol) for 2 months. Pyridoxine prevents isoniazid neuropathy and is routine in many patients.',
      },
      {
        day: 'Week 8',
        update: 'His isolate is susceptible to all first-line drugs, he feels well, and his sputum culture has turned negative.',
        ask: 'What is he on for the continuation phase?',
        palette: ['Rifampin', 'Isoniazid', 'Pyridoxine (B6)', 'Pyrazinamide', 'Ethambutol', 'Levofloxacin'],
        accept: [['Rifampin', 'Isoniazid', 'Pyridoxine (B6)'], ['Rifampin', 'Isoniazid']],
        why: 'After 2 months of RIPE for drug-susceptible TB, the continuation phase is rifampin and isoniazid for 4 more months. Pyrazinamide and ethambutol stop.',
      },
    ],
  },
  {
    id: 'course-crypto', title: 'Cryptococcal meningitis in advanced HIV', drug: 'flucyt', drugs: ['ampho', 'flucyt', 'fluc', 'vori'],
    patient: 'A 36-year-old with newly diagnosed HIV (CD4 25), headache, and a positive CSF cryptococcal antigen.',
    steps: [
      {
        day: 'Day 0',
        update: 'The CSF opening pressure is 32 cm H₂O.',
        ask: 'Write the induction orders.',
        palette: ['Amphotericin B', 'Flucytosine', 'Fluconazole', 'Voriconazole', 'Micafungin', 'Ceftriaxone'],
        accept: [['Amphotericin B', 'Flucytosine']],
        why: 'Induction is amphotericin B plus flucytosine. Echinocandins don\'t work against Cryptococcus. The high opening pressure also needs repeated lumbar punctures.',
      },
      {
        day: 'Week 2',
        update: 'He is much better, and a repeat CSF culture is sterile.',
        ask: 'What is he on next?',
        palette: ['Fluconazole', 'Amphotericin B', 'Flucytosine', 'Voriconazole', 'Itraconazole'],
        accept: [['Fluconazole']],
        why: 'After 2 weeks of induction comes consolidation with high-dose fluconazole for 8 weeks, then a lower maintenance dose.',
      },
      {
        day: 'Week 2',
        update: 'He asks when he can start HIV treatment.',
        ask: 'When should ART start?',
        palette: ['Start ART today', 'Start ART 4 to 6 weeks after antifungals began', 'Wait until antifungals are finished'],
        accept: [['Start ART 4 to 6 weeks after antifungals began']],
        why: 'In cryptococcal meningitis, starting ART early raised deaths from immune reconstitution inflammatory syndrome, so it is delayed 4 to 6 weeks. For most other opportunistic infections, ART starts within 2 weeks.',
      },
    ],
  },
  {
    id: 'course-vap', title: 'Ventilator pneumonia: de-escalate and stop', drug: 'piptazo', drugs: ['vanc', 'piptazo', 'cefep', 'mero', 'amino'],
    patient: 'A 63-year-old ventilated for 5 days after a cardiac arrest. The ICU has a high MRSA rate.',
    steps: [
      {
        day: 'Day 0',
        update: 'He has a new infiltrate, fever, and purulent secretions. A sputum culture and MRSA nasal swab are sent.',
        ask: 'Write the empiric orders.',
        palette: ['Vancomycin', 'Piperacillin-tazobactam', 'Ceftriaxone', 'Azithromycin', 'Ertapenem'],
        accept: [['Vancomycin', 'Piperacillin-tazobactam']],
        why: 'Ventilator pneumonia in an ICU with a high MRSA rate: an MRSA drug plus an antipseudomonal β-lactam. Ceftriaxone and ertapenem miss Pseudomonas.',
      },
      {
        day: 'Day 3',
        update: 'He is improving. The cultures are back.',
        labs: ['Sputum: Pseudomonas aeruginosa', 'Susceptible: piperacillin-tazobactam, cefepime, meropenem, tobramycin', 'MRSA nasal swab negative'],
        ask: 'What should he be on now?',
        palette: ['Piperacillin-tazobactam', 'Cefepime', 'Vancomycin', 'Meropenem', 'Tobramycin'],
        accept: [['Piperacillin-tazobactam'], ['Cefepime']],
        why: 'A negative MRSA nasal swab makes MRSA pneumonia very unlikely, so vancomycin stops. Keep one susceptible antipseudomonal β-lactam. A carbapenem would be broader than needed, and a second Pseudomonas drug adds nothing once susceptibilities are known.',
      },
      {
        day: 'Day 7',
        update: 'He is afebrile, his secretions have cleared, and he is weaning from the ventilator.',
        ask: 'What now?',
        palette: ['Stop antibiotics', 'Continue to 14 days', 'Switch to oral ciprofloxacin'],
        accept: [['Stop antibiotics']],
        why: 'Seven days is enough for most hospital and ventilator pneumonias, Pseudomonas included, when the patient is improving. Longer courses add side effects and resistance without benefit.',
      },
    ],
  },
];
