// Saved progress: drug mastery plus the game layer (XP, badges, streak, daily goal).

const KEY = 'shelfprep.v1'; // kept from the app's earlier name so existing progress carries over

export interface DrugStat {
  right: number;
  wrong: number;
  streak: number; // correct answers in a row about this drug
  last: number; // when last asked
}

export interface DrugsProgress {
  stats: Record<string, DrugStat>; // drug id -> stat
  rxRight: string[]; // Empiric Rx cases answered right at least once
  sprintBest: number;
  custom?: Cfg; // last Custom drill settings
  presets?: Preset[]; // Custom drill presets the user saved
  matchBest?: number; // fastest clean Tox Match run, in seconds
  courses?: Record<string, number>; // hospital course id -> best number of steps right
  sims?: number; // patient simulator runs finished
}

/** Custom drill settings (see trainer.ts). */
export interface Cfg {
  off: string[]; // drug classes left out
  types: string[]; // question types (QType ids)
  length: number; // questions per drill, 0 = endless
  timer: number; // seconds per question, 0 = untimed
  exam: boolean; // true = review at the end, false = explain after each question
  weak: boolean; // only drugs you're weak on
}
export interface Preset { name: string; cfg: Cfg }

export interface Game {
  xp: number;
  badges: Record<string, number>; // badge id -> when earned
  activeDays: string[]; // YYYY-MM-DD, local time
  answeredByDay: Record<string, number>; // YYYY-MM-DD -> answers that day
  dailyGoal: number;
  goalDays: string[]; // days the goal was hit
  sound: boolean;
}

export interface Db {
  drugs: DrugsProgress;
  game: Game;
}

export const blankDrugs = (): DrugsProgress => ({ stats: {}, rxRight: [], sprintBest: 0 });
export const blankGame = (): Game => ({ xp: 0, badges: {}, activeDays: [], answeredByDay: {}, dailyGoal: 30, goalDays: [], sound: false });

/** Fill in fields that older saves don't have, and drop ones this app no longer uses. */
function upgrade(data: Partial<Db>): Db {
  const game = { ...blankGame(), ...(data.game ?? {}) };
  const keep = Object.keys(blankGame()) as (keyof Game)[];
  return {
    drugs: { ...blankDrugs(), ...(data.drugs ?? {}) },
    game: Object.fromEntries(keep.map((k) => [k, game[k]])) as unknown as Game,
  };
}

export function load(): Db {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return upgrade(JSON.parse(raw));
  } catch (err) {
    console.warn('Could not read saved data', err);
  }
  return upgrade({});
}

export function save(db: Db): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch (err) {
    console.warn('Could not save progress', err); // e.g. private browsing or a full disk
  }
}

export function wipe(): void {
  localStorage.removeItem(KEY); // only this app's data; other apps share this site's storage
}

export function exportBackup(db: Db): void {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bugs-and-drugs-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importBackup(file: File): Promise<Db> {
  const data: Partial<Db> = JSON.parse(await file.text());
  if (!data || typeof data.drugs !== 'object' || typeof data.game !== 'object') {
    throw new Error('That file is not a Bugs & Drugs backup.');
  }
  return upgrade(data);
}
