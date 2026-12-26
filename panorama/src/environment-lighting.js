import {
  AmbientLight,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FloatType,
  HalfFloatType,
  LightProbe,
  MathUtils,
  NearestFilter,
  PMREMGenerator,
} from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { projectEnvironment, rotateYaw } from './spherical-harmonics.js';

export function createEnvironmentLighting(renderer, scene) {
  const ambient = new AmbientLight('#fff7ed');
  const key = new DirectionalLight('#fff1df');
  const probe = new LightProbe();
  probe.visible = false;
  scene.add(ambient, key, key.target, probe);

  let pmremTarget = null;
  let mode = 'conventional';
  let projection = null;
  let projectionMethod = 'sh';

  function applyMode() {
    const useEnvironment = mode === 'hdr' && pmremTarget !== null;
    const useProbe = mode === 'sh' && projection !== null;
    // Standard/Physical PBR already evaluate diffuse AND specular IBL from
    // this map. Comparison modes are exclusive, not layered approximations.
    scene.environment = useEnvironment ? pmremTarget.texture : null;
    ambient.visible = key.visible = !useEnvironment && !useProbe;
    probe.visible = useProbe;
  }

  function updateProbe() {
    if (projection) rotateYaw(projection[projectionMethod], scene.environmentRotation.y, probe.sh);
  }

  return {
    probe,
    async load(url) {
      const float = renderer.extensions.has('EXT_color_buffer_float');
      if (!float &&
          !renderer.extensions.has('EXT_color_buffer_half_float')) {
        throw new Error('HDR 조명에 필요한 부동소수점 렌더 타깃을 사용할 수 없습니다.');
      }
      const generator = new PMREMGenerator(renderer);
      let source;
      try {
        generator.compileEquirectangularShader();
        source = await new HDRLoader().setDataType(float ? FloatType : HalfFloatType).loadAsync(url);
        if (float && !renderer.extensions.has('OES_texture_float_linear')) {
          source.minFilter = source.magFilter = NearestFilter;
        }
        source.mapping = EquirectangularReflectionMapping;
        // r180 lays out roughness-filtered radiance in one CubeUV target;
        // the target, not this original equirectangular texture, stays live.
        const previousTarget = pmremTarget;
        pmremTarget = generator.fromEquirectangular(source);
        applyMode();
        previousTarget?.dispose();
        try {
          projection = await projectEnvironment(renderer, source, float ? Float32Array : Uint16Array);
          updateProbe();
          applyMode();
          return { projection };
        } catch (probeError) {
          // One unavailable HDR readback must not disable the working PMREM.
          return { projection: null, probeError };
        }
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
      updateProbe();
    },
    setIntensity(value) {
      scene.environmentIntensity = value;
      probe.intensity = value;
    },
    setProjectionMethod(method) {
      projectionMethod = method === 'reference' ? 'reference' : 'sh';
      updateProbe();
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
