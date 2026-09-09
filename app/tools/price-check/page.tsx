import { redirect } from 'next/navigation';
import { sql } from '../../../src/db/client.ts';
import { getCurrentUser } from '../../../src/lib/auth.ts';
import { PriceCheckClient } from '../../../components/price/PriceCheckClient.tsx';

export const dynamic = 'force-dynamic';

export default async function PriceCheckPage() {
  // Route guard; every price-check API enforces the same check independently.
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const rows = await sql`
    SELECT id, name_ar, sku FROM products WHERE active = TRUE
    ORDER BY name_ar LIMIT 500`;

  return (
    <div>
      <div className="mb-3">
        <h1 className="text-lg font-bold text-slate-900">أسعار السوق</h1>
        <p className="text-[13px] text-slate-500">
          ابحث عن أسعار المنتجات في المتاجر السعودية، وقارنها بسعرنا المقترح.
        </p>
      </div>

      <PriceCheckClient
        products={rows.map((r) => ({
          id: r.id as number,
          nameAr: r.name_ar as string,
          sku: r.sku as string,
        }))}
      />
    </div>
  );
}
