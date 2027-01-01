// Side-effect import for the rate-limiting suite. It must be imported before
// anything that loads AppModule, because ConfigModule reads the environment
// when AppModule is first loaded (each test file has its own module registry).
process.env.AUTH_THROTTLE_LIMIT = '3';
