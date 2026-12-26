import assert from 'node:assert/strict';
import { Box3, SphericalHarmonics3, Vector3 } from 'three';
import { buildFurniture } from '../src/procedural-furniture.js';
import { projectCubemap, rotateYaw } from '../src/spherical-harmonics.js';

const size = 32;
const faces = Array.from({ length: 6 }, () =>
  Float32Array.from({ length: size * size * 4 }, (_, i) => [1, 2, 3, 1][i % 4]));
const { sh, solidAngle } = projectCubemap(faces, size);
assert.ok(Math.abs(solidAngle - 4 * Math.PI) < 1e-10);
assert.ok(sh.coefficients.slice(1).every((coefficient) => coefficient.length() < 1e-12));

const source = new SphericalHarmonics3();
source.coefficients.forEach((value, i) => value.set(0.3 * Math.sin(i), i + 0.1, i * i * 0.13 - 1));
const rotated = new SphericalHarmonics3();
const angle = 0.77;
const up = new Vector3(0, 1, 0);
rotateYaw(source, angle, rotated);
for (let i = 0; i < 20; i++) {
  const direction = new Vector3(Math.cos(i), i * 0.2 - 1, Math.sin(i)).normalize();
  const expected = source.getAt(direction.clone().applyAxisAngle(up, -angle), new Vector3());
  const actual = rotated.getAt(direction, new Vector3());
  assert.ok(actual.distanceTo(expected) < 0.00005);
}

const dimensions = new Vector3(1.1, 1.35, 0.55);
for (const kind of ['table', 'shelf']) {
  const model = buildFurniture({
    kind, width: dimensions.x, height: dimensions.y, depth: dimensions.z,
    thickness: 0.05, shelves: 4, finish: 'oak',
  });
  const bounds = new Box3().setFromObject(model);
  assert.ok(bounds.getSize(new Vector3()).distanceTo(dimensions) < 1e-6);
  assert.ok(Math.abs(bounds.min.y) < 1e-6);
}
console.log('SH solid angle, SH yaw rotation, and metric procedural bounds passed.');
