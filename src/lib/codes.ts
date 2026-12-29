/** Standard trouble codes in a question, such as P0301. */
export const codesIn = (s: string): string[] => [...new Set(s.toUpperCase().match(/\b[PBCU][0-3][0-9A-F]{3}\b/g) ?? [])];
