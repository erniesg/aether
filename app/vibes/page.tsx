import { getPublicLogtoConfig } from '@/lib/auth/logto-config';
import { isMonidConfigured } from '@/lib/research/event-recap/monid-client';
import VibesLanding from './VibesLanding';

export default async function VibesPage({
  searchParams,
}: {
  searchParams: Promise<{ debug?: string }>;
}) {
  const { debug } = await searchParams;
  return (
    <VibesLanding
      logtoConfig={getPublicLogtoConfig()}
      debug={debug === '1'}
      monidConfigured={isMonidConfigured()}
    />
  );
}
