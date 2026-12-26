import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Plane,
  PlaneGeometry,
  Vector3,
} from 'three';

export function createProxyFloor(scene, bounds, height) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const yUp = new Vector3(0, 1, 0);
  const plane = new Plane(yUp, -height);
  const group = new Group();
  group.name = 'Local scene · floor proxy';
  group.position.y = height;
  group.visible = false;

  const surface = new Mesh(
    new PlaneGeometry(maxX - minX, maxZ - minZ),
    new MeshBasicMaterial({ color: '#54e4be', opacity: 0.12, transparent: true, depthWrite: false, toneMapped: false }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  group.add(surface);

  // Half-metre divisions stay metric even when the footprint is not square.
  const vertices = [];
  const line = (x1, z1, x2, z2) => vertices.push(x1, 0.002, z1, x2, 0.002, z2);
  for (let x = Math.ceil(minX * 2) / 2; x < maxX; x += 0.5) line(x, minZ, x, maxZ);
  for (let z = Math.ceil(minZ * 2) / 2; z < maxZ; z += 0.5) line(minX, z, maxX, z);
  line(minX, minZ, maxX, minZ);
  line(maxX, minZ, maxX, maxZ);
  line(maxX, maxZ, minX, maxZ);
  line(minX, maxZ, minX, minZ);
  const grid = new BufferGeometry();
  grid.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  group.add(new LineSegments(grid, new LineBasicMaterial({
    color: '#74ebc6', opacity: 0.78, transparent: true, depthWrite: false, toneMapped: false,
  })));
  scene.add(group);

  return {
    bounds,
    get height() { return group.position.y; },
    setHeight(value) {
      group.position.y = value;
      plane.constant = -value;
    },
    setDebug(visible) { group.visible = visible; },
    intersect(ray) {
      // Analytic ray-plane intersection is independent of the debug mesh.
      if (ray.direction.y >= -0.0001) return null;
      const point = ray.intersectPlane(plane, new Vector3());
      if (!point || point.x < minX || point.x > maxX || point.z < minZ || point.z > maxZ) return null;
      return point;
    },
  };
}
