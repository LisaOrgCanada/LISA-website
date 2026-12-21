// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// https://astro.new/config
export default defineConfig({
  site: 'https://lisaorg.ca',
  // Astro's default HTML compression eats the space where a line break
  // sits next to an inline link ("withCar", "theDaily"). Keep whitespace.
  compressHTML: false,
  build: {
    // Emit /index.html, /austin.html, /articles/vivaldi.html, ...
    // so every existing .html URL is preserved exactly.
    format: 'file',
  },
  integrations: [sitemap({ filter: (page) => !page.includes('/about') && !page.includes('/members') })],
});
