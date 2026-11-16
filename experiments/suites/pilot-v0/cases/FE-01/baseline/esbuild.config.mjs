// SPDX-License-Identifier: MIT
// Copyright contributors to the kepler.gl project

import esbuild from 'esbuild';
import {copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

await esbuild.build({
  absWorkingDir: root,
  platform: 'browser',
  format: 'iife',
  entryPoints: ['src/app.tsx'],
  outfile: 'dist/bundle.js',
  bundle: true,
  minify: true,
  define: {
    NODE_ENV: '"production"',
    'process.env.NODE_DEBUG': 'false'
  },
  plugins: [
    {
      // styled-components: @hubble.gl/react nests its own copy.
      name: 'dedupe-singletons',
      setup(build) {
        build.onResolve({filter: /^(styled-components|react$|react-dom$)/}, async args => {
          if (args.pluginData?.deduped) return;
          return build.resolve(args.path, {
            resolveDir: root,
            kind: args.kind,
            pluginData: {deduped: true}
          });
        });
      }
    }
  ]
});

await copyFile(new URL('src/index.html', import.meta.url), new URL('dist/index.html', import.meta.url));
