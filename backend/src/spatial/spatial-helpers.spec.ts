import { parseBbox } from './bbox';
import {
  MAX_VERTICES_PER_GEOMETRY,
  validateWorkGeometry,
} from './work-geometry';

describe('parseBbox', () => {
  it('parses a valid box (whitespace tolerated)', () => {
    expect(parseBbox(' 80.0, 26.3 ,88.3,30.5 ')).toEqual({
      minLon: 80,
      minLat: 26.3,
      maxLon: 88.3,
      maxLat: 30.5,
    });
  });

  it.each([
    ['80,26,88'], // too few parts
    ['80,26,88,30,1'], // too many
    ['a,26,88,30'], // not a number
    ['88,26,80,30'], // min > max (lon)
    ['80,30,88,26'], // min > max (lat)
    ['80,26,80,30'], // zero width
    ['-181,26,88,30'], // out of range
    ['80,-91,88,30'],
    ['80,,88,30'],
  ])('rejects %s', (value) => {
    expect(parseBbox(value)).toBeNull();
  });
});

describe('validateWorkGeometry', () => {
  const line = {
    type: 'LineString',
    coordinates: [
      [85.32, 27.71],
      [85.33, 27.72],
    ],
  };
  const square = [
    [85.32, 27.71],
    [85.33, 27.71],
    [85.33, 27.72],
    [85.32, 27.72],
    [85.32, 27.71],
  ];

  it.each([
    ['LineString', line],
    [
      'MultiLineString',
      {
        type: 'MultiLineString',
        coordinates: [line.coordinates, line.coordinates],
      },
    ],
    ['Polygon', { type: 'Polygon', coordinates: [square] }],
    ['MultiPolygon', { type: 'MultiPolygon', coordinates: [[square]] }],
  ])('accepts a valid %s', (_name, geometry) => {
    expect(validateWorkGeometry(geometry)).toEqual([]);
  });

  it.each([
    ['null', null, /must be a GeoJSON geometry object/],
    ['an array', [], /must be a GeoJSON geometry object/],
    [
      'a Point',
      { type: 'Point', coordinates: [85.32, 27.71] },
      /type must be one of/,
    ],
    [
      'a lowercase type',
      { type: 'linestring', coordinates: line.coordinates },
      /type must be one of/,
    ],
    [
      'a one-point line',
      { type: 'LineString', coordinates: [[85.32, 27.71]] },
      /at least 2 positions/,
    ],
    ['missing coordinates', { type: 'LineString' }, /at least 2 positions/],
    [
      'a 3D position',
      {
        type: 'LineString',
        coordinates: [
          [85.32, 27.71, 1300],
          [85.33, 27.72, 1300],
        ],
      },
      /\[longitude, latitude\] pair/,
    ],
    [
      'string coordinates',
      {
        type: 'LineString',
        coordinates: [
          ['85.32', '27.71'],
          [85.33, 27.72],
        ],
      },
      /finite numbers/,
    ],
    [
      'longitude out of range',
      {
        type: 'LineString',
        coordinates: [
          [185, 27.71],
          [85.33, 27.72],
        ],
      },
      /longitude 185 is outside/,
    ],
    [
      'latitude out of range',
      {
        type: 'LineString',
        coordinates: [
          [85.32, 97],
          [85.33, 27.72],
        ],
      },
      /latitude 97 is outside/,
    ],
    [
      'an unclosed ring',
      {
        type: 'Polygon',
        coordinates: [square.slice(0, 4).concat([[85.31, 27.7]])],
      },
      /must be closed/,
    ],
    [
      'a short ring',
      {
        type: 'Polygon',
        coordinates: [
          [
            [85.32, 27.71],
            [85.33, 27.71],
            [85.32, 27.71],
          ],
        ],
      },
      /at least 4 positions/,
    ],
    [
      'an empty MultiPolygon',
      { type: 'MultiPolygon', coordinates: [] },
      /non-empty array/,
    ],
  ])('rejects %s', (_name, geometry, message) => {
    expect(validateWorkGeometry(geometry).join(' | ')).toMatch(message);
  });

  it('caps the vertex count', () => {
    const coordinates = Array.from(
      { length: MAX_VERTICES_PER_GEOMETRY + 1 },
      (_, i) => [85 + i * 1e-6, 27.7],
    );
    expect(
      validateWorkGeometry({ type: 'LineString', coordinates }).join(),
    ).toMatch(/maximum is 5000/);
  });

  it('reports at most 10 problems', () => {
    const coordinates = Array.from({ length: 50 }, () => [999, 999]);
    expect(
      validateWorkGeometry({ type: 'LineString', coordinates }),
    ).toHaveLength(10);
  });
});
