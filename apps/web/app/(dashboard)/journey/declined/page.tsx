import type { Metadata } from 'next';
import { DeclinedTasksPageClient } from '../../../../components/journey/DeclinedTasksPageClient';
import { MemberPage, MemberPageHeader } from '@/components/shared/MemberPage';

export const metadata: Metadata = {
  title: 'משימות שלא לקחתי על עצמי',
  description: 'משימות שסומנו כלא מקובלות במסע, NuraWell',
};

export default function JourneyDeclinedTasksPage() {
  return (
    <MemberPage>
      <MemberPageHeader
        title="משימות שלא לקחתי על עצמי"
        subtitle="מעודכן מההתקדמות שלך במסע"
        back={{ href: '/journey', label: 'למסע' }}
      />
      <DeclinedTasksPageClient />
    </MemberPage>
  );
}
