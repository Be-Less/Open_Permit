import { describe, expect, it } from 'vitest';
import { formatBytes, suggestCode } from './format';

describe('formatBytes', () => {
  it('uses bytes, KB or MB as fits', () => {
    expect(formatBytes(900)).toBe('900 bytes');
    expect(formatBytes(820 * 1024)).toBe('820 KB');
    expect(formatBytes(1.4 * 1024 * 1024)).toBe('1.4 MB');
  });
});

describe('suggestCode', () => {
  it('takes the initials of a longer name, skipping small words', () => {
    expect(suggestCode('Nepal Water Supply Corporation')).toBe('NWSC');
    expect(suggestCode('Himal Builders Pvt. Ltd.')).toBe('HB');
    expect(suggestCode('Department of Roads')).toBe('DR');
  });

  it('shortens a one-word name', () => {
    expect(suggestCode('Worldlink')).toBe('WORLDL');
    expect(suggestCode('')).toBe('');
  });
});
