import {
  Box3,
  CanvasTexture,
  DirectionalLight,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  Plane,
  PlaneGeometry,
  ShadowMaterial,
  Vector3,
} from 'three';
import { createContactShadow } from './contact-shadow.js';

function createGradientTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(0.48, '#999');
  gradient.addColorStop(0.78, '#303030');
  gradient.addColorStop(1, '#000');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

export function createShadowCompositor({ renderer, scene, floor, preset, referenceHeading }) {
  const { minX, maxX, minZ, maxZ } = floor.bounds;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const width = maxX - minX;
  const depth = maxZ - minZ;

  // The light builds a depth map, but contributes zero light to the PBR
  // shader. Only the proxy receives the mask; staged meshes are just casters.
  const light = new DirectionalLight(0xffffff, 0);
  light.name = 'Shadow-only window';
  light.castShadow = true;
  light.visible = false;
  const shadow = light.shadow;
  const radius = Math.hypot(width / 2 + 1, depth / 2 + 1, 1.5);
  Object.assign(shadow.camera, {
    left: -radius, right: radius, top: radius, bottom: -radius,
    near: 0.1, far: radius * 3.5,
  });
  shadow.camera.updateProjectionMatrix();
  shadow.mapSize.set(1024, 1024);
  shadow.autoUpdate = false;
  scene.add(light, light.target);
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true;

  const matte = new ShadowMaterial({ color: 0x000000, depthWrite: false, toneMapped: false });
  const plane = new PlaneGeometry(width, depth);
  plane.rotateX(-Math.PI / 2);
  const receiver = new Mesh(plane, matte);
  receiver.receiveShadow = true;
  receiver.renderOrder = -2;
  receiver.visible = false;
  scene.add(receiver);

  const contact = createContactShadow(renderer, floor.bounds);
  const contactMaterial = new MeshBasicMaterial({
    color: 0x000000, alphaMap: contact.texture, transparent: true, depthWrite: false, toneMapped: false,
  });
  const contactReceiver = new Mesh(plane, contactMaterial);
  contactReceiver.renderOrder = -1;
  contactReceiver.visible = false;
  scene.add(contactReceiver);

  const gradients = new Group();
  gradients.visible = false;
  scene.add(gradients);
  const gradientPlane = new PlaneGeometry(2, 2);
  gradientPlane.rotateX(-Math.PI / 2);
  const gradientMaterial = new MeshBasicMaterial({
    color: 0x000000, alphaMap: createGradientTexture(), transparent: true, depthWrite: false, toneMapped: false,
    clippingPlanes: [
      new Plane(new Vector3(1, 0, 0), -minX), new Plane(new Vector3(-1, 0, 0), maxX),
      new Plane(new Vector3(0, 0, 1), -minZ), new Plane(new Vector3(0, 0, -1), maxZ),
    ],
  });

  const entries = new Map();
  const box = new Box3();
  let settings = preset;
  let heading = referenceHeading;
  let floorHeight;
  let mapDirty = true;
  let contactDirty = true;
  let gradientDirty = true;

  function invalidateGeometry() {
    mapDirty = contactDirty = gradientDirty = true;
  }

  function updateLight() {
    const azimuth = MathUtils.degToRad(settings.azimuth + heading - referenceHeading);
    const elevation = MathUtils.degToRad(settings.elevation);
    light.target.position.set(centerX, floorHeight, centerZ);
    light.position.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(azimuth) * Math.cos(elevation),
    ).multiplyScalar(radius * 2).add(light.target.position);
    renderer.shadowMap.needsUpdate = true;
    shadow.needsUpdate = true;
    mapDirty = false;
  }

  return {
    addCaster(group) {
      const proxy = group.clone(true); // The contact pass shares GLB geometry; its scene overrides materials.
      const gradient = new Mesh(gradientPlane, gradientMaterial);
      gradient.renderOrder = -2;
      group.traverse((node) => {
        if (node.isMesh) node.castShadow = true;
      });
      gradients.add(gradient);
      contact.casters.add(proxy);
      entries.set(group, { proxy, gradient });
      invalidateGeometry();
    },
    removeCaster(group) {
      const entry = entries.get(group);
      if (!entry) return;
      gradients.remove(entry.gradient);
      contact.casters.remove(entry.proxy);
      entries.delete(group);
      invalidateGeometry();
    },
    invalidateGeometry,
    setHeading(value) {
      heading = value;
      mapDirty = true;
    },
    setSettings(next) {
      if (next.azimuth !== settings.azimuth || next.elevation !== settings.elevation) mapDirty = true;
      if (next.softness !== settings.softness) contactDirty = true;
      settings = next;
    },
    prepareFrame() {
      if (floorHeight !== floor.height) {
        floorHeight = floor.height;
        receiver.position.set(centerX, floorHeight + 0.001, centerZ);
        contactReceiver.position.set(centerX, floorHeight + 0.002, centerZ);
        gradients.position.y = floorHeight + 0.001;
        invalidateGeometry();
      }
      const active = entries.size > 0 && settings.opacity > 0;
      const mapped = active && (settings.mode === 'map' || settings.mode === 'soft');
      const softened = active && settings.mode === 'soft';
      const legacy = active && settings.mode === 'gradient';
      light.visible = receiver.visible = renderer.shadowMap.enabled = mapped;
      contactReceiver.visible = softened;
      gradients.visible = legacy;
      matte.opacity = settings.opacity;
      gradientMaterial.opacity = settings.opacity;
      contactMaterial.opacity = settings.opacity * 0.72;
      shadow.radius = softened ? settings.softness : 1;
      shadow.bias = settings.bias;
      shadow.normalBias = settings.normalBias;

      if (mapped && mapDirty) updateLight();
      if (softened && contactDirty) {
        for (const [model, { proxy }] of entries) {
          proxy.position.copy(model.position);
          proxy.quaternion.copy(model.quaternion);
          proxy.scale.copy(model.scale);
        }
        contact.render(floorHeight, settings.softness);
        contactDirty = false;
      }
      if (legacy && gradientDirty) {
        for (const [model, { gradient }] of entries) {
          box.setFromObject(model);
          gradient.position.set((box.min.x + box.max.x) / 2, 0, (box.min.z + box.max.z) / 2);
          gradient.scale.set((box.max.x - box.min.x) * 0.58, 1, (box.max.z - box.min.z) * 0.58);
        }
        gradientDirty = false;
      }
    },
  };
}
