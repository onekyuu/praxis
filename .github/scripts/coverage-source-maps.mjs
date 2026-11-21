import { setSourceMapsSupport } from 'node:module';

// The CLI upgrade fixtures load compiled copies from temporary npm installations.
setSourceMapsSupport(true, { nodeModules: true });
