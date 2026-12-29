/** The journey with a single published lesson, outside the (empty) opening station. */
import { describe, expect, it, vi } from 'vitest';
import type { AdminUserJourneyReport } from '../lib/admin/build-user-journey-report';
import { canAccessJourneyStep, filterJourneyGroupsForUser, loadJourneyAccessContext, pickNextJourneyStep } from '../lib/journey/journey-access';
import type { JourneyStationGroup } from '../lib/journey/group-journey-by-station';
import { buildMapStations } from '../lib/journey/map-stations';

const row = (id: string, station_id: string, step_number: number, is_published: boolean, is_completed = false) => ({ id, station_id, step_number, is_published, is_completed, started: false, title: id, station_title: station_id });
const report = (waterDone = false) => ({ steps: [row('intro', 'opening', 1, false), row('water', 'st-water', 4, true, waterDone), row('protein', 'st-protein', 7, false)], stats: {} }) as unknown as AdminUserJourneyReport;
const db = { from: (t: string) => ({ select: () => ({ eq: () => (t === 'journey_stations' ? { limit: async () => ({ data: [{ id: 'opening' }] }) } : Promise.resolve({ data: [] })) }) }) };
const upsert = vi.fn(async () => ({ error: null }));
const admin = { from: () => ({ upsert }) };
const signals = { main_obstacle: null, main_obstacle_detail: null, weakest_time_of_day: null };
const group = (key: string, steps: { id: string }[], isFoundation = false) => ({ key, stationId: key, steps, isFoundation }) as unknown as JourneyStationGroup;

describe('only the water lesson is published', () => {
  it('a new member gets it as the next step and can open it', async () => {
    const ctx = await loadJourneyAccessContext(db, 'u', report());
    const pick = await pickNextJourneyStep({ report: report(), ctx, signals, daysSinceLastActive: null, admin, userId: 'u' });
    expect(pick.step?.id).toBe('water');
    expect(upsert).toHaveBeenCalledOnce();
    expect(canAccessJourneyStep({ ctx, stepId: 'water', stationId: 'st-water', isPublished: true, isCompleted: false, started: false })).toBe(true);
    expect(canAccessJourneyStep({ ctx, stepId: 'protein', stationId: 'st-protein', isPublished: false, isCompleted: false, started: true })).toBe(false);
    const groups = filterJourneyGroupsForUser([group('opening', [], true), group('st-water', [{ id: 'water' }])], ctx, new Map());
    expect(groups.map((g) => g.key)).toEqual(['st-water']);
  });
  it('after it is done there is simply no next step', async () => {
    const ctx = await loadJourneyAccessContext(db, 'u', report(true));
    expect(await pickNextJourneyStep({ report: report(true), ctx, signals, daysSinceLastActive: null, admin, userId: 'u' })).toMatchObject({ step: null, pace: 'complete' });
  });
  it('the map marks water as current, not the empty opening', () => {
    const map = buildMapStations([{ id: 'opening', title: 'א', sort_order: 0 }, { id: 'st-water', title: 'ב', sort_order: 1 }] as never, [{ id: 'water', station_id: 'st-water' }] as never, new Set());
    expect(map.map((s) => s.state)).toEqual(['locked', 'current']);
  });
});
