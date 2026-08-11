import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getCurrentUser } from '../../../src/lib/auth.ts';
import { getProviderStatuses } from '../../../src/providers/registry.ts';
import { AdSpyClient } from '../../../components/adspy/AdSpyClient.tsx';
import { StatusBadge } from '../../../components/adspy/SourcePanel.tsx';
import type { ProviderStatus } from '../../../src/providers/types.ts';

export const dynamic = 'force-dynamic';

export default async function AdSpyPage() {
  // Route guard; every ad-spy API enforces the same check independently.
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const statuses = await getProviderStatuses();

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-900">مستكشف الإعلانات</h1>
          <p className="text-[13px] text-slate-500">
            ابحث عن إعلانات المنافسين والمواد الإبداعية من المصادر الرسمية.
          </p>
        </div>

        {/* Live capability of each source, probed rather than assumed. */}
        <div className="flex flex-wrap items-center gap-1.5">
          {statuses.map((s) => (
            <span key={s.provider} className="flex items-center gap-1">
              <span className="text-[11px] text-slate-500">{s.labelAr}</span>
              <StatusBadge status={s.status as ProviderStatus} />
            </span>
          ))}
        </div>
      </div>

      <Suspense
        fallback={
          <div className="py-10 text-center text-sm text-slate-500">جاري التحميل...</div>
        }
      >
        <AdSpyClient />
      </Suspense>
    </div>
  );
}
