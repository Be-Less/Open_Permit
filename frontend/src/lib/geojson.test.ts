import { describe, expect, it } from 'vitest';
import { extractArea } from './geojson';

const ring = [[85.3, 27.7], [85.4, 27.7], [85.4, 27.8], [85.3, 27.7]];

describe('extractArea', () => {
  it('accepts a bare Polygon', () => {
    expect(extractArea({ type: 'Polygon', coordinates: [ring] })).toEqual({ type: 'Polygon', coordinates: [ring] });
  });

  it('unwraps a Feature and a single-feature FeatureCollection', () => {
    const feature = { type: 'Feature', properties: { name: 'Ward 3' }, geometry: { type: 'Polygon', coordinates: [ring] } };
    expect(extractArea(feature).type).toBe('Polygon');
    expect(extractArea({ type: 'FeatureCollection', features: [feature] }).type).toBe('Polygon');
  });

  it('merges several polygons into a MultiPolygon', () => {
    const area = extractArea({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] } },
        { type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[ring], [ring]] } },
      ],
    });
    expect(area.type).toBe('MultiPolygon');
    expect((area.coordinates as unknown[]).length).toBe(3);
  });

  it('explains files without a boundary', () => {
    expect(() => extractArea({ type: 'LineString', coordinates: ring })).toThrow(/does not contain a boundary/);
    expect(() => extractArea('not json')).toThrow(/does not contain a boundary/);
  });
});
