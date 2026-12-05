import { spawnSync } from 'node:child_process';

const env = { ...process.env, RATWEBS_EXAMPLES: '0' };

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

run('npx', ['astro', 'build']);
run('npx', ['pagefind', '--site', 'dist']);
