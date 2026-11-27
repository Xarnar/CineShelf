import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  Clapperboard,
  Download,
  History,
  Library,
  ListVideo,
  Search,
  Sparkles,
} from 'lucide-react';
import { MOVIE_STATUS_LABELS } from '@cineshelf/shared';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const STATUS_DESCRIPTIONS = {
  pending: 'Películas guardadas para ver más adelante.',
  watched: 'Películas completadas y registradas.',
  abandoned: 'Películas dejadas a medias.',
} as const;

const QUICK_SECTIONS = [
  {
    href: '/search',
    title: 'Buscar en TMDB',
    description: 'Encuentra películas por título y añádelas a tu biblioteca personal.',
    icon: Search,
    accent: 'text-amber-400 bg-amber-500/10 ring-amber-500/20',
  },
  {
    href: '/library',
    title: 'Mi Biblioteca',
    description: 'Filtra por estado, género, puntuación o disponibilidad de descarga.',
    icon: Library,
    accent: 'text-sky-400 bg-sky-500/10 ring-sky-500/20',
  },
  {
    href: '/lists',
    title: 'Listas Personalizadas',
    description: 'Organiza colecciones temáticas, maratones o rankings propios.',
    icon: ListVideo,
    accent: 'text-violet-400 bg-violet-500/10 ring-violet-500/20',
  },
  {
    href: '/downloads',
    title: 'Gestión de Descargas',
    description: 'Controla qué películas quieres descargar, descargando o listas.',
    icon: Download,
    accent: 'text-emerald-400 bg-emerald-500/10 ring-emerald-500/20',
  },
  {
    href: '/history',
    title: 'Historial de Visionado',
    description: 'Consulta cronológicamente tus películas vistas, revisionados y notas.',
    icon: History,
    accent: 'text-rose-400 bg-rose-500/10 ring-rose-500/20',
  },
  {
    href: '/recommendations',
    title: 'Recomendaciones',
    description: 'Descubre qué ver hoy según tus gustos y películas mejor valoradas.',
    icon: Sparkles,
    accent: 'text-amber-300 bg-amber-500/10 ring-amber-500/20',
  },
] as const;

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <div className="space-y-8 py-2">
      <section className="rounded-2xl border border-zinc-800/80 bg-gradient-to-br from-zinc-900/90 via-zinc-900/60 to-zinc-950 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
              <Clapperboard className="h-3.5 w-3.5" />
              <span>Sesión activa</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
              Tu sala de cine personal
            </h1>
            <p className="text-sm text-zinc-400">
              Conectado como{' '}
              <span className="font-medium text-zinc-200">{user.email}</span>
            </p>
          </div>

          <Link
            href="/search"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <Search className="h-4 w-4" />
            <span>Añadir película</span>
          </Link>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(['pending', 'watched', 'abandoned'] as const).map((status) => (
            <div
              key={status}
              className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4"
            >
              <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                {MOVIE_STATUS_LABELS[status].label}
              </p>
              <p className="mt-1 text-2xl font-bold text-zinc-100">0</p>
              <p className="mt-0.5 text-xs text-zinc-500">
                {STATUS_DESCRIPTIONS[status]}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-zinc-100">
            Accesos rápidos
          </h2>
          <span className="text-xs text-zinc-500">Secciones del MVP</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {QUICK_SECTIONS.map(({ href, title, description, icon: Icon, accent }) => (
            <Link
              key={href}
              href={href}
              className="group flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-5 transition-all hover:border-amber-500/40 hover:bg-zinc-900/90"
            >
              <div className="space-y-3">
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-lg ring-1 ${accent}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
                    {title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-zinc-400">
                    {description}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors group-hover:text-amber-400">
                <span>Ir a {title}</span>
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
