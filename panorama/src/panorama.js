import {
  BufferGeometry,
  EquirectangularReflectionMapping,
  Euler,
  Float32BufferAttribute,
  MathUtils,
  Matrix4,
  Mesh,
  RepeatWrapping,
  ShaderMaterial,
} from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export async function loadPanorama(scene, camera, url) {
  async function readTexture(path, fresh) {
    const address = new URL(path, document.baseURI);
    if (fresh) address.searchParams.set('measurement', crypto.randomUUID?.() ?? Date.now());
    const started = performance.now();
    const texture = await new HDRLoader().loadAsync(address.href);
    texture.mapping = EquirectangularReflectionMapping;
    texture.wrapS = RepeatWrapping;
    texture.needsUpdate = true;
    return { texture, ms: performance.now() - started };
  }
  let { texture, ms: initialMs } = await readTexture(url, false);
  let latest = 0;

  // A single clip-space triangle samples the HDR directly. Scene.background
  // would cache a second copy as a large cubemap in WebGLRenderer r180.
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const sourceFromWorld = new Matrix4();
  const material = new ShaderMaterial({
    uniforms: {
      panorama: { value: texture },
      inverseProjection: { value: camera.projectionMatrixInverse },
      cameraWorld: { value: camera.matrixWorld },
      sourceFromWorld: { value: sourceFromWorld },
    },
    vertexShader: `
      uniform mat4 inverseProjection;
      uniform mat4 cameraWorld;
      uniform mat4 sourceFromWorld;
      varying vec3 vSourceRay;

      void main() {
        // Unproject to a camera-space ray, then use rotation only: the
        // photograph is infinitely distant and cannot exhibit parallax.
        vec3 viewRay = (inverseProjection * vec4(position.xy, 1.0, 1.0)).xyz;
        vSourceRay = mat3(sourceFromWorld) * mat3(cameraWorld) * viewRay;
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }
    `,
    fragmentShader: `
      #include <common>
      uniform sampler2D panorama;
      varying vec3 vSourceRay;

      void main() {
        // Use the same longitude/latitude convention as Three's PMREM pass.
        vec2 uv = equirectUv(normalize(vSourceRay));
        gl_FragColor = vec4(texture2D(panorama, uv).rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const background = new Mesh(geometry, material);
  background.name = 'Distant scene · HDR panorama';
  background.frustumCulled = false;
  background.renderOrder = -100;
  scene.add(background);

  const yaw = new Euler();
  return {
    initialMs,
    async setSource(path, { fresh = false } = {}) {
      const ticket = ++latest;
      const next = await readTexture(path, fresh);
      if (ticket !== latest) {
        next.texture.dispose();
        return null;
      }
      material.uniforms.panorama.value = next.texture;
      texture.dispose();
      texture = next.texture;
      return next.ms;
    },
    setHeading(degrees) {
      // Sample with the inverse rotation, matching Scene.environmentRotation.
      yaw.y = -MathUtils.degToRad(degrees);
      sourceFromWorld.makeRotationFromEuler(yaw);
    },
  };
}
