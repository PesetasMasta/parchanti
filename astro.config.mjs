// Static site, served from the root of kolekceparchant.cz. No base path is
// set, so links are root-relative and the built site must be previewed over
// HTTP (node scripts/serve.mjs dist), not file://.
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://kolekceparchant.cz',
  integrations: [sitemap()],
});
