export default {
  // Build both ESM and CJS
  esmDialects: ['esm'],
  cjsDialects: ['cjs'],
  
  // Include source maps
  sourcemap: true,
  
  // Build declarations
  declarations: true,
  
  // Exclude test files from build
  exclude: ['**/*.test.ts', '**/__tests__/**']
};
