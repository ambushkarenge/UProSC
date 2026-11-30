import { describe, expect, it } from 'vitest';
import { SUBAPP_REGISTRY, getSubAppById } from '../registry';

describe('Sub-App Plugin Registry', () => {
  it('registers unique sub-apps conforming to { id, name, icon, description, component }', () => {
    expect(SUBAPP_REGISTRY.length).toBeGreaterThanOrEqual(2);

    const seenIds = new Set<string>();
    for (const app of SUBAPP_REGISTRY) {
      expect(typeof app.id).toBe('string');
      expect(app.id.length).toBeGreaterThan(0);
      expect(seenIds.has(app.id)).toBe(false);
      seenIds.add(app.id);

      expect(typeof app.name).toBe('string');
      expect(app.name.length).toBeGreaterThan(0);
      expect(app.icon).toBeDefined();
      expect(typeof app.description).toBe('string');
      expect(app.description.length).toBeGreaterThan(0);
      expect(app.component).toBeDefined();
    }

    expect(getSubAppById('ambient-audio')?.name).toBe('Ambient Focus Audio');
    expect(getSubAppById('backup-sync')?.name).toBe(
      'Backup & Sync Diagnostics',
    );
    expect(getSubAppById('non-existent')).toBeUndefined();
    expect(getSubAppById(null)).toBeUndefined();
  });
});
