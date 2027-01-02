import { useState } from 'react';
import { get } from '../api/client';
import type { Paginated, Permit } from '../api/types';
import { PermitList } from '../components/PermitList';
import { ErrorBox, Loading } from '../components/ui';
import { MapLegend, WorkMap } from '../components/WorkMap';
import { mapGroupOf, type MapGroupKey } from '../lib/mapGroups';
import { usePageTitle } from '../lib/usePageTitle';
import { useLoad } from '../lib/useLoad';

/** All road work the user may see, on one map, with the same jobs listed beside it. */
export function MapPage() {
  usePageTitle('Road work map');
  const { data, error, loading } = useLoad(() =>
    get<Paginated<Permit>>('/permits?limit=100&includeGeometry=true&sortBy=startDate&sortOrder=asc').then((r) => r.data),
  );
  const [hidden, setHidden] = useState<MapGroupKey[]>(['finished']);
  const toggle = (key: MapGroupKey) =>
    setHidden((now) => (now.includes(key) ? now.filter((k) => k !== key) : [...now, key]));

  const permits = data ?? [];
  const shown = permits.filter((p) => {
    const group = mapGroupOf(p.status);
    return group && !hidden.includes(group.key);
  });

  return (
    <>
      <h1>Road work map</h1>
      <p className="muted">
        Every dig you can see, coloured by where it stands. Click a line for details; use the key to
        show or hide groups.
      </p>
      <ErrorBox message={error} />
      <MapLegend permits={permits} hidden={hidden} onToggle={toggle} />
      <div className="map-layout">
        <section className="card map-card">
          {loading && !data ? <Loading what="Loading the map" /> : <WorkMap permits={permits} hidden={hidden} height={600} />}
        </section>
        <section className="card map-side">
          <h2>On the map ({shown.length})</h2>
          {loading && !data ? <Loading /> : <PermitList permits={shown} empty="Nothing to show. Turn on a group in the key above." />}
        </section>
      </div>
    </>
  );
}
