// What the result card (result-card.ts) shows, read part by part for the tests: null for a part that is not on screen.
export function cardOf(root: ParentNode) {
  const part = (id: string) => {
    const e = root.querySelector(`#slice-page-${id}`) as unknown as HTMLElement;
    for (let at: HTMLElement | null = e; at; at = at.parentElement) if (at.hidden) return null;
    return e.textContent!.trim();
  };
  return {
    state: (root.querySelector("#slice-page-result") as unknown as HTMLElement).dataset.state,
    main: part("live"),
    said: part("status") ?? "",
    layers: part("layers") === null ? null : Number(part("layers")),
    metres: part("metres"),
    filament: part("profile"),
    cost: part("cost-words"),
    unprinted: part("unprinted"),
    leftOut: part("left-out"),
    level: part("level"),
    supports: part("supports-hint-words"),
    offers: part("slice"),
  };
}
