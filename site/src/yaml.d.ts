// YAML files import as their parsed value (see the rw-yaml plugin in astro.config.mjs).
declare module '*.yaml' {
  const value: unknown;
  export default value;
}
