import { defineConfig } from 'vite';

// base 用相對路徑，放在 GitHub Pages 的子路徑（/dog-biang/）也能跑。
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    // index.html 是遊戲；gallery.html 是檢查狗模型和動作用的展示間
    rollupOptions: { input: { main: 'index.html', gallery: 'gallery.html' } },
  },
  server: { host: true },
});
