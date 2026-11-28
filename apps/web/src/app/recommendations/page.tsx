import { redirect } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import { RecommendationsClient } from '@/components/RecommendationsClient';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function RecommendationsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <div className="space-y-6 py-2">
      <header className="space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
          <Sparkles className="h-3.5 w-3.5" />
          <span>Motor híbrido · TMDB + IA</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
          Recomendaciones para ti
        </h1>
        <p className="text-sm text-zinc-400">
          Sugerencias personalizadas a partir de tus películas mejor puntuadas y
          favoritas para volver a ver, excluyendo lo que ya viste o descartaste.
        </p>
      </header>

      <RecommendationsClient />
    </div>
  );
}
