import { NodeEnv, validateEnv } from './env.validation';

const DATABASE_URL = 'postgresql://user:pass@localhost:5432/openpermit';

describe('validateEnv', () => {
  it('applies defaults when only DATABASE_URL is set', () => {
    const env = validateEnv({ DATABASE_URL });

    expect(env.NODE_ENV).toBe(NodeEnv.Development);
    expect(env.PORT).toBe(3000);
    expect(env.SWAGGER_ENABLED).toBeUndefined();
  });

  it('converts string values from process.env', () => {
    const env = validateEnv({
      DATABASE_URL,
      PORT: '8080',
      NODE_ENV: 'production',
      SWAGGER_ENABLED: 'false',
    });

    expect(env.PORT).toBe(8080);
    expect(env.NODE_ENV).toBe(NodeEnv.Production);
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-postgres DATABASE_URL', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /postgres:\/\/ or postgresql:\/\//,
    );
  });

  it.each(['0', '70000', 'abc'])('rejects PORT=%s', (PORT) => {
    expect(() => validateEnv({ DATABASE_URL, PORT })).toThrow(/PORT/);
  });

  it('rejects a non-boolean SWAGGER_ENABLED', () => {
    expect(() => validateEnv({ DATABASE_URL, SWAGGER_ENABLED: 'yes' })).toThrow(
      /SWAGGER_ENABLED/,
    );
  });
});
