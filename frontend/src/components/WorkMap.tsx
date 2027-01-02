import { Fragment } from 'react';
import { CircleMarker, MapContainer, Polygon, Polyline, Popup, TileLayer, Tooltip } from 'react-leaflet';
import { Link } from 'react-router';
import type { Permit } from '../api/types';
import { formatDate } from '../lib/labels';
import { geometryPaths } from '../lib/geo';
import { MAP_GROUPS, mapGroupOf, type MapGroupKey } from '../lib/mapGroups';
import { DEFAULT_CENTER } from '../lib/geo';
import { FitTo, TILES, ATTRIBUTION } from './Maps';

/**
 * Road work on a map, coloured by where each job stands. Each line has a
 * white casing so it stays visible on any map background; hovering names the
 * job and clicking opens a card with a link to it.
 */
export function WorkMap({
  permits,
  hidden = [],
  height = 420,
}: {
  permits: Permit[];
  hidden?: MapGroupKey[];
  height?: number;
}) {
  const shown = permits
    .map((permit) => ({ permit, group: mapGroupOf(permit.status) }))
    .filter((x): x is { permit: Permit; group: NonNullable<typeof x.group> } => Boolean(x.group) && !hidden.includes(x.group!.key));
  const points = shown.flatMap(({ permit }) =>
    (permit.geometries ?? []).flatMap((g) => geometryPaths(g.geometry).flatMap((p) => p.points)),
  );

  return (
    <MapContainer center={DEFAULT_CENTER} zoom={14} style={{ height }} className="map work-map">
      <TileLayer url={TILES} attribution={ATTRIBUTION} />
      <FitTo points={points} />
      {shown.flatMap(({ permit, group }) =>
        (permit.geometries ?? []).flatMap((g, i) =>
          geometryPaths(g.geometry).map((path, j) => {
            const key = `${permit.id}-${i}-${j}`;
            const details = (
              <>
                <Tooltip sticky>
                  <strong>{permit.projectName}</strong> · {group.label}
                </Tooltip>
                <Popup>
                  <div className="map-popup">
                    <strong>{permit.projectName}</strong>
                    <span>
                      {permit.permitNumber} · {group.label}
                    </span>
                    <span>{permit.applicantOrganization.name}</span>
                    <span>
                      {formatDate(permit.startDate)} – {formatDate(permit.endDate)}
                    </span>
                    <Link to={`/permits/${permit.id}`}>Open application →</Link>
                  </div>
                </Popup>
              </>
            );
            if (path.kind === 'area') {
              return (
                <Polygon key={key} positions={path.points} pathOptions={{ color: group.color, weight: 3, fillOpacity: 0.25 }}>
                  {details}
                </Polygon>
              );
            }
            if (path.kind === 'point') {
              return (
                <CircleMarker key={key} center={path.points[0]} radius={8} pathOptions={{ color: '#fff', weight: 2, fillColor: group.color, fillOpacity: 1 }}>
                  {details}
                </CircleMarker>
              );
            }
            return (
              <Fragment key={key}>
                <Polyline positions={path.points} interactive={false} pathOptions={{ color: '#fff', weight: 11, opacity: 0.95 }} />
                <Polyline positions={path.points} pathOptions={{ color: group.color, weight: 6 }}>
                  {details}
                </Polyline>
              </Fragment>
            );
          }),
        ),
      )}
    </MapContainer>
  );
}

/** The map's key. With `onToggle`, each entry also shows or hides its group. */
export function MapLegend({
  permits,
  hidden = [],
  onToggle,
}: {
  permits: Permit[];
  hidden?: MapGroupKey[];
  onToggle?: (key: MapGroupKey) => void;
}) {
  return (
    <ul className="map-legend" aria-label="Map key">
      {MAP_GROUPS.map((group) => {
        const count = permits.filter((p) => mapGroupOf(p.status)?.key === group.key).length;
        const off = hidden.includes(group.key);
        const content = (
          <>
            <span className="swatch" style={{ background: off ? 'transparent' : group.color, borderColor: group.color }} />
            {group.label}
            <span className="legend-count">{count}</span>
          </>
        );
        return (
          <li key={group.key}>
            {onToggle ? (
              <button type="button" className={`legend-btn${off ? ' legend-off' : ''}`} aria-pressed={!off} onClick={() => onToggle(group.key)}>
                {content}
              </button>
            ) : (
              <span className="legend-item">{content}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
