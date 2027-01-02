// Vercel Function: every /api/* request is forwarded here (see vercel.json).
// The API itself is compiled into backend/dist during the build.
module.exports = require('../backend/dist/serverless.js').default;
