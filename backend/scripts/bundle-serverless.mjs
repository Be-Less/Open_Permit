// Bundles the compiled API (dist/serverless.js) into ONE CommonJS file for
// Vercel Functions. Vercel's Node runtime cannot require() ES modules, and
// NestJS 12 ships only as ES modules, so they are converted and inlined here.
import { build } from 'esbuild';

await build({
  entryPoints: ['dist/serverless.js'],
  outfile: 'dist-vercel/serverless.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  // NestJS and class-validator rely on class and function names.
  keepNames: true,
  legalComments: 'none',
  external: [
    // Native addon: loaded from node_modules with its prebuilt binary.
    'argon2',
    // Optional packages, loaded only if installed (they are not).
    'pg-native',
    '@nestjs/microservices',
    '@nestjs/microservices/*',
    '@nestjs/websockets',
    '@nestjs/websockets/*',
    'class-transformer/storage',
    '@fastify/static',
  ],
  // ES modules may read import.meta.url; give them this file's URL.
  define: { 'import.meta.url': '__bundleUrl' },
  banner: { js: "const __bundleUrl = require('node:url').pathToFileURL(__filename).href;" },
  logLevel: 'warning',
});
console.log('Bundled dist-vercel/serverless.cjs');
