// Development only: deterministic, offline generation; --check never writes files.
import { readFile, writeFile } from 'node:fs/promises';
import openapiTS, { astToString } from 'openapi-typescript';

const schema = new URL('../../api/openapi.yaml', import.meta.url);
const output = new URL('../src/lib/api.gen.ts', import.meta.url);
const ast = await openapiTS(schema, { silent: true });
const text = '// R7: Generated from api/openapi.yaml; kept together to preserve references.\n'
  + '// Regenerate with npm run api:generate; do not edit by hand.\n'
  + astToString(ast);
if (process.argv.includes('--check')) {
  const current = await readFile(output, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  if (current !== text) {
    console.error('Generated API types are stale. Run npm run api:generate.');
    process.exitCode = 1;
  }
} else await writeFile(output, text);
