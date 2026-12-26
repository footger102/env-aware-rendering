import {
  Camera,
  Color,
  DoubleSide,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from 'three';

const resolution = 512;
const contactHeight = 0.32;

export function createContactShadow(renderer, bounds) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const halfWidth = (maxX - minX) / 2;
  const halfDepth = (maxZ - minZ) / 2;
  const target = new WebGLRenderTarget(resolution, resolution);
  const scratch = new WebGLRenderTarget(resolution, resolution, { depthBuffer: false });
  // Camera-up is +Z while the main floor plane's V axis is -Z.
  target.texture.repeat.y = -1;
  target.texture.offset.y = 1;

  const camera = new OrthographicCamera(-halfWidth, halfWidth, halfDepth, -halfDepth, 0.005, contactHeight + 0.02);
  camera.up.set(0, 0, 1);
  const casters = new Scene();
  casters.background = new Color(0x000000);
  const depthMaterial = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { floorY: { value: 0 }, contactHeight: { value: contactHeight } },
    vertexShader: `
      varying float vWorldY;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldY = worldPosition.y;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform float floorY;
      uniform float contactHeight;
      varying float vWorldY;
      void main() {
        // View from below the floor. Depth testing picks the closest geometry
        // in each column; a short height falloff suppresses seats and tops.
        float height = vWorldY - floorY;
        if (height < -0.002) discard;
        float mask = 1.0 - smoothstep(0.0, contactHeight, height);
        gl_FragColor = vec4(vec3(mask), 1.0);
      }
    `,
  });
  casters.overrideMaterial = depthMaterial;

  const blurCamera = new Camera();
  const blurScene = new Scene();
  const blur = new ShaderMaterial({
    uniforms: { maskMap: { value: target.texture }, stepUV: { value: new Vector2() } },
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D maskMap;
      uniform vec2 stepUV;
      varying vec2 vUv;
      void main() {
        // A separable five-tap binomial kernel, normalized to unit gain.
        float result = 0.375 * texture2D(maskMap, vUv).g;
        result += 0.25 * (texture2D(maskMap, vUv + stepUV).g + texture2D(maskMap, vUv - stepUV).g);
        result += 0.0625 * (texture2D(maskMap, vUv + 2.0 * stepUV).g + texture2D(maskMap, vUv - 2.0 * stepUV).g);
        gl_FragColor = vec4(vec3(result), 1.0);
      }
    `,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), blur);
  quad.frustumCulled = false;
  blurScene.add(quad);

  return {
    casters,
    texture: target.texture,
    render(floorY, softness) {
      camera.position.set(centerX, floorY - 0.015, centerZ);
      camera.lookAt(centerX, floorY + 1, centerZ);
      depthMaterial.uniforms.floorY.value = floorY;
      const radius = (0.8 + 0.45 * softness) / resolution;
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.render(casters, camera);

        blur.uniforms.maskMap.value = target.texture;
        blur.uniforms.stepUV.value.set(radius, 0);
        renderer.setRenderTarget(scratch);
        renderer.render(blurScene, blurCamera);

        blur.uniforms.maskMap.value = scratch.texture;
        blur.uniforms.stepUV.value.set(0, radius);
        renderer.setRenderTarget(target);
        renderer.render(blurScene, blurCamera);
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
  };
}
