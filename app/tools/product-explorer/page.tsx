import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { sql } from '../../../src/db/client.ts';
import { getCurrentUser } from '../../../src/lib/auth.ts';
import { ExplorerClient } from '../../../components/ExplorerClient.tsx';

export const dynamic = 'force-dynamic';

export default async function ProductExplorerPage() {
  // Route-level guard. The API enforces the same check independently, so a
  // direct fetch cannot bypass this.
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const rows = await sql`
    SELECT id, name_ar, name_en, parent_id FROM categories
    ORDER BY parent_id NULLS FIRST, id`;

  const categories = rows.map((r) => ({
    id: r.id as number,
    nameAr: r.name_ar as string,
    nameEn: r.name_en as string,
    parentId: (r.parent_id as number) ?? null,
  }));

  return (
    <div>
      <div className="mb-3">
        <h1 className="text-lg font-bold text-slate-900">مستكشف المنتجات</h1>
        <p className="text-[13px] text-slate-500">
          اكتشف المنتجات الأنسب للتسويق بناءً على أداء المنصة الفعلي.
        </p>
      </div>

      <Suspense fallback={<div className="py-10 text-center text-sm text-slate-500">جاري التحميل...</div>}>
        <ExplorerClient categories={categories} />
      </Suspense>
    </div>
  );
}
