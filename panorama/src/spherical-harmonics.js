import { DataUtils, SphericalHarmonics3, Vector3, WebGLCubeRenderTarget } from 'three';
import { LightProbeGenerator } from 'three/addons/lights/LightProbeGenerator.js';

const SIZE = 32;
const c0 = 0.28209479177387814;
const c1 = 0.4886025119029199;
const c2 = 1.0925484305920792;
const c3 = 0.31539156525252005;
const c4 = c2 / 2;

export const basisNames = ['Y₀₀', 'Y₁⁻¹', 'Y₁⁰', 'Y₁¹', 'Y₂⁻²', 'Y₂⁻¹', 'Y₂⁰', 'Y₂¹', 'Y₂²'];

export function evaluateBasis(x, y, z, basis) {
  basis[0] = c0;
  basis[1] = c1 * y;
  basis[2] = c1 * z;
  basis[3] = c1 * x;
  basis[4] = c2 * x * y;
  basis[5] = c2 * y * z;
  basis[6] = c3 * (3 * z * z - 1);
  basis[7] = c2 * x * z;
  basis[8] = c4 * (x * x - y * y);
}

function faceDirection(face, u, v, out) {
  // r180's WebGL CubeCamera, GL readback origin at the bottom-left.
  switch (face) {
    case 0: return out.set(1, v, u);
    case 1: return out.set(-1, v, -u);
    case 2: return out.set(-u, 1, -v);
    case 3: return out.set(-u, -1, v);
    case 4: return out.set(-u, v, 1);
    default: return out.set(u, v, -1);
  }
}

function cornerArea(u, v) {
  return Math.atan2(u * v, Math.sqrt(1 + u * u + v * v));
}

export function projectCubemap(faces, size) {
  const sh = new SphericalHarmonics3();
  const basis = new Float64Array(9);
  const direction = new Vector3();
  let solidAngle = 0;
  for (const [face, pixels] of faces.entries()) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = 2 * x / size - 1;
        const v = 2 * y / size - 1;
        const step = 2 / size;
        // The signed area at each projected corner gives the exact solid
        // angle of a texel's spherical quadrilateral, not equal-area pixels.
        const weight = cornerArea(u + step, v + step) - cornerArea(u, v + step)
          - cornerArea(u + step, v) + cornerArea(u, v);
        solidAngle += weight;
        faceDirection(face, u + step / 2, v + step / 2, direction).normalize();
        evaluateBasis(direction.x, direction.y, direction.z, basis);
        const pixel = (y * size + x) * 4;
        const r = pixels[pixel];
        const g = pixels[pixel + 1];
        const b = pixels[pixel + 2];
        for (let k = 0; k < 9; k++) {
          const value = weight * basis[k];
          const coefficient = sh.coefficients[k];
          coefficient.x += r * value;
          coefficient.y += g * value;
          coefficient.z += b * value;
        }
      }
    }
  }
  return { sh, solidAngle };
}

function compareCoefficients(a, b) {
  let error = 0;
  let energy = 0;
  let max = 0;
  for (let i = 0; i < 9; i++) {
    const difference = a.coefficients[i].distanceTo(b.coefficients[i]);
    error += difference * difference;
    energy += b.coefficients[i].lengthSq();
    max = Math.max(max, difference);
  }
  return { relativeRms: Math.sqrt(error / Math.max(energy, 1e-12)), max };
}

export async function projectEnvironment(renderer, source, FloatBuffer) {
  const cube = new WebGLCubeRenderTarget(SIZE);
  try {
    cube.fromEquirectangularTexture(renderer, source);
    const faces = [];
    for (let face = 0; face < 6; face++) {
      const pixels = new FloatBuffer(SIZE * SIZE * 4);
      const result = await renderer.readRenderTargetPixelsAsync(cube, 0, 0, SIZE, SIZE, pixels, face);
      if (!result) throw new Error('Could not read the HDR cubemap.');
      faces.push(pixels);
    }
    const linear = FloatBuffer === Uint16Array
      ? faces.map((pixels) => Float32Array.from(pixels, DataUtils.fromHalfFloat))
      : faces;
    const { sh, solidAngle } = projectCubemap(linear, SIZE);
    if (!Number.isFinite(sh.coefficients[0].lengthSq()) || sh.coefficients[0].lengthSq() === 0) {
      throw new Error('HDR cubemap readback returned no usable radiance.');
    }

    // LightProbeGenerator r180 addresses these render-target texels with
    // both face axes reversed relative to CubeCamera's GL readback. Adapt
    // the cached input layout so both integrations see the same directions.
    const referenceReader = {
      isWebGLRenderer: true,
      coordinateSystem: renderer.coordinateSystem,
      async readRenderTargetPixelsAsync(_target, _x, _y, width, height, output, face) {
        const input = faces[face];
        const count = width * height;
        for (let i = 0; i < count; i++) {
          const start = (count - 1 - i) * 4;
          output.set(input.subarray(start, start + 4), i * 4);
        }
        return output;
      },
    };
    const { sh: reference } = await LightProbeGenerator.fromCubeRenderTarget(referenceReader, cube);
    return { sh, reference, solidAngle, size: SIZE, ...compareCoefficients(sh, reference) };
  } finally {
    cube.dispose();
  }
}

export function rotateYaw(source, angle, target) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const a = source.coefficients;
  const b = target.coefficients;
  b[0].copy(a[0]);
  b[1].copy(a[1]);
  for (let channel = 0; channel < 3; channel++) {
    const x = a[3].getComponent(channel);
    const z = a[2].getComponent(channel);
    b[3].setComponent(channel, c * x + s * z);
    b[2].setComponent(channel, -s * x + c * z);

    // Band 2 is a traceless quadratic n^T M n. Rotate the tensor as R M R^T
    // and extract coefficients in the same basis, without resampling the HDR.
    const l6 = a[6].getComponent(channel);
    const l8 = a[8].getComponent(channel);
    const xx = -c3 * l6 + c4 * l8;
    const yy = -c3 * l6 - c4 * l8;
    const zz = 2 * c3 * l6;
    const xy = c4 * a[4].getComponent(channel);
    const yz = c4 * a[5].getComponent(channel);
    const xz = c4 * a[7].getComponent(channel);
    const nextXX = c * c * xx + 2 * c * s * xz + s * s * zz;
    const nextZZ = s * s * xx - 2 * c * s * xz + c * c * zz;
    b[4].setComponent(channel, (c * xy + s * yz) / c4);
    b[5].setComponent(channel, (-s * xy + c * yz) / c4);
    b[6].setComponent(channel, nextZZ / (2 * c3));
    b[7].setComponent(channel, (c * s * (zz - xx) + (c * c - s * s) * xz) / c4);
    b[8].setComponent(channel, (nextXX - yy) / (2 * c4));
  }
}

export const irradianceGLSL = `
  vec3 evaluateIrradiance(vec3 n, vec3 sh[9]) {
    // Cosine convolution multiplies SH bands 0, 1, 2 by pi, 2*pi/3, pi/4.
    vec3 constantBand = ${c0} * sh[0];
    vec3 linearBand = ${c1} * (sh[1] * n.y + sh[2] * n.z + sh[3] * n.x);
    vec3 quadraticBand = ${c2} * (sh[4] * n.x * n.y + sh[5] * n.y * n.z + sh[7] * n.x * n.z)
      + ${c3} * sh[6] * (3.0 * n.z * n.z - 1.0) + ${c4} * sh[8] * (n.x * n.x - n.y * n.y);
    return PI * (constantBand + (2.0 / 3.0) * linearBand + 0.25 * quadraticBand);
  }
`;
