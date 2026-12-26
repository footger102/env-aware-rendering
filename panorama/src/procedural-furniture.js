import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';

const unitBox = new BoxGeometry(1, 1, 1);
const finishes = {
  oak: new MeshStandardMaterial({ color: '#90613b', roughness: 0.6 }),
  paint: new MeshStandardMaterial({ color: '#c8e0d8', roughness: 0.44 }),
  metal: new MeshStandardMaterial({ color: '#687681', metalness: 0.88, roughness: 0.32 }),
};

export function buildFurniture({ kind, width, height, depth, thickness, shelves, finish }) {
  const model = new Group();
  const material = finishes[finish];
  const board = Math.min(thickness, kind === 'table' ? height / 4 : height / (shelves + 3));
  function add(name, x, y, z, w, h, d) {
    // Every piece shares one unit box and finish. Metric sizes are expressed
    // through instance transforms, keeping the floor pivot at y = 0.
    const part = new Mesh(unitBox, material);
    part.name = name;
    part.position.set(x, y, z);
    part.scale.set(w, h, d);
    model.add(part);
  }
  if (kind === 'table') {
    const leg = Math.min(thickness, 0.2 * Math.min(width, depth));
    add('Top', 0, height - board / 2, 0, width, board, depth);
    const legHeight = height - board;
    for (const x of [-1, 1]) {
      for (const z of [-1, 1]) {
        add('Leg', x * (width / 2 - leg), legHeight / 2, z * (depth / 2 - leg), leg, legHeight, leg);
      }
    }
  } else {
    const side = Math.min(board, width / 4);
    for (const x of [-1, 1]) add('Upright', x * (width - side) / 2, height / 2, 0, side, height, depth);
    for (let i = 0; i <= shelves + 1; i++) {
      const y = board / 2 + (height - board) * i / (shelves + 1);
      add('Shelf', 0, y, 0, width - 2 * side, board, depth);
    }
  }
  return model;
}

export function bindProceduralFurniture(furniture) {
  const select = document.querySelector('#procedural-kind');
  const shelfControl = document.querySelector('#procedural-shelf-control');
  const dimensions = ['width', 'height', 'depth', 'thickness', 'shelves'];
  const field = (key) => document.querySelector(`#procedural-${key}`);
  function toggleShelfCount() {
    shelfControl.hidden = select.value !== 'shelf';
    field('shelves').disabled = shelfControl.hidden;
  }
  select.addEventListener('change', toggleShelfCount);
  toggleShelfCount();
  document.querySelector('#procedural-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const params = Object.fromEntries(dimensions.map((key) => [key, field(key).valueAsNumber]));
    params.kind = select.value;
    params.finish = field('finish').value;
    furniture.beginPlacement({
      name: params.kind === 'table' ? '절차적 테이블' : '절차적 책장',
      targetHeight: params.height,
      build: () => buildFurniture(params),
    });
  });
}
