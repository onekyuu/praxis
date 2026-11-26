import { existsSync } from 'node:fs';
import { findPackageJSON } from 'node:module';
import { dirname, join } from 'node:path';

import type { ClientId } from './contracts.js';

// The npm tarball ships dist and content. A source checkout also owns the TypeScript entry.
// Resolve from the running CLI so launching the npm binary inside a checkout stays a release install.
const manifest = findPackageJSON(import.meta.url);
if (!manifest) throw new Error('Cannot locate the Praxis package manifest.');
const development = existsSync(join(dirname(manifest), 'src', 'index.ts'));

export const marketplaceName = development ? 'praxis-local' : 'praxis';

export function marketplaceDirectory(home: string, client: ClientId): string {
  return join(
    home,
    '.local',
    'share',
    'praxis',
    client,
    development ? 'marketplace-local' : 'marketplace',
  );
}
