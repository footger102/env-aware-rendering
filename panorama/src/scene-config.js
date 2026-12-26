export function assetUrl(path) {
  return `${import.meta.env.BASE_URL}assets/${path}`;
}

export const roomPreset = {
  background: 'hdri/lebombo_4k.hdr',
  backgroundLow: 'hdri/lebombo_1k.hdr',
  environment: 'hdri/lebombo_1k.hdr',
  heading: 25,
  cameraHeight: 1.55,
  floorHeight: 0,
  // Visual fit to Lebombo's baseboards; the capture has no metric survey.
  floorBounds: { minX: -2.15, maxX: 1.98, minZ: -1.18, maxZ: 2.65 },
  view: { yaw: 180, pitch: -17, fov: 64 },
  exposure: 1,
  environmentIntensity: 1,
  conventional: { ambient: 0.65, direct: 2.1, azimuth: 70, elevation: 32, color: '#fff5e6' },
  shadow: { mode: 'soft', opacity: 0.47, azimuth: 70, elevation: 32, softness: 4, bias: -0.00015, normalBias: 0.003 },
};

export const furnitureCatalog = [
  { id: 'armchair', name: '모던 암체어', icon: '▰', targetHeight: 1.0, file: 'modern_arm_chair_01.glb' },
  { id: 'coffee-table', name: '커피 테이블', icon: '▱', targetHeight: 0.6, file: 'modern_coffee_table_01.glb' },
  { id: 'side-table', name: '사이드 테이블', icon: '▣', targetHeight: 0.45, file: 'side_table_01.glb' },
].map((item) => ({
  ...item,
  url: assetUrl(`furniture/${item.file}`),
  optimized: assetUrl(`furniture-optimized/${item.file}`),
}));
