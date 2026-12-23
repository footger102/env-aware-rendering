import { Color, Vector3 } from 'three';

const TURN = 2 * Math.PI;

function knotCenter(t) {
  const radius = 0.91 + 0.35 * Math.cos(3 * t);
  return new Vector3(radius * Math.cos(2 * t), 1.71 + radius * Math.sin(2 * t), 0.43 * Math.sin(3 * t));
}

export function createSampleScene() {
  const splats = [];

  // The tangent axes and the shorter normal axis define a true 3D covariance.
  function addSplat(center, tangent, bitangent, normal, scale, albedo, opacity) {
    const variance = scale.map((sigma) => sigma * sigma);
    const cov = (a, b) => (
      variance[0] * tangent[a] * tangent[b]
      + variance[1] * bitangent[a] * bitangent[b]
      + variance[2] * normal[a] * normal[b]
    );

    splats.push({
      aCenter: center.toArray(),
      aCovA: [cov('x', 'x'), cov('x', 'y'), cov('x', 'z')],
      aCovB: [cov('y', 'y'), cov('y', 'z'), cov('z', 'z')],
      aNormal: normal.toArray(),
      aAlbedo: albedo.toArray(),
      aOpacity: [opacity],
    });
  }

  const xAxis = new Vector3(1, 0, 0);
  const yAxis = new Vector3(0, 1, 0);
  const zAxis = new Vector3(0, 0, 1);
  const color = new Color();
  const coolTeal = new Color('#258c8b');
  const paleTeal = new Color('#78d6b2');

  for (let ring = 0; ring < 256; ring++) {
    const t = ring * TURN / 256;
    const center = knotCenter(t);
    const derivative = knotCenter(t + 0.001).sub(knotCenter(t - 0.001)).multiplyScalar(500);
    const lengthStep = derivative.length() * TURN / 256;
    const tangent = derivative.normalize();
    const radial = new Vector3().crossVectors(zAxis, tangent).normalize();
    const binormal = new Vector3().crossVectors(tangent, radial);

    for (let segment = 0; segment < 24; segment++) {
      const angle = (segment + 0.5 * (ring % 2)) * TURN / 24;
      const normal = radial.clone().multiplyScalar(Math.cos(angle)).addScaledVector(binormal, Math.sin(angle));
      const aroundTube = new Vector3().crossVectors(tangent, normal);
      const grain = Math.sin(71 * t + 11 * angle) * Math.cos(37 * t - 7 * angle);
      const radius = 0.226 + 0.037 * Math.cos(3 * t - 0.5) + 0.004 * grain;
      const point = center.clone().addScaledVector(normal, radius);
      const hue = 0.44 + 0.23 * Math.sin(2 * t + 0.7) + 0.10 * grain + 0.09 * Math.sin(5 * angle + 6 * t);
      color.copy(coolTeal).lerp(paleTeal, hue);
      addSplat(point, tangent, aroundTube, normal, [lengthStep * 0.84 + 0.013, 0.038, 0.012], color, 0.85);
    }
  }

  const baseRadius = 1.42;
  const baseTop = 0.25;
  const baseColor = new Color('#475e6e');
  const edgeColor = new Color('#6f8990');

  for (let row = 0; row <= 7; row++) {
    const y = row * baseTop / 7;
    const radius = baseRadius - 0.035 * Math.pow(Math.abs(2 * y / baseTop - 1), 3);
    for (let segment = 0; segment < 118; segment++) {
      const angle = (segment + 0.5 * (row % 2)) * TURN / 118;
      const normal = new Vector3(Math.cos(angle), 0, Math.sin(angle));
      const tangent = new Vector3(-normal.z, 0, normal.x);
      const point = normal.clone().multiplyScalar(radius).addScaledVector(yAxis, y);
      color.copy(baseColor).lerp(edgeColor, row === 6 ? 0.46 : 0.11 + 0.07 * Math.sin(19 * angle + row));
      addSplat(point, tangent, yAxis, normal, [0.050, 0.029, 0.013], color, 0.83);
    }
  }

  for (let ring = 0; ring <= 22; ring++) {
    const radius = (baseRadius - 0.035) * ring / 22;
    const segments = Math.max(1, Math.ceil(TURN * radius / 0.070));
    for (let segment = 0; segment < segments; segment++) {
      const angle = (segment + 0.5 * (ring % 2)) * TURN / segments;
      const point = new Vector3(radius * Math.cos(angle), baseTop, radius * Math.sin(angle));
      const grain = 0.22 + 0.17 * Math.sin(31 * point.x + 11 * point.z) * Math.sin(16 * point.z);
      color.copy(baseColor).lerp(edgeColor, grain);
      addSplat(point, xAxis, zAxis, yAxis, [0.050, 0.050, 0.010], color, 0.81);
    }
  }

  const floorColor = new Color('#283d49');
  const gridColor = new Color('#3e5760');
  for (let row = -38; row <= 38; row++) {
    for (let column = -38; column <= 38; column++) {
      const x = column * 0.149 + 0.026 * Math.sin(9 * row + 4 * column);
      const z = row * 0.149 + 0.026 * Math.cos(7 * column + 4 * row);
      const radius = Math.hypot(x, z);
      if (radius > 5.55 || radius < 1.32) continue;

      const point = new Vector3(x, -0.027, z);
      const weave = 0.12 * Math.sin(row * 2.73 + column * 1.58);
      const grid = row % 7 === 0 || column % 7 === 0 ? 0.43 : 0.16;
      const fade = Math.min(1, (5.55 - radius) / 1.8);
      color.copy(floorColor).lerp(gridColor, grid + weave);
      addSplat(point, xAxis, zAxis, yAxis, [0.106, 0.106, 0.009], color, 0.77 * fade);
    }
  }

  return splats;
}
