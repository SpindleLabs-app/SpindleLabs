/** Presses "Set it up myself" on What is it for?, as a person who fills the form in does first over an empty study. Throws when it isn't asked. */
export function byHand(properties: Element): void {
  const skip = properties.querySelector<HTMLButtonElement>("[data-testlab=situation-skip]");
  if (skip === null) throw new Error("What is it for? isn't showing, so there is no Set it up myself to press");
  if (properties.querySelector("select[name=material], [data-testlab=run]") !== null) throw new Error("the form shows beside What is it for?");
  skip.click();
}
