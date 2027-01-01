import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Opts a route out of authentication. Everything else requires a user. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
