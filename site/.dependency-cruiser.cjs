module.exports = {
  forbidden: [
    {
      name: 'build-library-not-browser', severity: 'error',
      from: { path: '^src/lib/' }, to: { path: '^src/(scripts|components|pages)/' },
    },
    {
      name: 'lab-is-isolated', severity: 'error',
      from: { pathNot: '^src/(lab/|pages/lab)' }, to: { path: '^src/lab/' },
    },
    { name: 'no-cycles', severity: 'error', from: {}, to: { circular: true } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    includeOnly: '^src/',
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
  },
};
