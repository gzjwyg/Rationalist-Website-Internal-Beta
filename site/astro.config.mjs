// @ts-check
import { defineConfig } from 'astro/config';
import { parse as parseYaml } from 'yaml';

/** `import changelog from '…/data/changelog.yaml'` → the parsed object, in pages and client scripts
 *  alike, without shipping a YAML parser to the browser. */
const yamlModules = {
  name: 'rw-yaml',
  enforce: /** @type {const} */ ('pre'),
  transform(/** @type {string} */ code, /** @type {string} */ id) {
    if (!id.endsWith('.yaml')) return;
    return { code: `export default ${JSON.stringify(parseYaml(code))};`, map: null };
  },
};

export default defineConfig({
  // The public address of the site (used for RSS, share cards and citations).
  site: process.env.SITE_URL ?? 'http://localhost:18961',
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  // Keep whitespace predictable around inline elements in Chinese text.
  compressHTML: true,
  // Nothing is loaded from third-party hosts, so the site stays fast in mainland China.
  devToolbar: { enabled: false },
  vite: {
    plugins: [yamlModules],
    server: {
      watch: { ignored: ['**/dist/**'] },
    },
  },
});
