// Ben's patent rule (5 Dec 2026), one word list for every TestLab test that checks it: TestLab reports a stress
// result, it never suggests or offers a change of shape (or of the hold) to go with it. No word it shows names a
// fillet, a rounding, a chamfer, a radius, thickening, more material or reshaping, nor tells the person to change
// or add anything, try something, or hold the part differently. Used by test/mesh-check.test.ts and
// test/suggest.test.ts; a helper, not a test file (the runner takes only *.test.ts).

export const SUGGESTS =
  /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|radii|thick(er|en)|more material|reshape|redesign|smooth(er)?|blend|add(ing)?|change it|try|change of shape|make the change|hold it differently|(change|move|moving) the hold)\b/i;
