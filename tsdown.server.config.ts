import { isAbsolute } from 'node:path';
import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: 'server/server.ts',
  unbundle: true,
  external: (id) => {
    if (id.includes('/node_modules/') || id.includes('\\node_modules\\')) return true;
    if (isAbsolute(id)) return false;
    return /^[^./]/.test(id);
  },
  tsconfig: 'tsconfig.server.json',
  outExtensions: () => ({
    js: '.js',
  }),
});
