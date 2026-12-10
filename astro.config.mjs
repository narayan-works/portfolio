// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
// https://astro.build/config
export default defineConfig({
  redirects: { '/archive': '/craft' },
  site: 'https://www.narayan.works',
  integrations: [mdx(), sitemap(), react()]
});