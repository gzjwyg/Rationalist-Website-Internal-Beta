// @ts-check
import { defineConfig } from 'astro/config';
import { parse as parseYaml } from 'yaml';

/** `import rules from '…/api/progression.yaml'` → the parsed object, in pages and client scripts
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
      // api/progression.yaml lives outside site/.
      fs: { allow: ['..'] },
      // `npm run mock` serves the API contract locally; the dev server forwards /api to it. It also
      // plays the shared account service (/account). With the real services, set ACCOUNT_DEV_URL
      // (for example http://127.0.0.1:8790) to send /account there instead.
      proxy: {
        '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true },
        '/account': { target: process.env.ACCOUNT_DEV_URL ?? 'http://127.0.0.1:8787' },
      },
      watch: { ignored: ['**/dist/**'] },
    },
  },
});
