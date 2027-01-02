import type { StoredSource } from '@platform/content-engine';

/**
 * Official pages the researcher reads for a habit, next to the studies: what to eat or do, and who should be careful.
 * Each address was opened and read by a person or an agent before it was added. Only hosts in OFFICIAL_HOSTS are ever fetched.
 */
export const OFFICIAL_PAGES: Record<string, StoredSource[]> = {
  'protein-breakfast': [
    { id: 'nhs-eatwell', design: 'official', title: 'The Eatwell Guide', by: 'NHS', year: '2022', url: 'https://www.nhs.uk/live-well/eat-well/food-guidelines-and-food-labels/the-eatwell-guide/' },
    { id: 'niddk-ckd', design: 'official', title: 'Healthy Eating for Adults with Chronic Kidney Disease', by: 'NIDDK', year: '2025', url: 'https://www.niddk.nih.gov/health-information/kidney-disease/chronic-kidney-disease-ckd/healthy-eating-adults-chronic-kidney-disease' },
  ],
  'walk-after-meal': [
    { id: 'nhs-walking', design: 'official', title: 'Walking for health', by: 'NHS', year: '2022', url: 'https://www.nhs.uk/live-well/exercise/walking-for-health/' },
    { id: 'nhs-activity', design: 'official', title: 'Physical activity guidelines for adults aged 19 to 64', by: 'NHS', year: '2024', url: 'https://www.nhs.uk/live-well/exercise/physical-activity-guidelines-for-adults-aged-19-to-64/' },
  ],
};
