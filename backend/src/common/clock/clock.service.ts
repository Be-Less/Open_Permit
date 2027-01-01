import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../../config/env.validation';
import { calendarDateIn } from './calendar-today';

/**
 * The application's notion of "now". Injected (rather than calling
 * `new Date()` directly) so date rules can be tested on fixed dates.
 */
@Injectable()
export class Clock {
  private readonly timeZone: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.timeZone = config.get('APP_TIMEZONE', { infer: true });
  }

  now(): Date {
    return new Date();
  }

  /** Today's calendar date in APP_TIMEZONE, as "YYYY-MM-DD". */
  today(): string {
    return calendarDateIn(this.now(), this.timeZone);
  }
}
