import { defineConfig } from 'vite';

// base 用相對路徑，放在 GitHub Pages 的子路徑（/dog-biang/）也能跑。
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
  server: { host: true },
});
