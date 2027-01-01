/*
 * Scenario geometry for tests: shapes are placed relative to an origin on a
 * street in Kathmandu, with offsets in metres converted to degrees at that
 * latitude (1 m north = 1/110,815 degrees; 1 m east = 1/98,616 degrees).
 * Tests assert on distances measured by PostGIS, so the conversion only has
 * to be close, not exact.
 */
export const ORIGIN = { lon: 85.324, lat: 27.7172 };
const M_PER_DEG_LAT = 110_815;
const M_PER_DEG_LON = 98_616;

const lon = (eastM: number) => ORIGIN.lon + eastM / M_PER_DEG_LON;
const lat = (northM: number) => ORIGIN.lat + northM / M_PER_DEG_LAT;

const at = (eastM: number, northM: number) =>
  `${lon(eastM).toFixed(9)} ${lat(northM).toFixed(9)}`;

export const lineWkt = (...points: [number, number][]) =>
  `LINESTRING(${points.map(([e, n]) => at(e, n)).join(', ')})`;

export const boxWkt = (e1: number, n1: number, e2: number, n2: number) =>
  `POLYGON((${[
    [e1, n1],
    [e2, n1],
    [e2, n2],
    [e1, n2],
    [e1, n1],
  ]
    .map(([e, n]) => at(e, n))
    .join(', ')}))`;

export const lineGeoJson = (...points: [number, number][]) => ({
  type: 'LineString',
  coordinates: points.map(([e, n]) => [
    Number(lon(e).toFixed(9)),
    Number(lat(n).toFixed(9)),
  ]),
});
