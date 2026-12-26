import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  build: {
    // `_plugins/portfolio.rb` merges dist/ into the Jekyll site, where /assets
    // already belongs to the blog.
    assetsDir: 'portfolio'
  }
});
