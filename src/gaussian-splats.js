import * as THREE from 'three';

const vertexShader = /* glsl */ `
  attribute vec3 aCenter;
  attribute vec3 aCovA;
  attribute vec3 aCovB;
  attribute vec3 aNormal;
  attribute vec3 aAlbedo;
  attribute float aOpacity;

  uniform vec2 uBufferSize;
  uniform vec3 uPointPosition;
  uniform vec3 uPointColor;
  uniform float uPointIntensity;
  uniform vec3 uAmbient;
  uniform bool uRelight;

  varying vec2 vGaussian;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    vGaussian = position.xy * 3.0;
    vColor = aAlbedo;
    vOpacity = aOpacity;

    vec4 viewCenter = viewMatrix * vec4(aCenter, 1.0);
    float depth = -viewCenter.z;
    if (depth <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    // Differentiate the perspective projection at the splat center, in pixels.
    // The view-matrix rows let us apply the world-space covariance directly.
    vec3 cameraX = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
    vec3 cameraY = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
    vec3 cameraZ = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
    vec2 focalPx = 0.5 * uBufferSize * vec2(projectionMatrix[0].x, projectionMatrix[1].y);
    vec3 jacobianX = (cameraX + (viewCenter.x / depth) * cameraZ) * (focalPx.x / depth);
    vec3 jacobianY = (cameraY + (viewCenter.y / depth) * cameraZ) * (focalPx.y / depth);
    mat3 covariance = mat3(
      aCovA.x, aCovA.y, aCovA.z,
      aCovA.y, aCovB.x, aCovB.y,
      aCovA.z, aCovB.y, aCovB.z
    );

    // Project Σ to the screen as J Σ Jᵀ, then find the ellipse axes.
    float xx = dot(jacobianX, covariance * jacobianX) + 0.35;
    float xy = dot(jacobianX, covariance * jacobianY);
    float yy = dot(jacobianY, covariance * jacobianY) + 0.35;
    float mid = 0.5 * (xx + yy);
    vec2 axisTerms = vec2(0.5 * (xx - yy), xy);
    float split = length(axisTerms);
    float angle = split > 0.000001 ? 0.5 * atan(axisTerms.y, axisTerms.x) : 0.0;
    vec2 major = vec2(cos(angle), sin(angle));
    vec2 minor = vec2(-major.y, major.x);
    vec2 offset = major * sqrt(mid + split) * vGaussian.x
                + minor * sqrt(max(mid - split, 0.35)) * vGaussian.y;

    vec4 clipCenter = projectionMatrix * viewCenter;
    gl_Position = clipCenter;
    gl_Position.xy += (2.0 * offset / uBufferSize) * clipCenter.w;

    if (uRelight) {
      vec3 toLight = uPointPosition - aCenter;
      float distanceSquared = dot(toLight, toLight);
      vec3 lightDirection = toLight * inversesqrt(max(distanceSquared, 0.0001));
      float diffuse = max(dot(aNormal, lightDirection), 0.0);
      float irradiance = diffuse * uPointIntensity / max(distanceSquared, 0.35);
      vColor *= uAmbient + uPointColor * irradiance;
    }
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vGaussian;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    float radiusSquared = dot(vGaussian, vGaussian);
    if (radiusSquared >= 9.0) discard;
    float alpha = vOpacity * exp(-0.5 * radiusSquared);
    alpha *= 1.0 - smoothstep(7.5, 9.0, radiusSquared);
    gl_FragColor = vec4(vColor, alpha);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createGaussianSplats(splats, pointLight, ambientLight) {
  const geometry = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(2, 2);
  geometry.setIndex(quad.index);
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.instanceCount = splats.length;

  const layouts = Object.entries({ aCenter: 3, aCovA: 3, aCovB: 3, aNormal: 3, aAlbedo: 3, aOpacity: 1 });
  const attributes = layouts.map(([name, size]) => {
    const data = new Float32Array(splats.length * size);
    for (let i = 0; i < splats.length; i++) data.set(splats[i][name], i * size);

    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(data.length), size);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return { name, data, attribute };
  });

  const uniforms = {
    uBufferSize: { value: new THREE.Vector2(1, 1) },
    uPointPosition: { value: pointLight.position },
    uPointColor: { value: pointLight.color },
    uPointIntensity: { value: pointLight.intensity },
    uAmbient: { value: ambientLight.color.clone().multiplyScalar(ambientLight.intensity) },
    uRelight: { value: true },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const centers = attributes.find(({ name }) => name === 'aCenter').data;
  const order = Uint32Array.from({ length: splats.length }, (_, i) => i);
  const depths = new Float32Array(splats.length);
  const previousAxis = new THREE.Vector3();
  const viewAxis = new THREE.Vector3();

  function sortForCamera(camera) {
    camera.updateMatrixWorld();
    const view = camera.matrixWorldInverse.elements;
    viewAxis.set(view[2], view[6], view[10]);
    if (previousAxis.equals(viewAxis)) return;
    previousAxis.copy(viewAxis);

    for (let index = 0; index < order.length; index++) {
      const offset = index * 3;
      depths[index] = viewAxis.x * centers[offset] + viewAxis.y * centers[offset + 1] + viewAxis.z * centers[offset + 2];
    }

    // With the camera looking down -Z, lower view-space Z is farther away.
    // The camera translation adds the same constant to every depth and cancels.
    order.sort((a, b) => depths[a] - depths[b]);
    for (const { data, attribute } of attributes) {
      const { array, itemSize } = attribute;
      for (let i = 0; i < order.length; i++) {
        const from = order[i] * itemSize;
        const to = i * itemSize;
        for (let component = 0; component < itemSize; component++) {
          array[to + component] = data[from + component];
        }
      }
      attribute.needsUpdate = true;
    }
  }

  return { mesh, uniforms, sortForCamera };
}
