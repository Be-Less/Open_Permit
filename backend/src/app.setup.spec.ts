import { parseTrustProxy } from './app.setup';

describe('parseTrustProxy', () => {
  it.each([
    ['1', 1],
    ['2', 2],
    ['true', true],
    ['false', false],
    ['loopback, 10.0.0.0/8', 'loopback, 10.0.0.0/8'],
  ])('%s -> %p', (input, expected) => {
    expect(parseTrustProxy(input)).toBe(expected);
  });
});
