import { Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry } from 'three';

export function createMaterialSamples(scene) {
  const group = new Group();
  group.name = 'Synthetic objects · material comparison';
  group.visible = false;
  const sphere = new SphereGeometry(0.23, 40, 24);
  const materials = [
    new MeshStandardMaterial({ color: '#c9c9c9', roughness: 0.95, metalness: 0 }),
    new MeshPhysicalMaterial({ color: '#c9c9c9', roughness: 0.64, metalness: 1 }),
    new MeshPhysicalMaterial({ color: '#c9c9c9', roughness: 0.08, metalness: 1 }),
  ];
  for (const [index, material] of materials.entries()) {
    const sample = new Mesh(sphere, material);
    // From Lebombo's default +Z view, +X is screen-left. All samples keep
    // the same size, placement and base color during mode comparisons.
    sample.position.set((1 - index) * 0.63, 0.93, 2.07);
    group.add(sample);
  }
  scene.add(group);

  return {
    setVisible(value) { group.visible = value; },
    setFloorHeight(value) { group.position.y = value; },
  };
}
