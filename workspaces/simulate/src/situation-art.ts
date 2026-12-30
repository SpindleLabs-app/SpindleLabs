// A small drawing for each situation's card (situation-panel.ts): what holds the part (hatched), the part in the lab's own
// colour, and the load or the heat as a bright blue arrow, the colours the page uses for the same things. Pictures only: the card's
// name and its line under it say the same in words. Colours: styles/testlab-situations.css.
const hatch = (d: string) => `<path class="art-wall" d="${d}" />`;
const part = (d: string) => `<path class="art-part" d="${d}" />`;
const load = (d: string) => `<path class="art-load" d="${d}" />`;
const extra = (d: string) => `<path class="art-extra" d="${d}" />`;
const heat = (d: string) => `<path class="art-heat" d="${d}" />`;
const WALL = "M8 4V44M8 10 2 16M8 20 2 26M8 30 2 36M8 40 2 46";
const FLOOR = "M8 42H56M14 42 9 47M26 42 21 47M38 42 33 47M50 42 45 47";

export const SITUATION_ART: Readonly<Record<string, string>> = {
  "shelf-bracket": hatch(WALL) + part("M8 12H14V22H46V28H26L14 40H8Z") + extra("M12 21H58") + load("M38 2V16M33 11 38 17 43 11"),
  hook: hatch("M12 6H52M18 6 13 1M30 6 25 1M42 6 37 1M52 6 47 1") + part("M29 6H35V18A10 10 0 1 1 22 28H28A4 4 0 1 0 32 24H29Z") + load("M32 36V46M27 42 32 47 37 42"),
  handle: hatch(WALL) + part("M8 8H30Q36 8 36 14V34Q36 40 30 40H8V34H28V14H8Z") + load("M40 24H58M53 19 59 24 53 29"),
  stand: hatch(FLOOR) + part("M16 20H48V26H36V36H46V42H18V36H28V26H16Z") + load("M32 2V15M27 10 32 16 37 10"),
  sideways: hatch(FLOOR) + part("M28 10H38V36H48V42H18V36H28Z") + load("M6 16H24M19 11 25 16 19 21"),
  "warm-room": part("M12 28H52V40H12Z") + extra("M22 18H42V28H22Z") + heat("M24 14Q20 10 24 7T24 1M32 14Q28 10 32 7T32 1M40 14Q36 10 40 7T40 1"),
  fan: part("M8 34H40V42H8ZM12 34V20M20 34V20M28 34V20M36 34V20") + load("M58 14H44M49 9 43 14 49 19M58 28H48M53 23 47 28 53 33"),
  water: part("M4 12H60V20H4ZM4 34H60V42H4Z") + load("M8 27H28M23 22 29 27 23 32M36 27H54M49 22 55 27 49 32"),
  "on-hot": extra("M6 38H58V44H6Z") + part("M16 8H48V28H16Z") + heat("M20 36V31M32 36V31M44 36V31"),
};

/** The drawing for situation `id`, or null when it has none (a new one without a picture still shows its words). */
export function situationArt(doc: Document, id: string): HTMLElement | null {
  if (!Object.hasOwn(SITUATION_ART, id)) return null;
  const box = doc.createElement("span");
  box.className = "testlab-situations-art";
  box.setAttribute("aria-hidden", "true");
  box.innerHTML = `<svg viewBox="0 0 64 48" width="64" height="48" focusable="false">${SITUATION_ART[id]}</svg>`;
  return box;
}
