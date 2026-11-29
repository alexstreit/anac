import { defineConfig } from 'vitest/config';

// Relative base so the built site works from any folder (e.g. GitHub Pages).
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
