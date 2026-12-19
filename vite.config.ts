import { cpSync, createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const FOLDERS = ['maps', 'assets'];
const TYPES: Record<string, string> = { '.json': 'application/json', '.geojson': 'application/json', '.png': 'image/png' };

/** Serves `maps/` and `assets/` from the repository root in dev and copies them into the build. */
function staticFolders(): Plugin {
  let root = '';
  let out = '';
  return {
    name: 'static-folders',
    configResolved(config) {
      root = config.root;
      out = resolve(root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = normalize(decodeURIComponent((req.url ?? '').split('?')[0]!)).replace(/^[\\/]+/, '');
        const file = join(root, path);
        if (!FOLDERS.includes(path.split(/[\\/]/)[0]!) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      for (const folder of FOLDERS) {
        const from = join(root, folder);
        if (existsSync(from) && readdirSync(from).length) cpSync(from, join(out, folder), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [staticFolders()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
