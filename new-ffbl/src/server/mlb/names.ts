// How FFBL names compare with MLB's: lenient where real names differ (accents, "Jr.", hyphenated or
// compound surnames), so the link check and the bulk ID matcher agree on what "same name" means. Pure.

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

/** Lowercase words without accents or punctuation: "Smith-Njigba" → ["smith", "njigba"]. */
export const words = (name: string | undefined | null): string[] =>
  (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .split(/[\s-]+/)
    .filter(Boolean);

// Suffixes come off surnames only: "Jr" is a first name too (JR Ritchie).
export const surnameWords = (name: string | undefined | null) => words(name).filter((w) => !SUFFIXES.has(w));

/**
 * Every word of the shorter surname is in the longer ("Cruz" in "De La Cruz", "Smith" in
 * "Smith-Njigba"), or they're the same letters run together ("Poncedeleon").
 */
export const sameSurname = (a: string[], b: string[]) => {
  if (!a.length || !b.length) return false;
  if (a.join('') === b.join('')) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every((w) => long.includes(w));
};

/** A first name as one run of letters: "A.J." → "aj", "Kwang-Hyun" → "kwanghyun". */
export const firstKey = (name: string | undefined | null) => words(name).join('');
export const initial = (name: string | undefined | null) => firstKey(name)[0];

/**
 * Whether our first name shares an initial with any of MLB's names for him, word by word: "Rafael"
 * fits "Jose Rafael", "Jackson (Clint)" fits "Clint", "Frank" fits middle name "Frank".
 */
export const sharesInitial = (ours: string | undefined | null, theirs: (string | undefined | null)[]) => {
  const mine = new Set(words(ours).map((w) => w[0]));
  return theirs.some((name) => words(name).some((w) => mine.has(w[0])));
};
