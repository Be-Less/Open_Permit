import { describe, expect, it } from 'vitest';
import { geometryPaths, lineFromPoints, markerPoint, routeLengthMeters } from './geo';

describe('geo helpers', () => {
  it('turns clicked map points ([lat, lon]) into a GeoJSON line ([lon, lat])', () => {
    expect(lineFromPoints([[27.69, 85.34], [27.691, 85.3412345678]])).toEqual({
      type: 'LineString',
      coordinates: [
        [85.34, 27.69],
        [85.3412346, 27.691], // rounded to 7 decimals (~1 cm)
      ],
    });
  });

  it('measures a route in metres', () => {
    // 0.001 degrees of longitude at 27.69 N is about 98.5 m.
    const length = routeLengthMeters([[27.69, 85.34], [27.69, 85.341]]);
    expect(length).toBeGreaterThan(97);
    expect(length).toBeLessThan(100);
    expect(routeLengthMeters([[27.69, 85.34]])).toBe(0);
  });

  it('reads every kind of geometry back as map paths ([lat, lon])', () => {
    expect(geometryPaths({ type: 'LineString', coordinates: [[85.3, 27.6], [85.4, 27.7]] })).toEqual([
      { kind: 'line', points: [[27.6, 85.3], [27.7, 85.4]] },
    ]);
    expect(geometryPaths({ type: 'MultiPoint', coordinates: [[85.3, 27.6], [85.4, 27.7]] })).toHaveLength(2);
    expect(geometryPaths({ type: 'Polygon', coordinates: [[[85, 27], [86, 27], [86, 28], [85, 27]]] })[0].kind).toBe('area');
    expect(markerPoint({ type: 'Point', coordinates: [85.3, 27.6] })).toEqual([27.6, 85.3]);
    expect(geometryPaths({ type: 'Unknown', coordinates: [] })).toEqual([]);
  });
});
