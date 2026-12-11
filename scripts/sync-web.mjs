// app/ → 각 플랫폼 래퍼(desktop/www, mobile/www)로 복사. 빌드 직전에 실행합니다.
import { cp, rm, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'app');
for (const target of ['desktop/www', 'mobile/www']) {
  const dest = join(root, target);
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  await cp(src, dest, { recursive: true });
  console.log('synced →', target);
}
