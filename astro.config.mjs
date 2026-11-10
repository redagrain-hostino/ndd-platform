// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import node from '@astrojs/node';

// https://astro.build/config
export default defineConfig({
  security: {
    checkOrigin: false,
  },
  adapter: node({
    mode: 'standalone',
  }),
  vite: {
    plugins: [tailwindcss()],
    // better-sqlite3 is a native Node addon — keep it out of Vite's SSR bundle
    ssr: {
      external: ['better-sqlite3'],
    },
  },
});
