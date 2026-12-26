import { MathUtils } from 'three';

const walkKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);
const walkSpeed = 1.45; // Meters per second.
const turnSpeed = 1.6;
const lookSensitivity = 0.003;
const pitchLimit = Math.PI * 0.48;

export function createWalkControls(camera, canvas, bounds, requestRender) {
  camera.rotation.reorder('YXZ');
  const startPosition = camera.position.clone();
  const startRotation = camera.rotation.clone();
  const keys = new Set();
  let enabled = false;
  let previousFrame;
  let pointer = null;

  function stopInput() {
    keys.clear();
    previousFrame = undefined;
    if (pointer && canvas.hasPointerCapture(pointer.id)) canvas.releasePointerCapture(pointer.id);
    pointer = null;
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!enabled || pointer || event.button !== 0 || !event.isPrimary) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });

  canvas.addEventListener('pointermove', (event) => {
    if (pointer?.id !== event.pointerId) return;
    camera.rotation.y -= (event.clientX - pointer.x) * lookSensitivity;
    camera.rotation.x = MathUtils.clamp(
      camera.rotation.x - (event.clientY - pointer.y) * lookSensitivity,
      -pitchLimit,
      pitchLimit,
    );
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    requestRender();
  });

  // Pointer-up and cancellation both implicitly release capture.
  canvas.addEventListener('lostpointercapture', (event) => {
    if (pointer?.id === event.pointerId) pointer = null;
  });

  canvas.addEventListener('keydown', (event) => {
    if (!enabled || !walkKeys.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (keys.has(event.code)) return;
    if (!keys.size) previousFrame = performance.now();
    keys.add(event.code);
    requestRender();
  });

  canvas.addEventListener('keyup', (event) => {
    if (keys.delete(event.code)) event.preventDefault();
    if (!keys.size) previousFrame = undefined;
  });

  canvas.addEventListener('blur', stopInput);
  window.addEventListener('blur', stopInput);

  return {
    setEnabled(nextEnabled) {
      enabled = nextEnabled;
      canvas.tabIndex = enabled ? 0 : -1;
      if (!enabled) stopInput();
    },

    reset() {
      stopInput();
      camera.position.copy(startPosition);
      camera.rotation.copy(startRotation);
      requestRender();
    },

    update(time) {
      if (!keys.size) return;
      const delta = MathUtils.clamp((time - previousFrame) / 1000, 0, 0.05);
      previousFrame = time;

      const turn = Number(keys.has('ArrowLeft')) - Number(keys.has('ArrowRight'));
      camera.rotation.y += turn * turnSpeed * delta;

      const forward = Number(keys.has('KeyW') || keys.has('ArrowUp'))
        - Number(keys.has('KeyS') || keys.has('ArrowDown'));
      const right = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
      if (forward || right) {
        // Keep movement parallel to the floor even when looking up or down.
        const distance = walkSpeed * delta / Math.hypot(forward, right);
        const sinYaw = Math.sin(camera.rotation.y);
        const cosYaw = Math.cos(camera.rotation.y);
        const x = camera.position.x + (right * cosYaw - forward * sinYaw) * distance;
        const z = camera.position.z - (right * sinYaw + forward * cosYaw) * distance;
        camera.position.x = MathUtils.clamp(x, bounds.minX, bounds.maxX);
        camera.position.z = MathUtils.clamp(z, bounds.minZ, bounds.maxZ);
      }

      requestRender();
    },
  };
}
