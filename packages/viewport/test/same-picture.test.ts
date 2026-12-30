// What a scene draws as one short key (same-picture.ts): the same while nothing changed, another for each single thing
// that can: a view that stays still is drawn again only when its key is another.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { pictureKey } from "../src/same-picture.ts";

function made() {
  const scene = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), new THREE.MeshStandardMaterial({ color: 0x8899aa, clippingPlanes: [new THREE.Plane(new THREE.Vector3(1, 0, 0), 5)] }));
  const lines = new LineSegments2(new LineSegmentsGeometry().setPositions([0, 0, 0, 1, 1, 1]), new LineMaterial({ color: 0x223344, linewidth: 1 }));
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial({ uniforms: { ink: { value: new THREE.Color(1, 0, 0) }, strength: { value: 0.5 }, map: { value: null } } }));
  const many = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 4, 2), new THREE.MeshBasicMaterial(), 3);
  const placed = new THREE.Mesh(box.geometry, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial({ transparent: true })]);
  placed.matrixAutoUpdate = false;
  const lamp = new THREE.DirectionalLight(0xffffff, 1);
  const sky = new THREE.HemisphereLight(0xffffff, 0x111111, 0.1);
  const group = new THREE.Group().add(box, lines, wash, many, placed);
  scene.add(group, lamp, sky);
  return { scene, group, box, lines, wash, many, placed, lamp, sky };
}
type Made = ReturnType<typeof made>;

const changes: Record<string, (m: Made) => void> = {
  "moved a nanometre": (m) => void (m.box.position.x += 1e-6),
  turned: (m) => void m.box.rotateZ(0.001),
  "a group scaled": (m) => void m.group.scale.setScalar(1.001),
  hidden: (m) => void (m.box.visible = false),
  "a group hidden": (m) => void (m.group.visible = false),
  "drawn in another order": (m) => void (m.box.renderOrder = 1),
  "a new shape": (m) => void (m.box.geometry = new THREE.BoxGeometry(1, 2, 3)),
  "points moved in place": (m) => void (m.box.geometry.attributes.position.needsUpdate = true),
  "thick lines' points changed in place": (m) => void ((m.lines.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data.needsUpdate = true),
  "fewer triangles": (m) => m.box.geometry.setDrawRange(0, 6),
  "another colour": (m) => void m.box.material.color.setHex(0x8899ab),
  "lit up": (m) => void m.box.material.emissive.setHex(0x000001),
  "see-through": (m) => void (m.box.material.opacity = 0.99),
  "from both sides": (m) => void (m.box.material.side = THREE.DoubleSide),
  "cut elsewhere": (m) => void (m.box.material.clippingPlanes![0].constant = 4),
  "cut the other way": (m) => void m.box.material.clippingPlanes![0].normal.set(-1, 0, 0),
  "no longer cut": (m) => void (m.box.material.clippingPlanes = []),
  "a picture on it": (m) => void (m.box.material.map = new THREE.Texture()),
  "a material told to update": (m) => void (m.box.material.needsUpdate = true),
  "thicker lines": (m) => void (m.lines.material.linewidth = 2),
  "a line's colour": (m) => void m.lines.material.color.setHex(0x223345),
  "a wash's strength": (m) => void (m.wash.material.uniforms.strength.value = 0.6),
  "a wash's picture": (m) => void (m.wash.material.uniforms.map.value = new THREE.Texture()),
  "one of many moved": (m) => void (m.many.instanceMatrix.needsUpdate = true),
  "fewer of many": (m) => void (m.many.count = 2),
  "one of many coloured": (m) => m.many.setColorAt(0, new THREE.Color(1, 0, 0)),
  "placed by hand": (m) => void m.placed.matrix.makeTranslation(0, 0, 1),
  "the second of two looks": (m) => void ((m.placed.material as THREE.Material[])[1].opacity = 0.5),
  "a lamp's strength": (m) => void (m.lamp.intensity = 1.1),
  "a lamp moved": (m) => void m.lamp.position.set(1, 0, 0),
  "the light off the ground": (m) => void m.sky.groundColor.setHex(0x121212),
  "the room": (m) => void (m.scene.environment = new THREE.Texture()),
  "the room's strength": (m) => void (m.scene.environmentIntensity = 0.6),
  "something added": (m) => void m.group.add(new THREE.Group()),
  "something taken away": (m) => void m.group.remove(m.box),
  "the order of two": (m) => void m.group.children.reverse(),
};

test("the same scene untouched has the same key, asked any number of times", () => {
  const { scene } = made();
  const key = pictureKey([scene]);
  for (let i = 0; i < 5; i++) assert.equal(pictureKey([scene]), key);
});

for (const [name, change] of Object.entries(changes))
  test(`another key: ${name}`, () => {
    const m = made();
    const before = pictureKey([m.scene]);
    change(m);
    const after = pictureKey([m.scene]);
    assert.notEqual(after, before);
    assert.equal(pictureKey([m.scene]), after, "and it stays");
  });

test("what is hidden isn't read: a change to it, or in it, is no change to the picture", () => {
  const m = made();
  m.group.visible = false;
  const key = pictureKey([m.scene]);
  m.box.position.x = 9;
  m.box.material.color.setHex(0xff0000);
  assert.equal(pictureKey([m.scene]), key);
  m.group.visible = true;
  assert.notEqual(pictureKey([m.scene]), key);
});

test("seeded: 20,000 small moves of one thing, no two alike", () => {
  let seed = 1230;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const m = made();
  const keys = new Set<string>();
  for (let i = 0; i < 20000; i++) {
    m.box.position.set(random() * 100, random(), random() * 1e-3);
    keys.add(pictureKey([m.scene]));
  }
  assert.equal(keys.size, 20000);
});
