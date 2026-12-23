/** Words ended as a sentence (a full stop added when they end in none), so the next sentence reads apart from them. */
export const sentence = (words: string): string => (/[.!?…]$/.test(words.trimEnd()) ? words.trimEnd() : `${words.trimEnd()}.`);
