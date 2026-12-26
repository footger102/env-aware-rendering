import { MathUtils } from 'three';
import { updateRange } from './ui.js';

const pitchLimit = MathUtils.degToRad(88);
const dragSensitivity = 0.004;
const arrowStep = MathUtils.degToRad(4);
const arrowTurns = {
  ArrowUp: [0, arrowStep],
  ArrowDown: [0, -arrowStep],
  ArrowLeft: [arrowStep, 0],
  ArrowRight: [-arrowStep, 0],
};

export function createPanoramaControls(camera, canvas, fovInput, defaults, invalidate) {
  let enabled = false;
  let drag = null;
  canvas.tabIndex = -1;

  function setFov(value) {
    camera.fov = MathUtils.clamp(value, Number(fovInput.min), Number(fovInput.max));
    fovInput.value = String(Math.round(camera.fov));
    camera.updateProjectionMatrix();
    updateRange(fovInput, '°');
    invalidate();
  }

  function reset() {
    camera.rotation.set(MathUtils.degToRad(defaults.pitch), MathUtils.degToRad(defaults.yaw), 0);
    setFov(defaults.fov);
  }

  function rotate(yaw, pitch) {
    camera.rotation.y += yaw;
    camera.rotation.x = MathUtils.clamp(camera.rotation.x + pitch, -pitchLimit, pitchLimit);
    invalidate();
  }

  function releaseDrag() {
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = null;
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!enabled || event.button !== 0 || !event.isPrimary) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  window.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    if (!(event.buttons & 1)) {
      releaseDrag();
      return;
    }
    // Grab the image and rotate around its capture center; never orbit a target.
    rotate((event.clientX - drag.x) * dragSensitivity, (event.clientY - drag.y) * dragSensitivity);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  function finishDrag(event) {
    if (drag?.id === event.pointerId) releaseDrag();
  }
  window.addEventListener('pointerup', finishDrag);
  window.addEventListener('pointercancel', finishDrag);
  window.addEventListener('blur', releaseDrag);
  canvas.addEventListener('wheel', (event) => {
    if (!enabled || event.ctrlKey) return;
    event.preventDefault();
    // Normalize line/page wheel units before applying a bounded FOV change.
    const scale = [1, 16, canvas.clientHeight][event.deltaMode] ?? 1;
    setFov(camera.fov + MathUtils.clamp(event.deltaY * scale * 0.06, -14, 14));
  }, { passive: false });
  canvas.addEventListener('keydown', (event) => {
    const turn = arrowTurns[event.key];
    if (!enabled || !turn || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    rotate(...turn);
  });
  fovInput.addEventListener('input', () => setFov(fovInput.valueAsNumber));
  reset();

  return {
    reset,
    setEnabled(value) {
      enabled = value;
      canvas.tabIndex = value ? 0 : -1;
      if (!enabled) releaseDrag();
    },
  };
}
