import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const binary = process.argv[2];
if (!binary) throw new Error('Usage: node panorama/tools/optimize-models.mjs <path-to-native-gltfpack-1.3>');

const root = fileURLToPath(new URL('../public/assets/', import.meta.url));
const source = join(root, 'furniture');
const destination = join(root, 'furniture-optimized');
mkdirSync(destination, { recursive: true });
for (const file of readdirSync(source)) {
  if (!file.endsWith('.glb')) continue;
  const result = spawnSync(resolve(binary), [
    '-i', join(source, file), '-o', join(destination, file),
    '-cc', '-ce', 'ext', '-si', '0.65', '-se', '0.006', '-tc', '-tu', 'normal', '-tj', '2', '-v',
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`gltfpack failed on ${file}`);
}
