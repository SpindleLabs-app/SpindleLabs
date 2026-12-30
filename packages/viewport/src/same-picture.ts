/**
 * What a scene draws, as two numbers: equal while nothing in it changed, so a still view needn't be drawn again.
 *
 * A view that drew every page frame of a scene nobody touched cost a computer without a graphics chip nearly all its
 * time (37 ms a frame), and everything else on the page waited behind it. three.js has no word for "this changed", so
 * every shown thing's place, shape and look is read and mixed into one number each frame: a fraction of a millisecond.
 * viewer.ts still draws now and then (quiet-frames.ts `quietPause`), so a change this doesn't know of shows late, never never.
 */
import type * as THREE from "three";

const scratch = new Float64Array(1);
const bits = new Uint32Array(scratch.buffer);

/** Two 32-bit lanes mixed in different ways: two different pictures read as one about once in 2^64. */
class Mix {
  a = 0x811c9dc5;
  b = 0x9e3779b9;
  number(x: number) {
    scratch[0] = x;
    this.a = Math.imul(this.a ^ bits[0], 0x01000193);
    this.a = Math.imul(this.a ^ (this.a >>> 15) ^ bits[1], 0x01000193);
    this.b = Math.imul(this.b ^ bits[1], 0x85ebca6b);
    this.b = Math.imul(this.b ^ (this.b >>> 13) ^ bits[0], 0xc2b2ae35);
  }
  /** A number, a yes or no, or one of three.js's own values; anything else (a name, a function, plain data) isn't drawn. */
  value(v: unknown) {
    if (typeof v === "number") return this.number(v);
    if (typeof v === "boolean") return this.number(v ? 1 : 0);
    if (v === null || v === undefined) return this.number(-1);
    if (typeof v !== "object") return;
    if (Array.isArray(v)) {
      this.number(v.length);
      for (const x of v) this.value(x);
      return;
    }
    const o = v as Partial<{ isColor: boolean; r: number; g: number; b: number; isTexture: boolean; id: number; version: number; normal: THREE.Vector3; constant: number; x: number; y: number; z: number; w: number; elements: number[] }>;
    if (o.isColor) {
      this.number(o.r!);
      this.number(o.g!);
      this.number(o.b!);
    } else if (o.isTexture) {
      this.number(o.id!);
      this.number(o.version!);
    } else if (o.elements) for (const x of o.elements) this.number(x);
    else if (o.normal && o.constant !== undefined) {
      this.value(o.normal); // a cutting plane
      this.number(o.constant);
    } else if (o.x !== undefined) {
      this.number(o.x);
      this.number(o.y!);
      this.number(o.z ?? 0);
      this.number(o.w ?? 0);
    }
  }
}

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function shape(mix: Mix, geometry: THREE.BufferGeometry) {
  mix.number(geometry.id);
  mix.number(geometry.drawRange.start);
  mix.number(geometry.drawRange.count);
  mix.number((geometry as Partial<THREE.InstancedBufferGeometry>).instanceCount ?? -1);
  if (geometry.index) {
    mix.number(geometry.index.count);
    mix.number(geometry.index.version);
  }
  for (const key in geometry.attributes) {
    const at = geometry.attributes[key] as Attribute;
    mix.number(at.count);
    mix.number("data" in at && !("version" in at) ? (at as THREE.InterleavedBufferAttribute).data.version : (at as THREE.BufferAttribute).version);
  }
}

function look(mix: Mix, material: THREE.Material) {
  for (const key of Object.keys(material)) {
    if (key === "uniforms") for (const u of Object.values((material as THREE.ShaderMaterial).uniforms)) mix.value(u.value);
    else mix.value((material as unknown as Record<string, unknown>)[key]);
  }
  mix.number(material.version);
}

function thing(mix: Mix, object: THREE.Object3D) {
  mix.number(object.visible ? object.id : -object.id);
  if (!object.visible) return;
  mix.number(object.renderOrder);
  if (object.matrixAutoUpdate) {
    mix.value(object.position);
    const { x, y, z, w } = object.quaternion;
    for (const n of [x, y, z, w]) mix.number(n);
    mix.value(object.scale);
  } else mix.value(object.matrix);
  const { geometry, material, count, instanceMatrix, instanceColor } = object as Partial<THREE.InstancedMesh>;
  if (geometry) shape(mix, geometry);
  if (material) for (const m of Array.isArray(material) ? material : [material]) look(mix, m);
  if (instanceMatrix) {
    mix.number(count!);
    mix.number(instanceMatrix.version);
    mix.number(instanceColor?.version ?? -1);
  }
  const lit = object as Partial<THREE.HemisphereLight> & Partial<THREE.Scene>;
  if (lit.isLight) for (const v of [lit.color, lit.groundColor, lit.intensity]) mix.value(v);
  if (lit.isScene) for (const v of [lit.environment, lit.environmentIntensity, lit.background]) mix.value(v);
  for (const child of object.children) thing(mix, child);
}

/** What these scenes draw, seen by one camera: the same words for the same picture. */
export function pictureKey(roots: readonly THREE.Object3D[]): string {
  const mix = new Mix();
  for (const root of roots) thing(mix, root);
  return `${mix.a >>> 0} ${mix.b >>> 0}`;
}
