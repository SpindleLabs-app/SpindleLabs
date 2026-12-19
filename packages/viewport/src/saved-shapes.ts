// The saved shapes (.spindle plan PR 5a2): an opened package's mesh cache, drawn at once while the design is rebuilt
// from its history, so a big file shows something in a moment instead of an empty view. The cache always loses: it is
// drawn grey and see-through (SAVED_LOOK), never picked, framed only until the rebuild is drawn, and gone the moment
// any body is shown (Viewer.showBody) or the shell takes it away (showSavedShapes(null)), so it is never mistaken for
// the design. Each triangle is drawn flat (its own normal at its three corners): the cache holds no normals, and a
// shape worked out from its corners can't be wrong about which way a face looks.

import * as THREE from "three";

/** One body as a saved mesh cache holds it: x, y, z per point (mm), three point indices a triangle. */
export interface SavedShape {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

/** Drawn after the body's group would be (there is none while these show) and before the overlays. */
export const SAVED_ORDER = 1;
/** How the saved shapes look: a flat grey, see-through, so they read as "not yet the design". */
export const SAVED_LOOK = { colour: 0x8a9099, opacity: 0.55 };

/**
 * The saved shapes as flat triangles: three corners of x, y, z each, one after another, and each corner's normal
 * (its triangle's unit normal, counter-clockwise seen from outside). A triangle with no area (two corners the same,
 * or in a line) has no normal and is left out; so is one with a corner index past the body's points. Counts are
 * whole triangles kept.
 */
export function flatTriangles(shapes: readonly SavedShape[]): { positions: Float32Array; normals: Float32Array; triangles: number } {
  const positions: number[] = [];
  const normals: number[] = [];
  for (const s of shapes) {
    const p = s.positions;
    for (let t = 0; t + 2 < s.indices.length; t += 3) {
      // A corner past the body's points reads as undefined, so its sums are NaN and the triangle has no normal: left out.
      const a = 3 * s.indices[t], b = 3 * s.indices[t + 1], c = 3 * s.indices[t + 2];
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const length = Math.hypot(nx, ny, nz);
      if (!(length > 0)) continue;
      for (const v of [a, b, c]) {
        positions.push(p[v], p[v + 1], p[v + 2]);
        normals.push(nx / length, ny / length, nz / length);
      }
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), triangles: positions.length / 9 };
}

export class SavedShapesLayer {
  readonly group = new THREE.Group();
  /** Bodies and triangles drawn (0 and 0 with none): the viewer says them on its element, `data-saved-shapes`. */
  counts = { bodies: 0, triangles: 0 };

  /** Draws `shapes` in place of any drawn before; null (or none) takes them away. */
  show(shapes: readonly SavedShape[] | null) {
    this.clear();
    if (shapes === null || shapes.length === 0) return;
    const { positions, normals, triangles } = flatTriangles(shapes);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    const material = new THREE.MeshStandardMaterial({ color: SAVED_LOOK.colour, metalness: 0, roughness: 0.8, transparent: true, opacity: SAVED_LOOK.opacity, depthWrite: true });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = SAVED_ORDER;
    this.group.add(mesh);
    this.counts = { bodies: shapes.length, triangles };
  }

  /** The box round what is drawn, as two corners; none when nothing is. */
  corners(): number[][] {
    const box = new THREE.Box3().setFromObject(this.group);
    return box.isEmpty() ? [] : [box.min.toArray(), box.max.toArray()];
  }

  private clear() {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.counts = { bodies: 0, triangles: 0 };
  }
}
