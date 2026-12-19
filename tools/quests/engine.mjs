// Runs engine modules (TypeScript) from the command line, through the same Vite that builds the game.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';

export const ROOT = resolve(import.meta.dirname, '../..');
export const readJson = async (path) => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));

/** Calls `work(load)`, where `load('/src/…')` imports a module. */
export async function withEngine(work) {
  const server = await createServer({ root: ROOT, server: { middlewareMode: true, ws: false, watch: null }, appType: 'custom', logLevel: 'error' });
  try {
    return await work((path) => server.ssrLoadModule(path));
  } finally {
    await server.close();
  }
}
