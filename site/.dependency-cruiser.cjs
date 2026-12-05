module.exports = {
  forbidden: [
    {
      name: 'build-library-not-browser', severity: 'error',
      from: { path: '^src/lib/' }, to: { path: '^src/(scripts|components|pages)/' },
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
