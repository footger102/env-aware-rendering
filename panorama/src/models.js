import { Box3, Group, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl, furnitureCatalog } from './scene-config.js';

function normalizeModel(scene, targetHeight) {
  const bounds = new Box3().setFromObject(scene);
  const height = bounds.max.y - bounds.min.y;
  if (bounds.isEmpty() || !(height > 0)) throw new Error('모델의 크기를 확인할 수 없습니다.');
  const offset = bounds.getCenter(new Vector3()).negate();
  offset.y = -bounds.min.y;
  return { scene, offset, baseScale: targetHeight / height };
}

export function instantiateModel(model) {
  // Recenter the instance's pivot without editing shared geometry or materials.
  const base = new Group();
  const offset = new Group();
  offset.position.copy(model.offset);
  offset.add(model.scene.clone(true));
  base.add(offset);
  base.scale.setScalar(model.baseScale);
  return base;
}

export function disposeModel(model) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const images = new Set();
  model.scene.traverse((node) => {
    if (!node.isMesh) return;
    geometries.add(node.geometry);
    for (const material of [node.material].flat()) {
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
    }
  });
  for (const texture of textures) {
    if (texture.source.data?.close) images.add(texture.source.data);
    texture.dispose();
  }
  for (const image of images) image.close();
  for (const material of materials) material.dispose();
  for (const geometry of geometries) geometry.dispose();
}

export function createModelStore(renderer, onLoaded) {
  const loader = new GLTFLoader();
  const cache = new Map();
  let codecs;

  function prepareCodecs() {
    if (!codecs) {
      // Ordinary GLBs do not pay for downloading or initializing these decoders.
      codecs = Promise.all([
        import('three/addons/loaders/KTX2Loader.js'),
        import('three/addons/libs/meshopt_decoder.module.js'),
      ]).then(([{ KTX2Loader }, { MeshoptDecoder }]) => {
        const ktx = new KTX2Loader().setTranscoderPath(assetUrl('decoders/basis/')).setWorkerLimit(2).detectSupport(renderer);
        loader.setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder);
      }).catch((error) => {
        codecs = undefined;
        throw error;
      });
    }
    return codecs;
  }

  async function read(definition, variant, { signal, cache: cacheMode = 'default' } = {}) {
    const path = variant === 'optimized' ? definition.optimized : definition.url;
    const url = new URL(path, document.baseURI);
    const started = performance.now();
    const transfer = fetch(url, { signal, cache: cacheMode }).then(async (response) => {
      if (!response.ok) throw new Error(`GLB HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      return { buffer, fetched: performance.now() };
    });
    const [{ buffer, fetched }] = await Promise.all([transfer, variant === 'optimized' && prepareCodecs()]);
    signal?.throwIfAborted();
    const gltf = await loader.parseAsync(buffer, new URL('.', url).href);
    return {
      ...normalizeModel(gltf.scene, definition.targetHeight),
      definition,
      bytes: buffer.byteLength,
      downloadMs: fetched - started,
      totalMs: performance.now() - started,
    };
  }

  return {
    get(definition, variant) {
      if (definition.build) return Promise.resolve(normalizeModel(definition.build(), definition.targetHeight));
      const key = `${definition.id}:${variant}`;
      if (!cache.has(key)) {
        const pending = read(definition, variant).then((model) => {
          onLoaded?.(model);
          return model;
        }).catch((error) => {
          cache.delete(key);
          throw error;
        });
        cache.set(key, pending);
      }
      return cache.get(key);
    },
    async loadFixture(variant, signal) {
      const started = performance.now();
      const results = await Promise.allSettled(furnitureCatalog.map((item) => read(item, variant, { signal, cache: 'no-store' })));
      const models = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
      const failure = results.find((result) => result.status === 'rejected');
      if (failure || signal.aborted) {
        models.forEach(disposeModel);
        throw failure?.reason ?? signal.reason;
      }
      return { models, loadMs: performance.now() - started, bytes: models.reduce((total, model) => total + model.bytes, 0) };
    },
  };
}
