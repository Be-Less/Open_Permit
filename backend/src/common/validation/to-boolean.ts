import { Transform } from 'class-transformer';

/**
 * Parses "true" / "false" query-string values. Anything else is passed
 * through unchanged so that @IsBoolean() reports it.
 * (Implicit conversion would turn "false" into true.)
 */
export const ToBoolean = () =>
  Transform(({ obj, key }) => {
    const value = (obj as Record<string, unknown>)[key];
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  });
