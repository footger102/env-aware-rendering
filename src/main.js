import './style.css';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createGaussianSplats } from './gaussian-splats.js';
import { createSampleScene } from './sample-scene.js';

const viewport = document.querySelector('#viewport');
const relight = document.querySelector('#relight');
const intensity = document.querySelector('#intensity');
const azimuth = document.querySelector('#azimuth');
const height = document.querySelector('#height');
const colorOptions = document.querySelectorAll('input[name="light-color"]');

function createLightMarker() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.09, 'rgba(255, 255, 255, 0.94)');
  gradient.addColorStop(0.14, 'rgba(255, 255, 255, 0.25)');
  gradient.addColorStop(0.48, 'rgba(255, 255, 255, 0.10)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 96, 96);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }));
  sprite.scale.setScalar(0.66);
  sprite.renderOrder = 1;
  return sprite;
}

function showRangeValue(input, text) {
  const fill = (input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min));
  input.style.setProperty('--fill', `${fill * 100}%`);
  document.querySelector(`#${input.id}-output`).value = text;
  input.setAttribute('aria-valuetext', text);
}

function startScene() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  viewport.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
  camera.position.set(3.12, 3.05, 7.45);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.35, 0);
  controls.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.enablePan = false;
  controls.minDistance = 3.8;
  controls.maxDistance = 13;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.update();
  controls.saveState();

  const pointLight = new THREE.PointLight('#ffbe7f');
  const ambientLight = new THREE.AmbientLight('#d4e5ff', 0.41);
  const marker = createLightMarker();
  const markerTint = new THREE.Color(0xffffff);
  const sample = createSampleScene();
  const splats = createGaussianSplats(sample, pointLight, ambientLight);
  scene.add(pointLight, ambientLight, marker, splats.mesh);
  document.querySelector('#splat-count').textContent = `${sample.length.toLocaleString('ko-KR')} splats`;

  let frame;
  function requestRender() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      controls.update();
      splats.sortForCamera(camera);
      renderer.render(scene, camera);
    });
  }

  function updateLight() {
    const direction = THREE.MathUtils.degToRad(azimuth.valueAsNumber);
    const radius = 2.45;
    pointLight.position.set(radius * Math.sin(direction), height.valueAsNumber, radius * Math.cos(direction));
    pointLight.intensity = intensity.valueAsNumber;
    pointLight.color.set(document.querySelector('input[name="light-color"]:checked').value);
    splats.uniforms.uPointIntensity.value = pointLight.intensity;
    splats.uniforms.uRelight.value = relight.checked;

    marker.position.copy(pointLight.position);
    marker.material.color.copy(pointLight.color).lerp(markerTint, 0.32);
    marker.visible = relight.checked;

    showRangeValue(intensity, intensity.valueAsNumber.toFixed(1));
    showRangeValue(azimuth, `${azimuth.valueAsNumber}°`);
    showRangeValue(height, height.valueAsNumber.toFixed(2));
    requestRender();
  }

  for (const input of [relight, intensity, azimuth, height, ...colorOptions]) {
    input.addEventListener('input', updateLight);
  }

  document.querySelector('#reset-light').addEventListener('click', () => {
    relight.checked = relight.defaultChecked;
    for (const input of [intensity, azimuth, height]) input.value = input.defaultValue;
    for (const radio of colorOptions) radio.checked = radio.defaultChecked;
    updateLight();
  });
  document.querySelector('#reset-view').addEventListener('click', () => controls.reset());
  controls.addEventListener('change', requestRender);

  const observer = new ResizeObserver(([entry]) => {
    const { width, height: viewHeight } = entry.contentRect;
    if (!width || !viewHeight) return;
    camera.aspect = width / viewHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(width, viewHeight, false);
    renderer.getDrawingBufferSize(splats.uniforms.uBufferSize.value);
    requestRender();
  });
  observer.observe(viewport);
  updateLight();
}

try {
  startScene();
} catch (error) {
  const message = document.querySelector('#viewport-error');
  message.textContent = '렌더러를 시작하지 못했습니다. WebGL 2와 하드웨어 가속을 지원하는 브라우저에서 열어 주세요.';
  message.hidden = false;
  for (const control of document.querySelectorAll('button, input')) control.disabled = true;
  console.error(error);
}
