// Vercel Function: every /api/* request is forwarded here (see vercel.json).
// The API is compiled and bundled into one CommonJS file during the build
// (backend/scripts/bundle-serverless.mjs), because Vercel's Node runtime
// cannot require() the ES modules NestJS ships as.
module.exports = require('../backend/dist-vercel/serverless.cjs').default;
