import './style.css';
import { createBrdfPreview } from './brdf-preview.js';
import { bindCalibration } from './calibration.js';
import { createPanoramaControls } from './camera-controls.js';
import { createEnvironmentLighting } from './environment-lighting.js';
import { createFurnitureManager } from './furniture.js';
import { bindLightingControls } from './lighting-controls.js';
import { createMaterialSamples } from './material-samples.js';
import { createModelStore } from './models.js';
import { loadPanorama } from './panorama.js';
import { createPerformanceLab } from './performance-lab.js';
import { createProbePreview } from './probe-preview.js';
import { bindProceduralFurniture } from './procedural-furniture.js';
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
  const viewer = createRenderer(viewport, {
    ...roomPreset,
    fov: roomPreset.view.fov,
  }, () => shadows?.prepareFrame());
  const { renderer, scene, camera, invalidate } = viewer;
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '360도 실내 사진');
  canvas.setAttribute('aria-describedby', 'scene-status');

  const controls = createPanoramaControls(camera, canvas, fovInput, roomPreset.view, invalidate);
  resetView.addEventListener('click', () => controls.reset());
  const panorama = await loadPanorama(scene, camera, assetUrl(roomPreset.background));

  const floor = createProxyFloor(scene, roomPreset.floorBounds, roomPreset.floorHeight);
  const lighting = createEnvironmentLighting(renderer, scene);
  const preview = createProbePreview(scene, lighting.probe);
  const brdfPreview = createBrdfPreview(scene, invalidate);
  const samples = createMaterialSamples(scene);
  shadows = createShadowCompositor({ renderer, scene, floor, preset: roomPreset.shadow, referenceHeading: roomPreset.heading });
  let lab;
  const models = createModelStore(renderer, (model) => lab?.setModelTiming(model));
  const furniture = createFurnitureManager({ scene, camera, canvas, floor, controls, shadows, models, invalidate, setStatus, readyHint });
  bindProceduralFurniture(furniture);
  lab = createPerformanceLab({ viewer, panorama, models, furniture, shadows, floor });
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
      preview.setFloorHeight(floor.height);
      brdfPreview.setFloorHeight(floor.height);
    },
  });
  bindLightingControls({
    renderer, lighting, samples, preview, defaults: roomPreset, sourceUrl: assetUrl(roomPreset.environment), invalidate,
    onLoaded: lab.setEnvironmentTiming,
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
