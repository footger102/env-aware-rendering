import {
  ACESFilmicToneMapping,
  Color,
  MathUtils,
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
  renderer.info.autoReset = false;

  const scene = new Scene();
  scene.background = new Color('#111920');
  const camera = new PerspectiveCamera(fov, 1, 0.03, 50);
  camera.position.set(0, cameraHeight, 0);
  camera.rotation.order = 'YXZ';
  viewport.append(renderer.domElement);

  let frame = 0;
  let measuring = false;
  let frameObserver;
  let adaptiveCap = 0;
  let lastActiveFrame;
  let lastMotion = -Infinity;
  let misses = 0;
  let idleTimer;

  function applyPixelRatio(ratio) {
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  }
  function adapt(time) {
    if (!adaptiveCap || time - lastMotion > 230) return;
    const interval = time - (lastActiveFrame ?? time);
    lastActiveFrame = time;
    misses = interval > 25 ? misses + 1 : 0;
    if (misses >= 3) {
      // Lower fill cost only during sustained motion; the idle redraw is sharp.
      applyPixelRatio(Math.max(Math.min(0.65, adaptiveCap), renderer.getPixelRatio() * 0.82));
      misses = 0;
    }
  }
  function markMotion() {
    if (!adaptiveCap || measuring) return;
    const now = performance.now();
    if (now - lastMotion > 230) {
      lastActiveFrame = undefined;
      misses = 0;
    }
    lastMotion = now;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!adaptiveCap || measuring) return;
      applyPixelRatio(adaptiveCap);
      invalidate();
    }, 400);
  }
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (event.buttons & 1) markMotion();
  });
  renderer.domElement.addEventListener('wheel', markMotion, { passive: true });
  renderer.domElement.addEventListener('keydown', (event) => {
    if (event.key.startsWith('Arrow')) markMotion();
  });
  function draw() {
    const start = performance.now();
    renderer.info.reset();
    prepareFrame();
    renderer.render(scene, camera);
    const { calls, triangles } = renderer.info.render;
    return {
      calls,
      triangles,
      width: renderer.domElement.width,
      height: renderer.domElement.height,
      cpuMs: performance.now() - start,
    };
  }
  function invalidate() {
    if (frame || measuring) return;
    frame = requestAnimationFrame((time) => {
      frame = 0;
      adapt(time);
      const stats = draw();
      frameObserver?.(stats);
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

  async function measure({ view, signal, warmupMs = 500, sampleMs = 2000 }) {
    signal.throwIfAborted();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    measuring = true;
    const original = camera.rotation.clone();
    const originalFov = camera.fov;
    const width = renderer.domElement.width;
    const height = renderer.domElement.height;
    camera.fov = view.fov;
    camera.updateProjectionMatrix();
    try {
      return await new Promise((resolve, reject) => {
        let pending;
        let started;
        let previous;
        const samples = [];
        const stop = () => {
          cancelAnimationFrame(pending);
          reject(signal.reason);
        };
        function renderFrame(time) {
          started ??= time;
          if (renderer.domElement.width !== width || renderer.domElement.height !== height) {
            signal.removeEventListener('abort', stop);
            reject(new Error('창 크기가 변경됐습니다. 같은 해상도에서 다시 측정하세요.'));
            return;
          }
          try {
            const elapsed = time - started;
            // Perform the same continuous yaw sweep in every configuration.
            const yaw = view.yaw + 18 * Math.sin((elapsed - warmupMs) * 2 * Math.PI / sampleMs);
            camera.rotation.set(MathUtils.degToRad(view.pitch), MathUtils.degToRad(yaw), 0);
            const result = draw();
            if (elapsed >= warmupMs) {
              if (previous !== undefined) samples.push({ ...result, intervalMs: time - previous });
              previous = time;
            }
            if (elapsed >= warmupMs + sampleMs) {
              signal.removeEventListener('abort', stop);
              if (samples.length < 2) reject(new Error('측정 가능한 프레임이 부족합니다.'));
              else resolve(samples);
              return;
            }
            pending = requestAnimationFrame(renderFrame);
          } catch (error) {
            signal.removeEventListener('abort', stop);
            reject(error);
          }
        }
        signal.addEventListener('abort', stop, { once: true });
        pending = requestAnimationFrame(renderFrame);
      });
    } finally {
      measuring = false;
      camera.rotation.copy(original);
      camera.fov = originalFov;
      camera.updateProjectionMatrix();
      invalidate();
    }
  }

  return {
    renderer, scene, camera, invalidate, measure,
    observeFrames(observer) { frameObserver = observer; },
    setPixelRatio(ratio) {
      adaptiveCap = 0;
      clearTimeout(idleTimer);
      applyPixelRatio(ratio);
      invalidate();
    },
    setAdaptive(ratio) {
      adaptiveCap = ratio;
      lastMotion = -Infinity;
      lastActiveFrame = undefined;
      misses = 0;
      clearTimeout(idleTimer);
      applyPixelRatio(ratio);
      invalidate();
    },
  };
}
