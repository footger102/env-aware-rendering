export const scenePreset = {
  id: 'sample-room',
  title: '실내 스캔 샘플',
  splatUrl: '/assets/sample-room/room.spz',
  splatCount: 499_992,
  floorPadding: 0.08,
  floorHeightOffset: 0.035,
  walkView: {
    positionXZ: [0.2, -0.9],
    targetXZ: [-0.9, -2.3],
    eyeHeight: 1.55,
  },
  lighting: {
    ambient: 0.72,
    direct: 1.8,
    azimuth: 225,
    elevation: 42,
    color: '#ffe3c2',
  },
};

export const furnitureCatalog = [
  {
    id: 'armchair',
    name: '모던 암체어',
    detail: '높이 1.0 m',
    icon: '▰',
    targetHeight: 1.0,
    url: '/assets/furniture/modern_arm_chair_01.glb',
  },
  {
    id: 'coffee-table',
    name: '커피 테이블',
    detail: '높이 0.6 m',
    icon: '▱',
    targetHeight: 0.6,
    url: '/assets/furniture/modern_coffee_table_01.glb',
  },
  {
    id: 'side-table',
    name: '사이드 테이블',
    detail: '높이 0.45 m',
    icon: '▱',
    targetHeight: 0.45,
    url: '/assets/furniture/side_table_01.glb',
  },
];
