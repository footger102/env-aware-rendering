import './style.css';
import { bindCalibration } from './calibration.js';
import { createPanoramaControls } from './camera-controls.js';
import { createEnvironmentLighting } from './environment-lighting.js';
import { createFurnitureManager } from './furniture.js';
import { bindLightingControls } from './lighting-controls.js';
import { createMaterialSamples } from './material-samples.js';
import { loadPanorama } from './panorama.js';
import { createProxyFloor } from './proxy-floor.js';
import { createRenderer } from './renderer.js';
import { assetUrl, roomPreset } from './scene-config.js';
import { bindShadowControls } from './shadow-controls.js';
import { createShadowCompositor } from './shadows.js';

const viewport = document.querySelector('#viewport');
const status = document.querySelector('#scene-status');
const resetView = document.querySelector('#reset-view');
const fovInput = document.querySelector('#view-fov');
const readyHint = '드래그로 둘러보기 · 휠로 확대·축소';

function setStatus(message, kind = 'info') {
  status.textContent = message;
  status.dataset.kind = kind;
}

async function start() {
  let shadows;
  const { renderer, scene, camera, invalidate } = createRenderer(viewport, {
    ...roomPreset,
    fov: roomPreset.view.fov,
  }, () => shadows?.prepareFrame());
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '360도 실내 사진');
  canvas.setAttribute('aria-describedby', 'scene-status');

  const controls = createPanoramaControls(camera, canvas, fovInput, roomPreset.view, invalidate);
  resetView.addEventListener('click', () => controls.reset());
  const panorama = await loadPanorama(scene, camera, assetUrl(roomPreset.background));

  const floor = createProxyFloor(scene, roomPreset.floorBounds, roomPreset.floorHeight);
  const lighting = createEnvironmentLighting(renderer, scene);
  const samples = createMaterialSamples(scene);
  shadows = createShadowCompositor({ renderer, scene, floor, preset: roomPreset.shadow, referenceHeading: roomPreset.heading });
  const furniture = createFurnitureManager({ scene, camera, canvas, floor, controls, shadows, invalidate, setStatus, readyHint });
  document.querySelector('#mode-edit').disabled = false;
  bindCalibration({
    camera, floor, preset: roomPreset, invalidate,
    setHeading(degrees) {
      panorama.setHeading(degrees);
      lighting.setHeading(degrees);
      shadows.setHeading(degrees);
    },
    onFloorHeightChange() {
      furniture.updateFloorHeight();
      samples.setFloorHeight(floor.height);
    },
  });
  bindLightingControls({
    renderer, lighting, samples, defaults: roomPreset, sourceUrl: assetUrl(roomPreset.environment), invalidate,
  });
  bindShadowControls(shadows, roomPreset.shadow, invalidate);
  invalidate();
}

start().catch((error) => {
  const message = document.querySelector('#viewport-error');
  message.textContent = `파노라마를 시작하지 못했습니다. ${error.message}`;
  message.hidden = false;
  setStatus('실내 파노라마를 표시할 수 없습니다.', 'error');
  for (const input of document.querySelectorAll('button, input, select')) input.disabled = true;
  console.error(error);
});
