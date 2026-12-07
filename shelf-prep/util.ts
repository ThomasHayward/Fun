// Small helpers shared by the app's views.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

export const LETTERS = 'ABCDEFGH';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const shuffle = <T>(arr: T[]) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
