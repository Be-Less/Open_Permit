/**
 * Portal branding. Set these at build time (VITE_PORTAL_*) when a
 * municipality or ministry adopts the system. The defaults deliberately do
 * not claim to be any real government office, and no official emblem is
 * bundled: only the adopting authority may add its own. Empty values (as a
 * container build passes for unset settings) fall back to the defaults.
 */
export const PORTAL = {
  name: import.meta.env.VITE_PORTAL_NAME || 'Road Excavation Permit System',
  nameNe: import.meta.env.VITE_PORTAL_NAME_NE || 'सडक खन्ने अनुमति प्रणाली',
  owner: import.meta.env.VITE_PORTAL_OWNER || 'Municipal road excavation permits',
  helpline: import.meta.env.VITE_PORTAL_HELPLINE ?? '',
  email: import.meta.env.VITE_PORTAL_EMAIL ?? '',
  /** Marks the portal as a demonstration (badge, notes). Off unless VITE_PORTAL_DEMO=true. */
  demo: import.meta.env.VITE_PORTAL_DEMO === 'true',
};
