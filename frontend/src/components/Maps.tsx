import { useEffect } from 'react';
import {
  CircleMarker,
  MapContainer,
  Polygon,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import type { Geometry } from '../api/types';
import { DEFAULT_CENTER, geometryPaths, markerPoint, type LatLng } from '../lib/geo';

export const TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
export const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function FitTo({ points }: { points: LatLng[] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 17);
    if (points.length > 1) map.fitBounds(points, { padding: [40, 40], maxZoom: 18 });
    // Fit once when the shapes first appear, not on every render.
  }, [points.length]);
  return null;
}

export interface MapShape {
  geometry: Geometry;
  color: string;
  label?: string;
}

/** Read-only map of work sites (blue) and conflict spots (red). */
export function ShapesMap({
  shapes,
  markers = [],
  height = 360,
}: {
  shapes: MapShape[];
  markers?: { geometry: Geometry; label: string }[];
  height?: number;
}) {
  const allPoints = shapes.flatMap((s) => geometryPaths(s.geometry).flatMap((p) => p.points));

  return (
    <MapContainer center={DEFAULT_CENTER} zoom={15} style={{ height }} className="map">
      <TileLayer url={TILES} attribution={ATTRIBUTION} />
      <FitTo points={allPoints} />
      {shapes.flatMap((shape, i) =>
        geometryPaths(shape.geometry).map((path, j) => {
          const key = `${i}-${j}`;
          const tooltip = shape.label ? <Tooltip sticky>{shape.label}</Tooltip> : null;
          if (path.kind === 'area') {
            return (
              <Polygon key={key} positions={path.points} pathOptions={{ color: shape.color, weight: 3 }}>
                {tooltip}
              </Polygon>
            );
          }
          if (path.kind === 'point') {
            return (
              <CircleMarker key={key} center={path.points[0]} radius={6} pathOptions={{ color: shape.color }}>
                {tooltip}
              </CircleMarker>
            );
          }
          return (
            <Polyline key={key} positions={path.points} pathOptions={{ color: shape.color, weight: 6, opacity: 0.85 }}>
              {tooltip}
            </Polyline>
          );
        }),
      )}
      {markers.map((marker, i) => {
        const point = markerPoint(marker.geometry);
        return point ? (
          <CircleMarker
            key={`m-${i}`}
            center={point}
            radius={11}
            pathOptions={{ color: '#b91c1c', fillColor: '#ef4444', fillOpacity: 0.6, weight: 3 }}
          >
            <Tooltip>{marker.label}</Tooltip>
          </CircleMarker>
        ) : null;
      })}
    </MapContainer>
  );
}

function ClickToAdd({ onAdd }: { onAdd: (point: LatLng) => void }) {
  useMapEvents({
    click: (event) => onAdd([event.latlng.lat, event.latlng.lng]),
  });
  return null;
}

/** Municipal / ward boundaries, drawn faintly with their names on hover. */
export function AreaOutlines({ areas }: { areas: { geometry: Geometry; label: string; ward?: boolean }[] }) {
  return (
    <>
      {areas.flatMap((area, i) =>
        geometryPaths(area.geometry)
          .filter((p) => p.kind === 'area')
          .map((path, j) => (
            <Polygon
              key={`a-${i}-${j}`}
              positions={path.points}
              interactive={false}
              pathOptions={{
                color: area.ward ? '#003893' : '#c8102e',
                weight: area.ward ? 1.5 : 2.5,
                dashArray: area.ward ? '4 6' : '10 6',
                fillOpacity: area.ward ? 0.04 : 0.02,
              }}
            >
              <Tooltip direction="center" permanent={false}>
                {area.label}
              </Tooltip>
            </Polygon>
          )),
      )}
    </>
  );
}

/** Click along the road to draw the route of the work. */
export function DrawRouteMap({
  points,
  onChange,
  others = [],
  areas = [],
  height = 440,
}: {
  points: LatLng[];
  onChange: (points: LatLng[]) => void;
  others?: MapShape[];
  areas?: { geometry: Geometry; label: string; ward?: boolean }[];
  height?: number;
}) {
  return (
    <MapContainer center={points[0] ?? DEFAULT_CENTER} zoom={16} style={{ height }} className="map map-draw">
      <TileLayer url={TILES} attribution={ATTRIBUTION} />
      <AreaOutlines areas={areas} />
      <ClickToAdd onAdd={(point) => onChange([...points, point])} />
      {others.flatMap((shape, i) =>
        geometryPaths(shape.geometry).map((path, j) => (
          <Polyline
            key={`o-${i}-${j}`}
            positions={path.points}
            pathOptions={{ color: shape.color, weight: 5, opacity: 0.6, dashArray: '6 8' }}
          >
            {shape.label && <Tooltip sticky>{shape.label}</Tooltip>}
          </Polyline>
        )),
      )}
      {points.length > 1 && <Polyline positions={points} pathOptions={{ color: '#1d4ed8', weight: 7 }} />}
      {points.map((point, i) => (
        <CircleMarker
          key={`p-${i}`}
          center={point}
          radius={i === 0 || i === points.length - 1 ? 8 : 5}
          pathOptions={{ color: '#1d4ed8', fillColor: '#fff', fillOpacity: 1, weight: 3 }}
        />
      ))}
    </MapContainer>
  );
}
