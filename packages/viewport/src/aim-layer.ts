// What a load's drag arrows look like (TestLab H5c3): one arrow a load, standing on a point of the part along the way
// the load pushes, AIM_PX long on screen at any zoom and drawn over everything (a handle is never hidden by the part
// it aims), in the app's look as Move's handles are (move-layer.ts: a slim shaft, a small head, a faint shadow, lit
// with a soft glow under the pointer or held). It is a light cream at rest, so it shows on the load's own amber faces
// (a first look in the browser: an amber arrow on the amber pushed face could hardly be seen), and turns white with a
// glow in the load's amber when under the pointer or held (an amber arrow while held was lost on that face too), so it
// reads as the load's and never as one of Move's axis colours. A small amber dot marks the foot it turns about. Where
// each sits is viewer.ts's, per view.

import * as THREE from "three";
import type { AimArrow } from "@fission/core";
import { AIM_PX } from "./aim-arrows.ts";
import { MOVE_STYLE } from "./move-layer.ts";

type Rgb = [number, number, number];

/** The arrows' colour at rest (sRGB, a light cream) and under the pointer or held (white); their glow and foot, the load overlay's warm amber. */
export const AIM_COLOUR = 0xf4efe2;
export const AIM_HOT_COLOUR = 0xffffff;
export const AIM_GLOW = 0xf2a93b;

const AIM_ORDER = 14; // over Move's handles (11 to 13): never shown together, but a handle is never under a handle

const rgb = (hex: number): Rgb => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

/** An arrow's colour (sRGB 0–1): the cream at rest, white under the pointer or held. */
export function aimColour(hot: boolean): Rgb {
  return rgb(hot ? AIM_HOT_COLOUR : AIM_COLOUR);
}

const overAll = (m: THREE.MeshBasicMaterialParameters) => new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true, ...m });

/** An arrow along +Y from 0 to AIM_PX (1 unit a pixel), `grow` px wider each side: its shaft and head. */
function arrowShape(grow: number, material: THREE.Material): THREE.Group {
  const { radius, length } = MOVE_STYLE.head;
  const shaftLength = AIM_PX - length;
  const part = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(MOVE_STYLE.shaft / 2 + grow, MOVE_STYLE.shaft / 2 + grow, shaftLength + 2 * grow, 10), material);
  shaft.position.y = shaftLength / 2;
  const head = new THREE.Mesh(new THREE.ConeGeometry(radius + grow, length + 2 * grow, 20), material);
  head.position.y = AIM_PX - length / 2;
  part.add(shaft, head);
  return part;
}

export class AimLayer {
  readonly group = new THREE.Group();
  private arrows: readonly AimArrow[] = [];
  private hot: string | null = null;
  private parts = new Map<string, { part: THREE.Group; material: THREE.MeshBasicMaterial; glow: THREE.Group }>();

  /** The arrows shown now (empty: none). */
  get state(): readonly AimArrow[] {
    return this.arrows;
  }

  /** Shows these arrows in place of the last ones (an empty list takes them away); the lit one stays lit if still shown. */
  show(arrows: readonly AimArrow[]) {
    this.arrows = arrows;
    for (const { part } of this.parts.values()) {
      this.group.remove(part);
      part.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
    }
    this.parts.clear();
    for (const a of arrows) {
      const hot = a.id === this.hot;
      const material = overAll({ color: new THREE.Color().setRGB(...aimColour(hot), THREE.SRGBColorSpace) });
      const glow = new THREE.Group();
      for (const g of MOVE_STYLE.glow) glow.add(arrowShape(g.px, overAll({ color: AIM_GLOW, opacity: g.opacity, blending: THREE.AdditiveBlending })));
      glow.visible = hot;
      const under = arrowShape(MOVE_STYLE.shadow.px, overAll({ color: MOVE_STYLE.shadow.colour, opacity: MOVE_STYLE.shadow.opacity }));
      const drawn = arrowShape(0, material);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(MOVE_STYLE.dot + 0.5, 12, 8), overAll({ color: AIM_GLOW }));
      under.traverse((m) => (m.renderOrder = AIM_ORDER));
      glow.traverse((m) => (m.renderOrder = AIM_ORDER + 1));
      drawn.traverse((m) => (m.renderOrder = AIM_ORDER + 2));
      foot.renderOrder = AIM_ORDER + 2;
      const part = new THREE.Group();
      part.add(under, glow, drawn, foot);
      part.position.set(...a.foot);
      part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...a.direction).normalize());
      part.userData.aim = a.id;
      part.visible = false; // until a view places it
      this.parts.set(a.id, { part, material, glow });
      this.group.add(part);
    }
    if (this.hot !== null && !this.parts.has(this.hot)) this.hot = null;
  }

  /** The arrow under the pointer or held, lit with its glow; true when it changed. */
  setHot(id: string | null): boolean {
    if (id === this.hot) return false;
    this.hot = id;
    for (const [k, { material, glow }] of this.parts) {
      material.color.setRGB(...aimColour(k === id), THREE.SRGBColorSpace);
      glow.visible = k === id;
    }
    return true;
  }

  get hotArrow(): string | null {
    return this.hot;
  }

  /** Sizes arrow `id` for the view about to draw, `pixel` mm being one CSS pixel at its foot (null: hidden in this view). */
  placeAt(id: string, pixel: number | null) {
    const p = this.parts.get(id);
    if (!p) return;
    p.part.visible = pixel !== null;
    if (pixel !== null) p.part.scale.setScalar(pixel);
  }
}
