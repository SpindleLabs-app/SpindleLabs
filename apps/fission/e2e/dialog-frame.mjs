// What every pop-up's frame must be (@fission/ui dialog-shell.ts), measured on the page: one look, at any size and in
// either theme. Checks that open a pop-up call `checkFrame(page, id)`.
import assert from "node:assert/strict";

/** The frame of the open pop-up `id`, as drawn. */
export const frameOf = (page, id) =>
  page.evaluate((id) => {
    const dialog = document.getElementById(id);
    if (!dialog?.open) return null;
    const px = (v) => Math.round(parseFloat(v) * 10) / 10;
    const r = dialog.getBoundingClientRect();
    const close = document.getElementById(`${id}-close`);
    const c = close?.getBoundingClientRect();
    const probe = document.body.appendChild(Object.assign(document.createElement("i"), { style: "background: var(--shade-black-05); color: var(--surface)" }));
    const wanted = getComputedStyle(probe);
    const shade = wanted.backgroundColor;
    const surface = wanted.color;
    probe.remove();
    const style = getComputedStyle(dialog);
    const title = dialog.querySelector(".dialog-shell-head > h2");
    const small = [...dialog.querySelectorAll("button, select, input:not([type=checkbox], [type=radio], [type=color], [type=file]), textarea")]
      .filter((b) => b.checkVisibility() && !b.closest("[inert]"))
      .map((b) => ({ what: b.id || b.className || b.localName, height: px(b.getBoundingClientRect().height) }));
    return {
      classed: dialog.classList.contains("dialog-shell"),
      size: dialog.dataset.size,
      box: { left: px(r.left), top: px(r.top), right: px(r.right), bottom: px(r.bottom), width: px(r.width), height: px(r.height) },
      window: { width: innerWidth, height: innerHeight },
      touch: matchMedia("(pointer: coarse), (max-width: 640px)").matches,
      background: style.backgroundColor,
      surface,
      backdrop: getComputedStyle(dialog, "::backdrop").backgroundColor,
      shade,
      title: title && { words: title.textContent, size: getComputedStyle(title).fontSize },
      close: c && { height: px(c.height), right: px(r.right - c.right), top: px(c.top - r.top) },
      mains: [...dialog.querySelectorAll(".dialog-shell-main")].filter((b) => b.checkVisibility()).length,
      sideways: dialog.scrollWidth - dialog.clientWidth,
      small,
    };
  }, id);

/** Fails unless the open pop-up `id` wears the shared frame. `controls: false` leaves out the size of what is in it. */
export async function checkFrame(page, id, { controls = true } = {}) {
  await page.waitForFunction((id) => document.getElementById(id)?.open, id);
  // A pop-up may ease in: measured once it has stopped.
  await page.evaluate((id) => Promise.all(document.getElementById(id).getAnimations({ subtree: false }).map((a) => a.finished.catch(() => {}))), id);
  const f = await frameOf(page, id);
  const say = (what) => `${id} at ${f.window.width} px: ${what} (${JSON.stringify(f)})`;
  assert.ok(f.classed, say("wears the shared frame"));
  assert.equal(f.background, f.surface, say("is solid, the surface's colour"));
  assert.equal(f.backdrop, f.shade, say("dims the page with the one shade"));
  assert.ok(f.title && f.title.words.trim() !== "" && f.title.size === "16px", say("has a 16 px title"));
  assert.ok(f.close && f.close.height >= (f.touch ? 44 : 40), say(`has a Close at least ${f.touch ? 44 : 40} px tall`));
  assert.ok(f.close.right <= 20 && f.close.top <= 20, say("Close is at the top right"));
  assert.ok(f.mains <= 1, say("has at most one main button"));
  assert.ok(f.sideways <= 0, say("doesn't scroll sideways"));
  if (f.window.width <= 640) {
    assert.ok(f.size === "typed-question" || (f.box.left === 0 && f.box.width === f.window.width), say("is as wide as a phone"));
    if (f.size === "page" || f.size === "wide") assert.ok(f.box.top === 0 && f.box.height === f.window.height, say("fills a phone"));
    if (f.size === "question") assert.ok(Math.abs(f.box.bottom - f.window.height) <= 1, say("rises from a phone's bottom edge"));
  } else assert.equal(f.box.width, Math.min(f.size === "wide" ? 860 : f.size === "page" ? 560 : 420, f.window.width - 32), say("has its size's width"));
  if (controls) for (const c of f.small) assert.ok(c.height >= (f.touch ? 44 : 36), say(`${c.what} is ${c.height} px tall`));
  return f;
}
