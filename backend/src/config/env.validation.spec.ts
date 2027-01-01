import { NodeEnv, validateEnv } from './env.validation';

const DATABASE_URL = 'postgresql://user:pass@localhost:5432/openpermit';
const JWT_SECRET = 'a'.repeat(32);
const required = { DATABASE_URL, JWT_SECRET };

describe('validateEnv', () => {
  it('applies defaults when only the required variables are set', () => {
    const env = validateEnv(required);

    expect(env.NODE_ENV).toBe(NodeEnv.Development);
    expect(env.PORT).toBe(3000);
    expect(env.SWAGGER_ENABLED).toBeUndefined();
    expect(env.JWT_EXPIRES_IN_SECONDS).toBe(3600);
    expect(env.AUTH_THROTTLE_LIMIT).toBe(10);
    expect(env.AUTH_THROTTLE_TTL_SECONDS).toBe(60);
  });

  it('converts string values from process.env', () => {
    const env = validateEnv({
      ...required,
      PORT: '8080',
      NODE_ENV: 'production',
      SWAGGER_ENABLED: 'false',
    });

    expect(env.PORT).toBe(8080);
    expect(env.NODE_ENV).toBe(NodeEnv.Production);
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({ JWT_SECRET })).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-postgres DATABASE_URL', () => {
    expect(() =>
      validateEnv({ JWT_SECRET, DATABASE_URL: 'mysql://localhost/db' }),
    ).toThrow(/postgres:\/\/ or postgresql:\/\//);
  });

  it.each(['0', '70000', 'abc'])('rejects PORT=%s', (PORT) => {
    expect(() => validateEnv({ ...required, PORT })).toThrow(/PORT/);
  });

  it('rejects a non-boolean SWAGGER_ENABLED', () => {
    expect(() => validateEnv({ ...required, SWAGGER_ENABLED: 'yes' })).toThrow(
      /SWAGGER_ENABLED/,
    );
  });

  it('requires a JWT_SECRET of at least 32 characters', () => {
    expect(() => validateEnv({ DATABASE_URL })).toThrow(/JWT_SECRET/);
    expect(() =>
      validateEnv({ DATABASE_URL, JWT_SECRET: 'too-short' }),
    ).toThrow(/at least 32 characters/);
  });

  it.each(['30', '100000'])('rejects JWT_EXPIRES_IN_SECONDS=%s', (value) => {
    expect(() =>
      validateEnv({ ...required, JWT_EXPIRES_IN_SECONDS: value }),
    ).toThrow(/JWT_EXPIRES_IN_SECONDS/);
  });

  it('accepts a valid SERVICE_AREA_BBOX', () => {
    expect(
      validateEnv({ ...required, SERVICE_AREA_BBOX: '80.0,26.3,88.3,30.5' })
        .SERVICE_AREA_BBOX,
    ).toBe('80.0,26.3,88.3,30.5');
  });

  it.each(['80,26,88', '88.3,26.3,80.0,30.5', '80,26,200,30'])(
    'rejects SERVICE_AREA_BBOX=%s',
    (value) => {
      expect(() =>
        validateEnv({ ...required, SERVICE_AREA_BBOX: value }),
      ).toThrow(/SERVICE_AREA_BBOX/);
    },
  );

  it('validates APP_TIMEZONE', () => {
    expect(validateEnv(required).APP_TIMEZONE).toBe('Asia/Kathmandu');
    expect(
      validateEnv({ ...required, APP_TIMEZONE: 'Europe/London' }).APP_TIMEZONE,
    ).toBe('Europe/London');
    expect(() =>
      validateEnv({ ...required, APP_TIMEZONE: 'Mars/Olympus_Mons' }),
    ).toThrow(/APP_TIMEZONE/);
  });
});
