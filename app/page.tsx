import { redirect } from 'next/navigation';
import { getCurrentUser } from '../src/lib/auth.ts';

export default async function Home() {
  const user = await getCurrentUser();
  redirect(user ? '/tools/product-explorer' : '/login');
}
