/**
 * Portal branding. Set these at build time (VITE_PORTAL_*) when a
 * municipality or ministry adopts the system. The defaults deliberately do
 * not claim to be any real government office, and no official emblem is
 * bundled: only the adopting authority may add its own.
 */
export const PORTAL = {
  name: import.meta.env.VITE_PORTAL_NAME ?? 'Road Excavation Permit System',
  owner: import.meta.env.VITE_PORTAL_OWNER ?? 'OpenPermit: shared portal for municipalities and utilities',
  helpline: import.meta.env.VITE_PORTAL_HELPLINE ?? '',
  email: import.meta.env.VITE_PORTAL_EMAIL ?? '',
  demo: (import.meta.env.VITE_PORTAL_DEMO ?? 'true') !== 'false',
};
