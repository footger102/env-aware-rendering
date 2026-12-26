import {
  ACESFilmicToneMapping,
  Color,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';

export function createRenderer(viewport, { fov, cameraHeight, exposure }, prepareFrame) {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = new Color('#111920');
  const camera = new PerspectiveCamera(fov, 1, 0.03, 50);
  camera.position.set(0, cameraHeight, 0);
  camera.rotation.order = 'YXZ';
  viewport.append(renderer.domElement);

  let frame = 0;
  function invalidate() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      prepareFrame();
      renderer.render(scene, camera);
    });
  }

  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    invalidate();
  });
  observer.observe(viewport);

  return { renderer, scene, camera, invalidate };
}
