import { describe, expect, it } from 'vitest';
import { cronHealthIssues } from '../lib/notifications/cron-health-alerts';

describe('cronHealthIssues', () => {
  it('reports overdue jobs and jobs that keep failing, not a single blip', () => {
    const issues = cronHealthIssues(
      [{ job: 'passive-presence', minutes_since: 3000, interval_minutes: 1440 }],
      [{ job: 'guardian' }, { job: 'guardian' }, { job: 'onboarding-check-ins' }]
    );
    expect(issues.map((i) => i.key)).toEqual(['cron:overdue:passive-presence', 'cron:failing:guardian']);
  });
  it('a job with no recorded run says so', () => {
    expect(cronHealthIssues([{ job: 'master', minutes_since: null, interval_minutes: 1440 }], [])[0].why).toContain('אין לה');
  });
});
