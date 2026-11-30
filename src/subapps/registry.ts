import { lazy } from 'react';
import { Database, Headphones } from 'lucide-react';
import type { SubAppDefinition } from './types';

const AmbientAudioSubApp = lazy(
  () => import('./ambient-audio/AmbientAudioSubApp'),
);
const BackupSyncSubApp = lazy(() => import('./backup-sync/BackupSyncSubApp'));

/**
 * Central modular Sub-App plugin registry (`{ id, name, icon, description, component }`).
 * Sub-apps mount inside `SubAppDrawer` on top of the active tab without
 * altering the strict 3-tab navigation bar or interrupting running focus timers.
 */
export const SUBAPP_REGISTRY: readonly SubAppDefinition[] = [
  {
    id: 'ambient-audio',
    name: 'Ambient Focus Audio',
    icon: Headphones,
    description:
      'Offline Web Audio brown/pink noise, steady rain, and focus drone that keep playing when closed.',
    component: AmbientAudioSubApp,
    badge: 'Audio',
    accentClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    keywords: ['audio', 'sound', 'noise', 'rain', 'brown', 'pink', 'music', 'focus'],
  },
  {
    id: 'backup-sync',
    name: 'Backup & Sync Diagnostics',
    icon: Database,
    description:
      'User-scoped JSON export/restore plus sync queue, tombstones, and offline PWA diagnostics.',
    component: BackupSyncSubApp,
    badge: 'Data',
    accentClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    keywords: ['backup', 'export', 'import', 'json', 'restore', 'sync', 'diagnostics', 'conflict'],
  },
] as const;

export function getSubAppById(id: string | null): SubAppDefinition | undefined {
  if (!id) return undefined;
  return SUBAPP_REGISTRY.find((app) => app.id === id);
}
