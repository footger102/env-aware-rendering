import { Box3, Box3Helper, Color, Group, MathUtils, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { furnitureCatalog } from './scene-config.js';
import { updateRange } from './ui.js';

function makeModelCache() {
  const loader = new GLTFLoader();
  const cache = new Map();
  return (definition) => {
    if (!cache.has(definition.id)) {
      const pending = loader.loadAsync(definition.url).then(({ scene }) => {
        const bounds = new Box3().setFromObject(scene);
        const height = bounds.max.y - bounds.min.y;
        if (bounds.isEmpty() || height <= 0) throw new Error('모델의 크기를 확인할 수 없습니다.');
        const offset = bounds.getCenter(new Vector3()).negate();
        offset.y = -bounds.min.y;
        return { scene, offset, baseScale: definition.targetHeight / height };
      }).catch((error) => {
        cache.delete(definition.id); // Allow the next catalog click to retry.
        throw error;
      });
      cache.set(definition.id, pending);
    }
    return cache.get(definition.id);
  };
}

function instantiateModel(model) {
  // Recenter the instance's pivot without editing shared geometry or materials.
  const base = new Group();
  const offset = new Group();
  offset.position.copy(model.offset);
  offset.add(model.scene.clone(true));
  base.add(offset);
  base.scale.setScalar(model.baseScale);
  return base;
}

function makeGhost(group) {
  const ghosts = new Map();
  function ghost(material) {
    if (!ghosts.has(material)) {
      const copy = material.clone();
      copy.transparent = true;
      copy.opacity *= 0.48;
      copy.depthWrite = false;
      ghosts.set(material, copy);
    }
    return ghosts.get(material);
  }
  group.traverse((node) => {
    if (node.isMesh) node.material = Array.isArray(node.material) ? node.material.map(ghost) : ghost(node.material);
  });
  return () => { for (const material of ghosts.values()) material.dispose(); };
}

export function createFurnitureManager({ scene, camera, canvas, floor, controls, shadows, invalidate, setStatus, readyHint }) {
  const catalog = document.querySelector('#furniture-catalog');
  const placedList = document.querySelector('#placed-list');
  const selectedPanel = document.querySelector('#selected-panel');
  const selectedTitle = document.querySelector('#selected-title');
  const modeView = document.querySelector('#mode-view');
  const modeEdit = document.querySelector('#mode-edit');
  const rotationInput = document.querySelector('#rotation');
  const scaleInput = document.querySelector('#object-scale');
  const modelFor = makeModelCache();
  const placed = new Map();
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const dragPoint = new Vector3();
  const outline = new Box3Helper(new Box3(), new Color('#74ebc6'));
  outline.material.depthTest = false;
  outline.material.toneMapped = false;
  outline.renderOrder = 5;
  scene.add(outline);

  let mode = 'view';
  let placement = null;
  let selected = null;
  let drag = null;
  let nextId = 1;

  function clearPlacement() {
    if (placement?.preview) {
      scene.remove(placement.preview);
      placement.disposeGhost();
    }
    placement = null;
    for (const button of catalog.children) button.setAttribute('aria-pressed', 'false');
  }

  function stopDrag() {
    if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
    drag = null;
  }

  function setMode(nextMode) {
    stopDrag();
    if (nextMode !== 'place') clearPlacement();
    mode = nextMode;
    controls.setEnabled(mode === 'view');
    document.body.dataset.mode = mode;
    modeView.setAttribute('aria-pressed', String(mode === 'view'));
    modeEdit.setAttribute('aria-pressed', String(mode !== 'view'));
    outline.visible = Boolean(selected && mode === 'edit');
    if (mode === 'view') setStatus(readyHint);
    if (mode === 'edit') setStatus('가구를 클릭해 선택하고, 바닥을 따라 드래그하세요.');
    invalidate();
  }

  async function beginPlacement(definition, button) {
    clearPlacement();
    const request = { definition };
    placement = request;
    button.setAttribute('aria-pressed', 'true');
    setMode('place');
    setStatus(`${definition.name} 모델을 불러오는 중…`);
    try {
      const model = await modelFor(definition);
      if (placement !== request) return;
      request.model = model;
      request.preview = instantiateModel(model);
      request.preview.visible = false;
      request.disposeGhost = makeGhost(request.preview);
      scene.add(request.preview);
      setStatus(`${definition.name}을 놓을 바닥을 클릭하세요. Esc로 취소합니다.`);
    } catch (error) {
      if (placement !== request) return;
      setMode('view');
      setStatus(`${definition.name} 모델을 불러오지 못했습니다. ${error.message}`, 'error');
    }
  }

  function screenRay(event) {
    const rect = canvas.getBoundingClientRect();
    // Convert CSS pixels to normalized device coordinates for the camera ray.
    pointer.set(2 * (event.clientX - rect.left) / rect.width - 1,
      1 - 2 * (event.clientY - rect.top) / rect.height);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray;
  }

  function transform(item) {
    item.group.position.y = floor.height;
    item.group.rotation.y = MathUtils.degToRad(item.rotation);
    item.group.scale.setScalar(item.baseScale * item.scale);
    shadows.invalidateGeometry();
    if (item === selected) outline.box.setFromObject(item.group);
    invalidate();
  }

  function renderPlacedList() {
    placedList.replaceChildren();
    if (!placed.size) {
      const empty = document.createElement('p');
      empty.className = 'empty-list';
      empty.textContent = '아직 배치한 가구가 없습니다.';
      placedList.append(empty);
      return;
    }
    for (const item of placed.values()) {
      const button = document.createElement('button');
      button.className = 'placed-item';
      button.type = 'button';
      button.setAttribute('aria-pressed', String(item === selected));
      button.textContent = item.definition.name;
      button.addEventListener('click', () => {
        setMode('edit');
        select(item);
      });
      placedList.append(button);
    }
  }

  function select(item) {
    selected = item;
    selectedPanel.hidden = !item;
    outline.visible = Boolean(item && mode === 'edit');
    if (item) {
      outline.box.setFromObject(item.group);
      selectedTitle.textContent = item.definition.name;
      rotationInput.value = String(item.rotation);
      scaleInput.value = String(item.scale);
      updateRange(rotationInput, '°');
      updateRange(scaleInput, '×');
    }
    renderPlacedList();
    invalidate();
  }

  function place(request, point) {
    const group = instantiateModel(request.model);
    const item = {
      id: nextId++,
      definition: request.definition,
      group,
      baseScale: request.model.baseScale,
      rotation: 0,
      scale: 1,
    };
    group.name = request.definition.name;
    group.userData.placementId = item.id;
    group.position.copy(point);
    scene.add(group);
    shadows.addCaster(group);
    placed.set(item.id, item);
    transform(item);
    setMode('edit');
    select(item);
  }

  function pick() {
    const roots = [...placed.values()].map(({ group }) => group);
    const hit = raycaster.intersectObjects(roots, true)[0];
    let root = hit?.object;
    while (root && root.userData.placementId === undefined) root = root.parent;
    const item = placed.get(root?.userData.placementId);
    return item ? { item, point: hit.point } : null;
  }

  function hidePreview() {
    if (!placement?.preview?.visible) return;
    placement.preview.visible = false;
    invalidate();
  }

  canvas.addEventListener('pointermove', (event) => {
    if (mode === 'place' && placement?.preview) {
      const point = floor.intersect(screenRay(event));
      if (!point) {
        hidePreview();
        return;
      }
      placement.preview.position.copy(point);
      placement.preview.visible = true;
      invalidate();
      return;
    }
    if (drag?.id !== event.pointerId) return;
    const point = screenRay(event).intersectPlane(drag.plane, dragPoint);
    if (!point) return;
    const { minX, maxX, minZ, maxZ } = floor.bounds;
    drag.item.group.position.x = MathUtils.clamp(point.x + drag.x, minX, maxX);
    drag.item.group.position.z = MathUtils.clamp(point.z + drag.z, minZ, maxZ);
    transform(drag.item);
  });
  canvas.addEventListener('pointerleave', hidePreview);
  function finishDrag(event) {
    if (drag?.id === event.pointerId) stopDrag();
  }
  canvas.addEventListener('pointerup', finishDrag);
  canvas.addEventListener('pointercancel', finishDrag);
  canvas.addEventListener('lostpointercapture', (event) => {
    if (drag?.id === event.pointerId && !canvas.hasPointerCapture(event.pointerId)) drag = null;
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (mode === 'view' || event.button !== 0 || !event.isPrimary) return;
    const ray = screenRay(event);
    if (mode === 'place') {
      if (!placement?.model) return;
      const point = floor.intersect(ray);
      if (point) place(placement, point);
      else setStatus('바닥 배치 범위 안을 클릭하세요. 보정에서 바닥 영역을 표시할 수 있습니다.', 'error');
      return;
    }
    const hit = pick();
    select(hit?.item ?? null);
    if (!hit) return;
    const { item, point } = hit;
    // Intersect a plane through the grabbed point, so the drag can begin on
    // any visible part of the object, not just near the feet. At eye level a
    // horizontal plane is degenerate, so use a camera-facing plane instead.
    const normal = Math.abs(point.y - camera.position.y) > 0.06
      ? new Vector3(0, 1, 0)
      : camera.getWorldDirection(new Vector3());
    drag = {
      id: event.pointerId,
      item,
      plane: new Plane().setFromNormalAndCoplanarPoint(normal, point),
      x: item.group.position.x - point.x,
      z: item.group.position.z - point.z,
    };
    canvas.setPointerCapture(event.pointerId);
  });

  function deleteSelected() {
    if (!selected) return;
    stopDrag();
    scene.remove(selected.group);
    shadows.removeCaster(selected.group);
    placed.delete(selected.id);
    select(null);
    if (mode === 'edit') setStatus('선택한 가구를 지웠습니다.');
  }

  modeView.addEventListener('click', () => {
    setMode('view');
    canvas.focus({ preventScroll: true });
  });
  modeEdit.addEventListener('click', () => setMode('edit'));
  document.querySelector('#delete-selected').addEventListener('click', deleteSelected);
  document.querySelector('#clear-all').addEventListener('click', () => {
    stopDrag();
    for (const item of placed.values()) {
      scene.remove(item.group);
      shadows.removeCaster(item.group);
    }
    placed.clear();
    select(null);
  });
  rotationInput.addEventListener('input', () => {
    if (!selected) return;
    selected.rotation = rotationInput.valueAsNumber;
    updateRange(rotationInput, '°');
    transform(selected);
  });
  scaleInput.addEventListener('input', () => {
    if (!selected) return;
    selected.scale = scaleInput.valueAsNumber;
    updateRange(scaleInput, '×');
    transform(selected);
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && mode === 'place') setMode(selected ? 'edit' : 'view');
    if (event.key === 'Delete' && mode === 'edit' && !(event.target instanceof HTMLInputElement)) deleteSelected();
  });

  for (const definition of furnitureCatalog) {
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
    const height = document.createElement('span');
    height.className = 'furniture-detail';
    height.textContent = `높이 ${definition.targetHeight.toFixed(2)} m`;
    copy.append(name, height);
    button.append(icon, copy);
    button.addEventListener('click', () => beginPlacement(definition, button));
    catalog.append(button);
  }
  setMode('view');

  return {
    updateFloorHeight() {
      for (const item of placed.values()) transform(item);
      if (placement?.preview) placement.preview.position.y = floor.height;
      invalidate();
    },
  };
}
