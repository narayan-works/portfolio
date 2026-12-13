// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';
import scootchNotes from 'scootch/vite';
// https://astro.build/config
export default defineConfig({
  redirects: { '/archive': '/craft', '/works/lab4c': '/works/lab-commons', '/works/cybernetics-commons': '/works/lab-commons' },
  site: 'https://www.narayan.works',
  integrations: [mdx(), sitemap({ filter: (page) => !page.includes('/debug') }), react()],
  vite: { plugins: [scootchNotes()] }
});