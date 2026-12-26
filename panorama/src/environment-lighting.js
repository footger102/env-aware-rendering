import {
  AmbientLight,
  DirectionalLight,
  EquirectangularReflectionMapping,
  MathUtils,
  PMREMGenerator,
} from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export function createEnvironmentLighting(renderer, scene) {
  const ambient = new AmbientLight('#fff7ed');
  const key = new DirectionalLight('#fff1df');
  scene.add(ambient, key, key.target);

  let pmremTarget = null;
  let mode = 'conventional';

  function applyMode() {
    const useEnvironment = mode === 'hdr' && pmremTarget !== null;
    // Standard/Physical PBR already evaluate diffuse AND specular IBL from
    // this map. Comparison modes are exclusive, not layered approximations.
    scene.environment = useEnvironment ? pmremTarget.texture : null;
    ambient.visible = key.visible = !useEnvironment;
  }

  return {
    async load(url) {
      if (!renderer.extensions.has('EXT_color_buffer_float') &&
          !renderer.extensions.has('EXT_color_buffer_half_float')) {
        throw new Error('HDR 조명에 필요한 부동소수점 렌더 타깃을 사용할 수 없습니다.');
      }
      const generator = new PMREMGenerator(renderer);
      let source;
      try {
        generator.compileEquirectangularShader();
        source = await new HDRLoader().loadAsync(url);
        source.mapping = EquirectangularReflectionMapping;
        // r180 lays out roughness-filtered radiance in one CubeUV target;
        // the target, not this original equirectangular texture, stays live.
        const previousTarget = pmremTarget;
        pmremTarget = generator.fromEquirectangular(source);
        applyMode();
        previousTarget?.dispose();
      } finally {
        source?.dispose();
        generator.dispose();
      }
    },
    setMode(value) {
      mode = value;
      applyMode();
    },
    setHeading(degrees) {
      scene.environmentRotation.y = MathUtils.degToRad(degrees);
    },
    setIntensity(value) {
      scene.environmentIntensity = value;
    },
    setConventional({ ambientIntensity, keyIntensity, azimuth, elevation, color }) {
      ambient.intensity = ambientIntensity;
      key.intensity = keyIntensity;
      key.color.set(color);
      // Azimuth zero is +Z. Elevation raises the light toward +Y.
      const a = MathUtils.degToRad(azimuth);
      const e = MathUtils.degToRad(elevation);
      key.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(5);
    },
  };
}
