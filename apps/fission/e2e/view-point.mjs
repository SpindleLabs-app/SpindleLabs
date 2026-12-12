// Where a world point is on screen for the app's camera, as the browser checks tap it (pinhole sums over the 45° field
// of view). On a phone with a sheet that stays open (TestLab's set-up, UI review R2b) the picture is framed in the strip
// above that sheet: as tall as the canvas less the px it covers (#viewport's data-view-cover), aspect width over that
// strip. TestLab's sheet stays open while faces are picked too (R2c, Ben 12 Dec), so every phone check that taps the
// part reads the cover; with no cover (a wide screen, a shut sheet) the sums are the plain canvas's.
// screenOf first waits for the camera and the cover to stand still (the view glides to its new framing when the sheet
// grows or shrinks, as a step's list of faces appears), so a tap never lands on where the part was a frame ago.

const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.hypot(...a));
const T = Math.tan(Math.PI / 8); // the 45° field of view

const read = (page) => page.evaluate(() => ({ cam: window.fissionTest.camera(), cover: Number(document.querySelector("#viewport")?.dataset.viewCover ?? 0) }));
const same = (a, b) => a.cover === b.cover && ["position", "target", "up"].every((k) => a.cam[k].every((x, i) => Math.abs(x - b.cam[k][i]) < 1e-6));

/** The camera and the cover once both have stood still for 150 ms (at most `timeout` ms of waiting, then as they are). */
export async function settledView(page, timeout = 4000) {
  let last = await read(page);
  let quiet = 0;
  for (const start = Date.now(); Date.now() - start < timeout && quiet < 3; ) {
    await page.waitForTimeout(50);
    const now = await read(page);
    quiet = same(now, last) ? quiet + 1 : 0;
    last = now;
  }
  return last;
}

/** Where world point `p` is on screen, in page px, framed above a sheet that stays open. */
export async function screenOf(page, p) {
  const { cam, cover } = await settledView(page);
  const box = await page.locator("#viewport canvas").boundingBox();
  const shown = box.height - cover;
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const nx = dot(v, right) / (dot(v, forward) * T * (box.width / shown));
  const ny = dot(v, up) / (dot(v, forward) * T);
  return { x: box.x + ((nx + 1) / 2) * box.width, y: box.y + ((1 - ny) / 2) * shown };
}
