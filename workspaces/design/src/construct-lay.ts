// Where a sketch on a construction plane lies (step 59a3; bug-reports #75
// M2-7), for the rebuild and for a plane being deleted alike.
//
// The frame the sketch was drawn with is laid on the plane as it answers
// now. A plane made from a body goes with that body, so the sketch does too,
// as one on the body's own face does: its frame is first carried by what the
// Moves since did to the body (`base`, the body's frame, kept by the plane's
// item and, from when it was drawn, by the sketch). Without that its side
// was the one nearer the way it was drawn facing, so a Move turning the body
// past 90° put it on the plane's other side.
//
// A plane made partly from something else (an origin plane tilted about a
// body's edge, a midplane of two bodies: `loose`) need not turn as the body
// does. There the plane's own way of facing has a say: when it agrees with
// the body's turn the sketch goes with the body, else it is laid the way it
// was drawn, as a plane made from no body is.

import type { Plane } from "@fission/core";
import type { ConstructAnswer, ConstructBase } from "./construct-data.ts";
import type { Sketch } from "./document.ts";
import { carried, frameNow, sketchMiddle, squared } from "./face-sketch.ts";
import { ownPoints } from "./own-points.ts";

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Sketch `content`, drawn on a construction plane, laid on the plane as it answers now (module comment); `base` the body it goes with now, if any. */
export function laidOnPlane(content: Pick<Sketch, "drawn" | "drawnOn" | "points" | "curves" | "constraints" | "pins" | "projected">, answer: Extract<ConstructAnswer, { kind: "plane" }>, base: ConstructBase | undefined): Plane {
  const drawn = squared(content.drawn!)!;
  const on = content.drawnOn;
  const carry = base === undefined || on === undefined ? null : carried(on.body, base.body, sketchMiddle(drawn, ownPoints(content as Sketch)));
  if (carry !== null && base!.loose === true) {
    const withBody = Math.sign(dot(carry(drawn.normal, true), answer.normal));
    if (withBody !== (on!.against === true ? -1 : 1)) return frameNow(drawn, answer.normal, answer.point);
  }
  return frameNow(drawn, answer.normal, answer.point, carry);
}
