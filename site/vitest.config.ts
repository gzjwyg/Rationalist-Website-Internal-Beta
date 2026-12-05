import { defineConfig } from 'vitest/config';
import { parse } from 'yaml';

export default defineConfig({
  plugins: [{
    name: 'test-yaml',
    transform(code, id) {
      if (id.endsWith('.yaml')) return { code: `export default ${JSON.stringify(parse(code))};`, map: null };
    },
  }],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
