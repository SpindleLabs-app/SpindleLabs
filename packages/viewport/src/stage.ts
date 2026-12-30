// The ground the part stands on: a grid that fades out with distance instead of stopping at a hard square, a pool of
// light under the part and the soft shadow it casts, so it stands on something rather than hanging in the dark. All of
// it is drawn first and writes no depth, like the backdrop (viewer.ts GROUND_ORDER): it never covers the part or a sketch.
import * as THREE from "three";

/** How the ground's see-through parts are mixed in: as three's "transparent", but drawn with the solid things, in their
 *  renderOrder, so the part is always drawn over them. (three draws `transparent: true` after every solid thing, and the
 *  shadow would then lie on the part.) The picture's own opacity is left at 1, or the page would show through it. */
export const UNDER = { transparent: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;

/** How far the ground reaches from the origin, in mm, a line every GRID_STEP and a stronger one every GRID_MAJOR. */
export const GRID_REACH = 300;
export const GRID_STEP = 10;
export const GRID_MAJOR = 50;

/** How strong the ground is `r` mm from the origin: 1 near it, easing to 0 at GRID_REACH. */
export function groundFade(r: number): number {
  const t = Math.min(1, Math.max(0, r / GRID_REACH));
  return (1 - t * t) ** 2;
}

/** How strong the line `at` mm from the middle is: the middle pair 1, every GRID_MAJOR 0.9, the rest 0.45. */
export const lineStrength = (at: number): number => (at === 0 ? 1 : at % GRID_MAJOR === 0 ? 0.9 : 0.45);

/** The grid's points (pairs, on z = 0) and their colours with the fade as alpha (four numbers a point). */
export function gridLines(centre: number, lines: number): { points: Float32Array; colours: Float32Array } {
  const points: number[] = [];
  const colours: number[] = [];
  const c = new THREE.Color();
  const put = (x: number, y: number, at: number) => {
    c.setHex(at === 0 ? centre : lines);
    points.push(x, y, 0);
    colours.push(c.r, c.g, c.b, groundFade(Math.hypot(x, y)) * lineStrength(at));
  };
  for (let at = -GRID_REACH + GRID_STEP; at < GRID_REACH; at += GRID_STEP) {
    const half = Math.sqrt(GRID_REACH ** 2 - at ** 2);
    const pieces = Math.max(1, Math.ceil(half / 15));
    for (let i = -pieces; i < pieces; i++) {
      const [a, b] = [(i / pieces) * half, ((i + 1) / pieces) * half];
      put(at, a, at), put(at, b, at);
      put(a, at, at), put(b, at, at);
    }
  }
  return { points: new Float32Array(points), colours: new Float32Array(colours) };
}

/** The ground grid, on the XY plane. */
export function groundGrid(centre: number, lines: number): THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> {
  const made = gridLines(centre, lines);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(made.points, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(made.colours, 4));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, depthWrite: false, ...UNDER }));
}

export interface Footprint {
  /** The square the shadow's picture covers: its middle and half its side, in mm. */
  x: number;
  y: number;
  half: number;
  /** How strong it is: 1 for a part on the ground, falling to 0 for one its own size above it; 0 draws nothing. */
  strength: number;
}

/** Where the shadow of a part with these points falls on the ground (at height `ground`). */
export function footprint(positions: ArrayLike<number>, ground = 0): Footprint | null {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const v = positions[i];
    if (v < lo[i % 3]) lo[i % 3] = v;
    if (v > hi[i % 3]) hi[i % 3] = v;
  }
  const half = Math.max(hi[0] - lo[0], hi[1] - lo[1]) / 2;
  if (!(half > 0) || !Number.isFinite(half)) return null;
  const strength = hi[2] <= ground ? 0 : Math.min(1, Math.max(0, 1 - Math.max(0, lo[2] - ground) / (2 * half)));
  return { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, half: half * SHADOW_ROOM, strength };
}
/** Room round the part for the shadow's soft edge. */
export const SHADOW_ROOM = 1.5;
const SHADOW_PX = 128;
/** A part of more triangles than this has every n-th one drawn into its shadow, which is blurred anyway. */
export const SHADOW_TRIANGLES = 20000;

/** The part seen from above as one soft dark patch, or null where the page can't draw one. */
function shadowPicture(positions: ArrayLike<number>, indices: ArrayLike<number>, at: Footprint): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const sheet = (px: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = px;
    return { canvas, ctx: canvas.getContext?.("2d") ?? null };
  };
  const sharp = sheet(SHADOW_PX);
  if (!sharp.ctx) return null;
  const scale = SHADOW_PX / (2 * at.half);
  const step = 3 * Math.max(1, Math.ceil(indices.length / 3 / SHADOW_TRIANGLES));
  sharp.ctx.fillStyle = sharp.ctx.strokeStyle = "#000";
  sharp.ctx.beginPath();
  for (let i = 0; i + 2 < indices.length; i += step) {
    for (let k = 0; k < 3; k++) {
      const p = 3 * indices[i + k];
      const [x, y] = [(positions[p] - at.x + at.half) * scale, (at.half - positions[p + 1] + at.y) * scale];
      if (k === 0) sharp.ctx.moveTo(x, y);
      else sharp.ctx.lineTo(x, y);
    }
    sharp.ctx.closePath();
  }
  // Every triangle is its own path wound either way, so holes stay open and nothing cancels: the outline is stroked too, to close hairlines.
  sharp.ctx.fill("nonzero");
  sharp.ctx.stroke();
  // Blurred by drawing it small and back large a few times (Safari has no canvas filter).
  let from = sharp.canvas;
  for (const px of [48, 20, 48, SHADOW_PX]) {
    const next = sheet(px);
    if (!next.ctx) return null;
    next.ctx.imageSmoothingEnabled = true;
    next.ctx.imageSmoothingQuality = "high";
    next.ctx.drawImage(from, 0, 0, px, px);
    from = next.canvas;
  }
  return from;
}

/**
 * One flat colour laid over what is behind it, its strength from the disc's own fade or a picture's. The colour is
 * written as it is seen: three's own flat material works every pixel's colour out through two light curves, and over a
 * whole window that took a third of a frame on a computer without a graphics chip.
 */
function wash(fade: "disc" | "picture"): THREE.ShaderMaterial {
  const disc = fade === "disc";
  return new THREE.ShaderMaterial({
    uniforms: { ink: { value: new THREE.Color(0x000000) }, strength: { value: 0 }, map: { value: null } },
    vertexShader: disc
      ? "attribute float fade; varying float v; void main() { v = fade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
      : "varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: disc
      ? "uniform vec3 ink; uniform float strength; varying float v; void main() { gl_FragColor = vec4(ink, strength * v); }"
      : "uniform vec3 ink; uniform float strength; uniform sampler2D map; varying vec2 v; void main() { gl_FragColor = vec4(ink, strength * texture2D(map, v).a); }",
    depthWrite: false,
    depthTest: false,
    ...UNDER,
  });
}

/** The light under the part and its shadow; `show` moves them to a part, null puts the light back at the origin. */
export class Stage {
  readonly group = new THREE.Group();
  private pool: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  constructor(order: number) {
    // The pool: a disc fading from its middle to nothing at its rim, in rings so the fade is smooth.
    const [rings, spokes] = [8, 48];
    const at: number[] = [];
    const fades: number[] = [];
    const index: number[] = [];
    for (let r = 0; r <= rings; r++)
      for (let s = 0; s < spokes; s++) {
        const t = r / rings;
        const a = (2 * Math.PI * s) / spokes;
        at.push(t * Math.cos(a), t * Math.sin(a), 0);
        fades.push((1 - t * t) ** 2);
        if (r < rings) {
          const [p, q, u, v] = [r * spokes + s, r * spokes + ((s + 1) % spokes), (r + 1) * spokes + s, (r + 1) * spokes + ((s + 1) % spokes)];
          index.push(p, u, v, p, v, q);
        }
      }
    const disc = new THREE.BufferGeometry();
    disc.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    disc.setAttribute("fade", new THREE.Float32BufferAttribute(fades, 1));
    disc.setIndex(index);
    this.pool = new THREE.Mesh(disc, wash("disc"));
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), wash("picture"));
    this.pool.renderOrder = order - 0.2; // the light first, then the shadow in it, then the grid over both
    this.shadow.renderOrder = order - 0.1;
    this.shadow.visible = false;
    this.group.add(this.pool, this.shadow);
    this.show(null);
  }

  /** The theme's light and how strong it and the shadow are. */
  colour(light: number, glow: number, shade: number) {
    this.pool.material.uniforms.ink.value.setHex(light, THREE.LinearSRGBColorSpace); // as it is seen, not turned into light
    this.pool.material.uniforms.strength.value = glow;
    this.shade = shade;
    this.shadow.material.uniforms.strength.value = shade * this.strength;
  }
  private shade = 0;
  private strength = 0;

  /** `ground`: the height the part stands on, 0 unless a printer's plate is under it (plate.ts). */
  show(mesh: { positions: ArrayLike<number>; indices: ArrayLike<number> } | null, ground = 0) {
    this.group.position.z = ground;
    const at = mesh ? footprint(mesh.positions, ground) : null;
    this.pool.position.set(at?.x ?? 0, at?.y ?? 0, 0);
    this.pool.scale.setScalar(Math.max(140, 3 * (at?.half ?? 0)));
    this.shadow.material.uniforms.map.value?.dispose();
    this.shadow.material.uniforms.map.value = null;
    this.shadow.visible = false;
    this.strength = at?.strength ?? 0;
    const picture = mesh && at && at.strength > 0 ? shadowPicture(mesh.positions, mesh.indices, at) : null;
    if (!picture || !at) return;
    this.shadow.material.uniforms.map.value = new THREE.CanvasTexture(picture);
    this.shadow.material.uniforms.strength.value = this.shade * this.strength;
    this.shadow.position.set(at.x, at.y, 0);
    this.shadow.scale.setScalar(at.half);
    this.shadow.visible = true;
  }
}
