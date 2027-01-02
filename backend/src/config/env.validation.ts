import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateIf,
  ValidationError,
  validateSync,
} from 'class-validator';
import { parseBbox } from '../spatial/bbox';
import { isValidTimeZone } from '../common/clock/calendar-today';

export enum NodeEnv {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

const parseBoolean = (value: unknown): unknown => {
  if (value === undefined || typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value; // left as-is so @IsBoolean reports it
};

/**
 * Every environment variable the application reads. Validated once at
 * startup so a misconfigured deployment fails fast instead of at first use.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  @IsString()
  @Matches(/^postgres(ql)?:\/\//, {
    message: 'DATABASE_URL must be a postgres:// or postgresql:// URL',
  })
  DATABASE_URL: string;

  /** Comma-separated list of allowed browser origins. CORS is off if unset. */
  @IsOptional()
  @IsString()
  CORS_ORIGINS?: string;

  /** Defaults to enabled outside production. */
  @IsOptional()
  @Transform(({ obj }) =>
    parseBoolean((obj as Record<string, unknown>).SWAGGER_ENABLED),
  )
  @IsBoolean()
  SWAGGER_ENABLED?: boolean;

  /** HMAC key for signing access tokens. Generate with `openssl rand -base64 48`. */
  @IsString()
  @MinLength(32, { message: 'JWT_SECRET must be at least 32 characters' })
  JWT_SECRET: string;

  /** Access token lifetime in seconds (default 1 hour). */
  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(86400)
  JWT_EXPIRES_IN_SECONDS: number = 3600;

  /** Max login/register attempts per client IP per window. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  AUTH_THROTTLE_LIMIT: number = 10;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  AUTH_THROTTLE_TTL_SECONDS: number = 60;

  /**
   * Optional "minLon,minLat,maxLon,maxLat" (WGS 84). When set, permit
   * geometries must lie inside it, which catches swapped lat/lon input.
   * Example for Nepal: 80.0,26.3,88.3,30.5
   */
  @IsOptional()
  @IsString()
  SERVICE_AREA_BBOX?: string;

  /** Work sites closer than this (metres) are flagged as proximity conflicts. */
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.5)
  @Max(100)
  CONFLICT_BUFFER_METERS: number = 5;

  /**
   * Non-overlapping work periods this many days apart (or fewer) on the same
   * stretch are reported as "Dig Once" coordination opportunities. 0 disables.
   */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(730)
  COORDINATION_WINDOW_DAYS: number = 90;

  /**
   * IANA time zone that defines "today" for date rules (e.g. a permit cannot
   * be submitted with a start date in the past).
   */
  @IsString()
  APP_TIMEZONE: string = 'Asia/Kathmandu';

  /**
   * Set when running behind a reverse proxy / load balancer so client IPs
   * (used for rate limiting and audit logs) come from X-Forwarded-For.
   * A hop count ("1"), "true", or an Express trust-proxy list
   * ("loopback, 10.0.0.0/8"). Unset = trust no proxy.
   */
  @IsOptional()
  @IsString()
  TRUST_PROXY?: string;

  /**
   * Folder for uploaded registration documents (identity papers,
   * certificates). Must not be inside anything served to the web; back it up
   * with the database. Relative paths are resolved from the working directory.
   */
  @IsString()
  @MinLength(1)
  UPLOAD_DIR: string = 'storage/uploads';

  /**
   * Where registration documents are kept: "disk" (UPLOAD_DIR, for a normal
   * server) or "vercel-blob" (a private Vercel Blob store, for serverless
   * hosting, where browsers upload straight to storage).
   */
  @IsIn(['disk', 'vercel-blob'])
  STORAGE_DRIVER: 'disk' | 'vercel-blob' = 'disk';

  /** Read-write token of the private Vercel Blob store (vercel-blob only). */
  @ValidateIf(
    (env: EnvironmentVariables) => env.STORAGE_DRIVER === 'vercel-blob',
  )
  @IsString()
  @MinLength(20, {
    message:
      'BLOB_READ_WRITE_TOKEN is required when STORAGE_DRIVER=vercel-blob',
  })
  BLOB_READ_WRITE_TOKEN?: string;

  /**
   * Most database connections one server process opens. Keep it small on
   * serverless hosting, where many copies run at once (e.g. 3).
   */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  DATABASE_POOL_MAX: number = 10;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(env, { skipMissingProperties: false });

  if (
    env.SERVICE_AREA_BBOX !== undefined &&
    !parseBbox(env.SERVICE_AREA_BBOX)
  ) {
    errors.push(
      Object.assign(new ValidationError(), {
        property: 'SERVICE_AREA_BBOX',
        constraints: {
          bbox: 'SERVICE_AREA_BBOX must be "minLon,minLat,maxLon,maxLat" within WGS 84 ranges, with min < max',
        },
      }),
    );
  }

  if (!isValidTimeZone(env.APP_TIMEZONE)) {
    errors.push(
      Object.assign(new ValidationError(), {
        property: 'APP_TIMEZONE',
        constraints: {
          timeZone: `APP_TIMEZONE must be an IANA time zone such as Asia/Kathmandu`,
        },
      }),
    );
  }

  if (errors.length > 0) {
    const details = errors
      .map(
        (error) =>
          `  - ${error.property}: ${Object.values(error.constraints ?? {}).join(', ')}`,
      )
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  return env;
}
