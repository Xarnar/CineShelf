import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  Award,
  Clapperboard,
  Clock,
  Dices,
  Download,
  Film,
  Flame,
  History,
  Library,
  ListVideo,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  computeDashboardStats,
  getTmdbImageUrl,
  type UserMovieWithDetails,
} from '@cineshelf/shared';
import { RealtimeRefresh } from '@/components/RealtimeRefresh';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const QUICK_SECTIONS = [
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
] as const;

function formatWatchDate(dateStr: string | null): string {
  if (!dateStr) {
    return 'Fecha sin registrar';
  }
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) {
    return 'Fecha sin registrar';
  }
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data, error } = await supabase
    .from('user_movies')
    .select('*, movie:movies(*)')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  const items = (
    (data ?? []) as Array<
      UserMovieWithDetails & { movie: UserMovieWithDetails['movie'] | null }
    >
  ).filter((entry): entry is UserMovieWithDetails => entry.movie !== null);

  const stats = computeDashboardStats(items);
  const featuredPosterUrl = stats.featuredPending
    ? getTmdbImageUrl(stats.featuredPending.movie.poster_path, 'w342')
    : null;

  return (
    <div className="space-y-8 py-2">
      <RealtimeRefresh userId={user.id} />
      {/* Cabecera y métricas principales */}
      <section className="rounded-2xl border border-zinc-800/80 bg-gradient-to-br from-zinc-900/90 via-zinc-900/60 to-zinc-950 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
              <Clapperboard className="h-3.5 w-3.5" />
              <span>Dashboard Personal</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
              Tu sala de cine personal
            </h1>
            <p className="text-sm text-zinc-400">
              Conectado como{' '}
              <span className="font-medium break-all text-zinc-200 sm:break-normal">
                {user.email}
              </span>
              {' · '}
              <span>{stats.totalMovies} películas en biblioteca</span>
            </p>
          </div>

          <Link
            href="/search"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <Search className="h-4 w-4" />
            <span>Añadir película</span>
          </Link>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            No se pudieron cargar tus métricas. Inténtalo de nuevo más tarde.
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Link
            href="/library?status=pending"
            className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4 transition-colors hover:border-amber-500/40"
          >
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Pendientes
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-400">
              {stats.pendingCount}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              Por ver en tu lista
            </p>
          </Link>

          <Link
            href="/library?status=watched"
            className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4 transition-colors hover:border-emerald-500/40"
          >
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Vistas
            </p>
            <p className="mt-1 text-2xl font-bold text-emerald-400">
              {stats.watchedCount}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              {stats.abandonedCount > 0
                ? `${stats.abandonedCount} abandonadas`
                : 'Completadas'}
            </p>
          </Link>

          <Link
            href="/downloads"
            className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4 transition-colors hover:border-sky-500/40"
          >
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Por descargar
            </p>
            <p className="mt-1 text-2xl font-bold text-sky-400">
              {stats.toDownloadCount}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              {stats.downloadedCount} descargadas
              {stats.downloadingCount > 0
                ? ` · ${stats.downloadingCount} en curso`
                : ''}
            </p>
          </Link>

          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Género más visto
              </p>
              <Flame className="h-4 w-4 text-orange-400" />
            </div>
            <p className="mt-1 truncate text-lg font-bold text-zinc-100">
              {stats.mostWatchedGenre ? stats.mostWatchedGenre.name : 'Sin datos'}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              {stats.mostWatchedGenre
                ? `${stats.mostWatchedGenre.count} ${
                    stats.mostWatchedGenre.count === 1 ? 'película' : 'películas'
                  }`
                : 'Marca películas como vistas'}
            </p>
          </div>

          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Mejor puntuado
              </p>
              <Award className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-1 truncate text-lg font-bold text-zinc-100">
              {stats.topRatedGenre ? stats.topRatedGenre.name : 'Sin datos'}
            </p>
            <p className="mt-0.5 text-xs text-zinc-500">
              {stats.topRatedGenre
                ? `${stats.topRatedGenre.averageRating.toFixed(1)} ★ (${
                    stats.topRatedGenre.count
                  })`
                : 'Puntúa tus películas'}
            </p>
          </div>
        </div>
      </section>

      {/* Bloque destacado: ¿Qué veo hoy? + Recomendaciones personalizadas */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Link
          href="/picker"
          className="group relative min-w-0 overflow-hidden rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/15 via-zinc-900/90 to-zinc-950 p-6 transition-all hover:border-amber-400/60 hover:shadow-lg hover:shadow-amber-500/5"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300">
                <Dices className="h-3.5 w-3.5" />
                <span>Selector instantáneo</span>
              </span>
              <h2 className="text-xl font-bold text-zinc-100 group-hover:text-amber-300">
                🎲 ¿Qué veo hoy?
              </h2>
              <p className="text-sm leading-relaxed text-zinc-400">
                Filtra tu biblioteca por género, duración máxima o estado de
                descarga y deja que CineShelf elija por ti al instante.
              </p>
            </div>
          </div>
          <div className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-amber-400">
            <span>Elegir película ahora</span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </Link>

        <Link
          href="/recommendations"
          className="group relative min-w-0 overflow-hidden rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-500/15 via-zinc-900/90 to-zinc-950 p-6 transition-all hover:border-violet-400/60 hover:shadow-lg hover:shadow-violet-500/5"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Motor híbrido</span>
              </span>
              <h2 className="text-xl font-bold text-zinc-100 group-hover:text-violet-300">
                Recomendaciones personalizadas
              </h2>
              <p className="text-sm leading-relaxed text-zinc-400">
                Descubre nuevas películas basadas en tus géneros y valoraciones
                favoritas, sin repetir las que ya viste o descartaste.
              </p>
            </div>
          </div>
          <div className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-violet-300">
            <span>Explorar recomendaciones</span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </div>
        </Link>
      </section>

      {/* Últimas vistas + Pendiente destacada */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-zinc-100">
              Últimas películas vistas
            </h2>
            <Link
              href="/history"
              className="text-xs font-medium text-amber-400 transition-colors hover:text-amber-300"
            >
              Ver historial completo
            </Link>
          </div>

          {stats.recentlyWatched.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center">
              <Clock className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">
                Aún no has marcado ninguna película como vista
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Cuando registres tus primeras películas vistas aparecerán aquí con
                tu puntuación.
              </p>
              <Link
                href="/search"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-amber-500/40 hover:text-amber-300"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Buscar películas</span>
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {stats.recentlyWatched.map((entry) => {
                const posterUrl = getTmdbImageUrl(entry.movie.poster_path, 'w185');
                return (
                  <Link
                    key={entry.id}
                    href={`/movies/${entry.tmdb_id}`}
                    className="group flex items-center gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-3 transition-all hover:border-amber-500/40 hover:bg-zinc-900/90"
                  >
                    <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
                      {posterUrl ? (
                        <Image
                          src={posterUrl}
                          alt={entry.movie.title}
                          fill
                          sizes="56px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <Film className="h-5 w-5" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
                        {entry.movie.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {entry.movie.release_year ?? 'Año desconocido'}
                        {entry.movie.genres.length > 0 &&
                          ` · ${entry.movie.genres
                            .slice(0, 2)
                            .map((g) => g.name)
                            .join(', ')}`}
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Vista el {formatWatchDate(entry.watched_at ?? entry.updated_at)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {entry.rating !== null ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                          <span>{entry.rating.toFixed(1).replace('.0', '')}</span>
                        </span>
                      ) : (
                        <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-500">
                          Sin nota
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <h2 className="text-lg font-semibold text-zinc-100">
            Pendiente destacada
          </h2>

          {stats.featuredPending ? (
            <Link
              href={`/movies/${stats.featuredPending.tmdb_id}`}
              className="group block overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/50 transition-all hover:border-amber-500/40 hover:bg-zinc-900/90"
            >
              <div className="relative aspect-[2/3] max-h-72 w-full bg-zinc-800">
                {featuredPosterUrl ? (
                  <Image
                    src={featuredPosterUrl}
                    alt={stats.featuredPending.movie.title}
                    fill
                    sizes="(max-width: 1024px) 100vw, 33vw"
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-zinc-600">
                    <Film className="h-10 w-10" />
                  </div>
                )}
                {stats.featuredPending.movie.vote_average !== null && (
                  <span className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-950/85 px-2.5 py-1 text-xs font-semibold text-amber-300 backdrop-blur-sm">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    <span>
                      {stats.featuredPending.movie.vote_average.toFixed(1)} TMDB
                    </span>
                  </span>
                )}
              </div>

              <div className="space-y-2 p-4">
                <h3 className="font-semibold text-zinc-100 transition-colors group-hover:text-amber-400">
                  {stats.featuredPending.movie.title}
                </h3>
                <p className="text-xs text-zinc-400">
                  {stats.featuredPending.movie.release_year ?? 'Año desconocido'}
                  {stats.featuredPending.movie.runtime
                    ? ` · ${stats.featuredPending.movie.runtime} min`
                    : ''}
                </p>
                {stats.featuredPending.movie.overview && (
                  <p className="line-clamp-3 text-xs leading-relaxed text-zinc-400">
                    {stats.featuredPending.movie.overview}
                  </p>
                )}
                <div className="pt-1 flex items-center gap-1.5 text-xs font-medium text-amber-400">
                  <span>Ver ficha</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </div>
            </Link>
          ) : (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center">
              <Film className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">
                No tienes películas pendientes
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Añade películas por ver para destacar aquí la mejor valorada en
                TMDB.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Accesos rápidos secundarios */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-zinc-100">
            Tu biblioteca y herramientas
          </h2>
          <span className="text-xs text-zinc-500">Accesos rápidos</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK_SECTIONS.map(({ href, title, description, icon: Icon, accent }) => (
            <Link
              key={href}
              href={href}
              className="group flex min-w-0 flex-col justify-between rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-5 transition-all hover:border-amber-500/40 hover:bg-zinc-900/90"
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
