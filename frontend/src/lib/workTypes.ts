import type { WorkType } from '../api/types';
import type { IconName } from '../components/Icon';

/** The icon shown beside each kind of work (its name is always written next to it). */
export const WORK_ICON: Record<WorkType, IconName> = {
  WATER_SUPPLY: 'drop',
  SEWERAGE: 'pipe',
  DRAINAGE: 'waves',
  ELECTRICITY: 'bolt',
  TELECOM: 'signal',
  GAS: 'flame',
  ROAD_WORKS: 'road',
  OTHER: 'dots',
};
