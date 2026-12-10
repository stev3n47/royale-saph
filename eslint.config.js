import js from '@eslint/js';
import globals from 'globals';
import { defineConfig } from 'eslint/config';

// The simulation stays renderer-free: no three.js, and nothing that could pull it in.
const simulationImports = {
  'no-restricted-imports': ['error', {
    paths: [{ name: 'three', message: 'Simulation code must not import three.js.' }],
    patterns: [
      { group: ['three/*'], message: 'Simulation code must not import three.js.' },
      {
        group: ['**/engine/*', '**/assets/*', '**/ui/*', '**/input/*', '**/audio/*', '**/world/mapBuild*', '**/world/stormPreview*', '**/main*', '**/match*'],
        message: 'Simulation code may only import src/core, src/gameplay, and THREE-free src/world modules.',
      },
    ],
  }],
};

export default defineConfig([
  { ignores: ['dist/', 'node_modules/', 'test-results/', 'playwright-report/', 'public/', 'tools/assets/'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    files: ['scripts/**', 'tests/**', '*.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['src/core/**/*.js', 'src/gameplay/**/*.js', 'src/world/mapGen.js', 'src/world/spatialGrid.js', 'src/world/tiles.js', 'src/engine/spriteAnim.js'],
    rules: simulationImports,
  },
]);
