import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import { furnitureCatalog, scenePreset } from './scene-config.js';

const viewport = document.querySelector('#viewport');
const status = document.querySelector('#scene-status');
const catalog = document.querySelector('#furniture-catalog');
const placedList = document.querySelector('#placed-list');
const modeViewButton = document.querySelector('#mode-view');
const modeEditButton = document.querySelector('#mode-edit');
const selectedPanel = document.querySelector('#selected-panel');
const selectedTitle = document.querySelector('#selected-title');
const rotationInput = document.querySelector('#rotation');
const scaleInput = document.querySelector('#object-scale');
const ambientInput = document.querySelector('#ambient');
const directInput = document.querySelector('#direct');
const azimuthInput = document.querySelector('#azimuth');
const elevationInput = document.querySelector('#elevation');
const colorOptions = document.querySelectorAll('input[name="key-color"]');

const loader = new GLTFLoader();
const modelCache = new Map();
const placedFurniture = new Map();
let scene;
let camera;
let renderer;
let controls;
let spark;
let room;
let groundY = 0;
let groundBounds;
let groundPlane;
let roomCenter = new THREE.Vector3();
let mode = 'view';
let pendingDefinition = null;
let preview = null;
let selectedItem = null;
let selectionHelper = null;
let dragging = false;
let dragOffset = new THREE.Vector3();
let nextPlacementId = 1;
let renderFrame = 0;
let shadowTexture;

function requestRender() {
  if (renderFrame) return;
  renderFrame = requestAnimationFrame(() => {
    renderFrame = 0;
    if (controls?.enabled) controls.update();
    if (renderer && scene && camera) renderer.render(scene, camera);
  });
}

function setStatus(message, kind = 'info') {
  status.textContent = message;
  status.dataset.kind = kind;
}

function updateRange(input, suffix = '') {
  const min = Number(input.min);
  const max = Number(input.max);
  const value = input.valueAsNumber;
  const ratio = (value - min) / (max - min);
  input.style.setProperty('--fill', `${ratio * 100}%`);
  const output = document.querySelector(`#${input.id}-output`);
  if (output) output.value = `${value}${suffix}`;
}

function setMode(nextMode) {
  mode = nextMode;
  controls.enabled = mode === 'view';
  modeViewButton.setAttribute('aria-pressed', String(mode === 'view'));
  modeEditButton.setAttribute('aria-pressed', String(mode !== 'view'));
  document.body.dataset.mode = mode;

  if (mode === 'place' && pendingDefinition) {
    setStatus(`${pendingDefinition.name}을 놓을 바닥을 클릭하세요. Esc로 취소할 수 있습니다.`);
  } else if (mode === 'edit') {
    setStatus('가구를 선택해 드래그하면 바닥에서 이동합니다.');
  } else {
    setStatus('둘러보기 모드 · 드래그로 시점을 회전합니다.');
  }
  requestRender();
}

function setPreviewMaterials(root) {
  root.traverse((object) => {
    if (!object.isMesh || !object.material) return;
    const applyGhost = (material) => {
      const ghostMaterial = material.clone();
      ghostMaterial.transparent = true;
      ghostMaterial.opacity = 0.48;
      ghostMaterial.depthWrite = false;
      ghostMaterial.needsUpdate = true;
      return ghostMaterial;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(applyGhost)
      : applyGhost(object.material);
  });
}

function getModel(definition) {
  if (!modelCache.has(definition.id)) {
    const request = loader.loadAsync(definition.url).then((gltf) => gltf.scene);
    modelCache.set(definition.id, request);
  }
  return modelCache.get(definition.id);
}

function setPreviewPosition(point) {
  if (!preview || !point) return;
  preview.position.set(point.x, groundY, point.z);
  preview.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(preview);
  preview.position.y += groundY - box.min.y;
  preview.updateMatrixWorld(true);
  requestRender();
}

async function beginPlacement(definition) {
  pendingDefinition = definition;
  setMode('place');
  catalog.querySelectorAll('.furniture-option').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.id === definition.id);
    button.setAttribute('aria-pressed', String(button.dataset.id === definition.id));
  });

  try {
    const source = await getModel(definition);
    if (pendingDefinition?.id !== definition.id) return;
    if (preview) scene.remove(preview);
    preview = source.clone(true);
    preview.name = `${definition.name} preview`;
    preview.scale.setScalar(definition.targetHeight / Math.max(new THREE.Box3().setFromObject(preview).getSize(new THREE.Vector3()).y, 0.001));
    preview.visible = false;
    setPreviewMaterials(preview);
    scene.add(preview);
    setStatus(`${definition.name} 선택됨 · 바닥을 클릭해 배치하세요.`);
    requestRender();
  } catch (error) {
    pendingDefinition = null;
    if (preview) scene.remove(preview);
    preview = null;
    setMode('view');
    setStatus(`${definition.name} 모델을 불러오지 못했습니다. ${error.message || ''}`, 'error');
  }
}

function getGroundPoint(event) {
  const bounds = renderer.domElement.getBoundingClientRect();
  const pointer = new THREE.Vector2(
    ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
    -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(pointer, camera);
  const point = raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
  if (!point) return null;
  if (point.x < groundBounds.minX || point.x > groundBounds.maxX) return null;
  if (point.z < groundBounds.minZ || point.z > groundBounds.maxZ) return null;
  return point;
}

function createShadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(11, 17, 21, 0.62)');
  gradient.addColorStop(0.48, 'rgba(11, 17, 21, 0.38)');
  gradient.addColorStop(0.78, 'rgba(11, 17, 21, 0.12)');
  gradient.addColorStop(1, 'rgba(11, 17, 21, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createShadow() {
  const material = new THREE.MeshBasicMaterial({
    color: '#25323a',
    map: shadowTexture,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 48), material);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = groundY + 0.008;
  shadow.renderOrder = 2;
  return shadow;
}

function applyItemTransform(item) {
  item.group.rotation.y = THREE.MathUtils.degToRad(item.rotation);
  item.group.scale.setScalar(item.baseScale * item.scale);
  item.group.position.set(item.position.x, 0, item.position.z);
  item.group.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(item.group);
  item.group.position.y += groundY - bounds.min.y;
  item.group.updateMatrixWorld(true);
  bounds.setFromObject(item.group);
  item.bounds = bounds;

  item.shadow.position.set(item.position.x, groundY + 0.008, item.position.z);
  item.shadow.rotation.y = item.rotation * Math.PI / 180;
  const size = bounds.getSize(new THREE.Vector3());
  item.shadow.scale.set(Math.max(0.22, size.x * 0.55), Math.max(0.22, size.z * 0.55), 1);
  item.shadow.material.opacity = Math.min(0.7, 0.45 + item.scale * 0.1);

  if (selectionHelper && selectedItem === item) {
    selectionHelper.box.copy(bounds);
    selectionHelper.updateMatrixWorld(true);
  }
  requestRender();
}

function updatePlacedList() {
  placedList.replaceChildren();
  const items = [...placedFurniture.values()];
  if (items.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-list';
    empty.textContent = '아직 배치한 가구가 없습니다.';
    placedList.append(empty);
    return;
  }

  items.forEach((item, index) => {
    const button = document.createElement('button');
    button.className = 'placed-item';
    button.type = 'button';
    button.setAttribute('aria-pressed', String(item === selectedItem));
    const marker = document.createElement('span');
    marker.className = 'placed-marker';
    marker.textContent = String(index + 1).padStart(2, '0');
    const label = document.createElement('span');
    label.textContent = item.definition.name;
    button.append(marker, label);
    button.addEventListener('click', () => {
      selectItem(item);
      setMode('edit');
    });
    placedList.append(button);
  });
}

function selectItem(item) {
  selectedItem = item;
  if (selectionHelper) {
    scene.remove(selectionHelper);
    selectionHelper = null;
  }

  if (item) {
    selectionHelper = new THREE.Box3Helper(item.bounds.clone(), new THREE.Color('#74ebc6'));
    selectionHelper.material.depthTest = false;
    selectionHelper.material.transparent = true;
    selectionHelper.material.opacity = 0.9;
    selectionHelper.renderOrder = 5;
    scene.add(selectionHelper);
    selectedTitle.textContent = item.definition.name;
    rotationInput.value = String(Math.round(item.rotation));
    scaleInput.value = String(item.scale);
    selectedPanel.hidden = false;
  } else {
    selectedPanel.hidden = true;
  }
  updateRange(rotationInput, '°');
  updateRange(scaleInput, '×');
  updatePlacedList();
  requestRender();
}

async function placeFurniture(definition, point) {
  const source = await getModel(definition);
  const group = source.clone(true);
  const sourceBounds = new THREE.Box3().setFromObject(group);
  const sourceHeight = Math.max(sourceBounds.getSize(new THREE.Vector3()).y, 0.001);
  const item = {
    id: `placed-${nextPlacementId++}`,
    definition,
    group,
    position: new THREE.Vector3(point.x, groundY, point.z),
    rotation: 0,
    scale: 1,
    baseScale: definition.targetHeight / sourceHeight,
    shadow: createShadow(),
    bounds: new THREE.Box3(),
  };
  group.name = definition.name;
  group.userData.placementId = item.id;
  group.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = false;
      object.receiveShadow = false;
    }
  });
  scene.add(group, item.shadow);
  placedFurniture.set(item.id, item);
  applyItemTransform(item);
  selectItem(item);
}

function findPlacedItem(object) {
  let current = object;
  while (current) {
    const id = current.userData?.placementId;
    if (id && placedFurniture.has(id)) return placedFurniture.get(id);
    current = current.parent;
  }
  return null;
}

function intersectFurniture(event) {
  const bounds = renderer.domElement.getBoundingClientRect();
  const pointer = new THREE.Vector2(
    ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
    -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(pointer, camera);
  const roots = [...placedFurniture.values()].map((item) => item.group);
  const hit = raycaster.intersectObjects(roots, true)[0];
  return hit ? findPlacedItem(hit.object) : null;
}

function clearPreview() {
  if (preview) scene.remove(preview);
  preview = null;
  pendingDefinition = null;
  catalog.querySelectorAll('.furniture-option').forEach((button) => {
    button.classList.remove('is-active');
    button.setAttribute('aria-pressed', 'false');
  });
}

function deleteSelected() {
  if (!selectedItem) return;
  scene.remove(selectedItem.group, selectedItem.shadow);
  placedFurniture.delete(selectedItem.id);
  selectItem(null);
  setStatus('선택한 가구를 삭제했습니다.');
}

function clearAllFurniture() {
  for (const item of placedFurniture.values()) scene.remove(item.group, item.shadow);
  placedFurniture.clear();
  selectItem(null);
  setStatus('배치한 가구를 모두 지웠습니다.');
}

function renderCatalog() {
  catalog.replaceChildren();
  furnitureCatalog.forEach((definition) => {
    const button = document.createElement('button');
    button.className = 'furniture-option';
    button.type = 'button';
    button.dataset.id = definition.id;
    button.setAttribute('aria-pressed', 'false');
    const icon = document.createElement('span');
    icon.className = `furniture-icon icon-${definition.id}`;
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = definition.icon;
    const copy = document.createElement('span');
    copy.className = 'furniture-copy';
    const name = document.createElement('strong');
    name.textContent = definition.name;
    const detail = document.createElement('small');
    detail.textContent = definition.detail;
    copy.append(name, detail);
    const add = document.createElement('span');
    add.className = 'furniture-add';
    add.setAttribute('aria-hidden', 'true');
    add.textContent = '+';
    button.append(icon, copy, add);
    button.addEventListener('click', () => beginPlacement(definition));
    catalog.append(button);
  });
}

function updateLighting(ambientLight, keyLight) {
  const azimuth = THREE.MathUtils.degToRad(azimuthInput.valueAsNumber);
  const elevation = THREE.MathUtils.degToRad(elevationInput.valueAsNumber);
  const direction = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  ).normalize();
  ambientLight.intensity = ambientInput.valueAsNumber;
  keyLight.intensity = directInput.valueAsNumber;
  keyLight.color.set(document.querySelector('input[name="key-color"]:checked').value);
  keyLight.position.copy(roomCenter).addScaledVector(direction, 5);
  keyLight.target.position.copy(roomCenter);
  updateRange(ambientInput, '');
  updateRange(directInput, '');
  updateRange(azimuthInput, '°');
  updateRange(elevationInput, '°');
  requestRender();
}

function applyLightingDefaults(ambientLight, keyLight) {
  ambientInput.value = String(scenePreset.lighting.ambient);
  directInput.value = String(scenePreset.lighting.direct);
  azimuthInput.value = String(scenePreset.lighting.azimuth);
  elevationInput.value = String(scenePreset.lighting.elevation);
  colorOptions.forEach((input) => {
    input.checked = input.value === scenePreset.lighting.color;
  });
  updateLighting(ambientLight, keyLight);
}

function setupFurnitureEvents(ambientLight, keyLight) {
  renderer.domElement.addEventListener('pointermove', (event) => {
    if (mode === 'place') {
      const point = getGroundPoint(event);
      if (point) setPreviewPosition(point);
      if (preview) preview.visible = Boolean(point);
      return;
    }
    if (!dragging || !selectedItem) return;
    const point = getGroundPoint(event);
    if (!point) return;
    selectedItem.position.x = point.x + dragOffset.x;
    selectedItem.position.z = point.z + dragOffset.z;
    applyItemTransform(selectedItem);
  });

  renderer.domElement.addEventListener('pointerdown', async (event) => {
    if (mode === 'place' && pendingDefinition) {
      const point = getGroundPoint(event);
      if (!point) {
        setStatus('강조된 바닥 영역 안을 클릭해 배치하세요.', 'error');
        return;
      }
      const definition = pendingDefinition;
      clearPreview();
      await placeFurniture(definition, point);
      setMode('edit');
      return;
    }
    if (mode !== 'edit') return;

    const hit = intersectFurniture(event);
    if (!hit) {
      if (getGroundPoint(event)) selectItem(null);
      return;
    }
    selectItem(hit);
    const point = getGroundPoint(event);
    if (!point) return;
    dragging = true;
    dragOffset.set(hit.position.x - point.x, 0, hit.position.z - point.z);
    renderer.domElement.setPointerCapture(event.pointerId);
    requestRender();
  });

  const endDrag = () => {
    dragging = false;
  };
  renderer.domElement.addEventListener('pointerup', endDrag);
  renderer.domElement.addEventListener('pointercancel', endDrag);

  modeViewButton.addEventListener('click', () => {
    clearPreview();
    setMode('view');
  });
  modeEditButton.addEventListener('click', () => {
    if (selectedItem) setMode('edit');
    else setStatus('편집할 가구를 먼저 배치하거나 목록에서 선택하세요.');
  });
  document.querySelector('#delete-selected').addEventListener('click', deleteSelected);
  document.querySelector('#clear-all').addEventListener('click', clearAllFurniture);
  document.querySelector('#reset-light').addEventListener('click', () => applyLightingDefaults(ambientLight, keyLight));
  document.querySelector('#reset-view').addEventListener('click', () => controls.reset());

  rotationInput.addEventListener('input', () => {
    if (!selectedItem) return;
    selectedItem.rotation = rotationInput.valueAsNumber;
    applyItemTransform(selectedItem);
    updateRange(rotationInput, '°');
  });
  scaleInput.addEventListener('input', () => {
    if (!selectedItem) return;
    selectedItem.scale = scaleInput.valueAsNumber;
    applyItemTransform(selectedItem);
    updateRange(scaleInput, '×');
  });

  for (const input of [ambientInput, directInput, azimuthInput, elevationInput, ...colorOptions]) {
    input.addEventListener('input', () => updateLighting(ambientLight, keyLight));
  }

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mode === 'place') {
      clearPreview();
      setMode(selectedItem ? 'edit' : 'view');
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && mode === 'edit' && selectedItem) {
      if (event.target instanceof HTMLInputElement) return;
      deleteSelected();
    }
  });

}

async function startScene() {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  viewport.append(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 0.05, 100);
  camera.position.set(3, 2.7, 5);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.enablePan = false;
  controls.minDistance = 1.4;
  controls.maxDistance = 18;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.addEventListener('change', requestRender);

  spark = new SparkRenderer({
    renderer,
    onDirty: requestRender,
    maxStdDev: Math.sqrt(8),
    sortRadial: true,
    lodSplatCount: 160_000,
    lodRaycast: 0, // Placement uses the ground plane and furniture meshes.
  });
  scene.add(spark);

  const ambientLight = new THREE.HemisphereLight('#dce9f4', '#746255', scenePreset.lighting.ambient);
  const keyLight = new THREE.DirectionalLight(scenePreset.lighting.color, scenePreset.lighting.direct);
  keyLight.castShadow = false;
  scene.add(ambientLight, keyLight, keyLight.target);

  shadowTexture = createShadowTexture();
  renderCatalog();

  room = new SplatMesh({
    url: scenePreset.splatUrl,
    lod: true,
    nonLod: true, // Keep the original bounds for camera framing and furniture placement.
    onProgress: (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.round((event.loaded / event.total) * 100);
        setStatus(percent < 100 ? `실내 3DGS 장면 불러오는 중 · ${percent}%` : '실내 3DGS 렌더링 준비 중…');
      } else {
        setStatus('실내 3DGS 장면 불러오는 중…');
      }
    },
  });
  room.name = 'SplatPipe sample room';
  scene.add(room);
  setStatus('실내 3DGS 장면 불러오는 중…');
  await room.initialized;

  const roomBounds = room.getBoundingBox();
  if (roomBounds.isEmpty()) throw new Error('장면의 공간 범위를 확인할 수 없습니다.');
  roomCenter = roomBounds.getCenter(new THREE.Vector3());
  const roomSize = roomBounds.getSize(new THREE.Vector3());
  const maxDimension = Math.max(roomSize.x, roomSize.y, roomSize.z, 1);
  groundY = roomBounds.min.y + Math.max(scenePreset.floorHeightOffset, roomSize.y * 0.018);
  const insetX = roomSize.x * scenePreset.floorPadding;
  const insetZ = roomSize.z * scenePreset.floorPadding;
  groundBounds = {
    minX: roomBounds.min.x + insetX,
    maxX: roomBounds.max.x - insetX,
    minZ: roomBounds.min.z + insetZ,
    maxZ: roomBounds.max.z - insetZ,
  };
  groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -groundY);

  camera.near = Math.max(0.015, maxDimension * 0.004);
  camera.far = maxDimension * 18;
  camera.position.copy(roomCenter).add(new THREE.Vector3(maxDimension * 0.92, maxDimension * 0.64, maxDimension * 1.22));
  controls.target.copy(roomCenter);
  controls.minDistance = Math.max(0.8, maxDimension * 0.35);
  controls.maxDistance = maxDimension * 4.2;
  controls.update();
  controls.saveState();

  document.querySelector('#splat-count').textContent = `원본 ${scenePreset.splatCount.toLocaleString('ko-KR')} splats · Y-up / m`;
  applyLightingDefaults(ambientLight, keyLight);
  setupFurnitureEvents(ambientLight, keyLight);

  const observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    requestRender();
  });
  observer.observe(viewport);
  setMode('view');
  setStatus('둘러보기 모드 · 카탈로그에서 가구를 골라 바닥에 배치하세요.');
  requestRender();
}

startScene().catch((error) => {
  const message = document.querySelector('#viewport-error');
  message.textContent = `실내 장면을 시작하지 못했습니다. ${error.message || 'WebGL 2를 지원하는 데스크톱 브라우저인지 확인해 주세요.'}`;
  message.hidden = false;
  setStatus('장면을 불러오지 못했습니다.', 'error');
  for (const control of document.querySelectorAll('button, input')) control.disabled = true;
  console.error(error);
});
