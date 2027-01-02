import { useEffect } from 'react';
import { PORTAL } from './portal';

/** Sets the browser tab title: "Applications · Road Excavation Permit System". */
export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · ${PORTAL.name}` : PORTAL.name;
  }, [title]);
}
