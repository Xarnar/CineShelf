export default function Loading() {
  return (
    <div
      className="space-y-8 py-2"
      aria-busy="true"
      aria-label="Cargando contenido"
    >
      {/* Cabecera / Hero skeleton */}
      <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-3">
            <div className="h-6 w-36 animate-pulse rounded-full bg-amber-500/15" />
            <div className="h-8 w-64 max-w-full animate-pulse rounded-lg bg-zinc-800" />
            <div className="h-4 w-80 max-w-full animate-pulse rounded bg-zinc-800/70" />
          </div>
          <div className="h-10 w-40 shrink-0 animate-pulse rounded-xl bg-zinc-800" />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4"
            >
              <div className="h-3 w-20 animate-pulse rounded bg-zinc-800/80" />
              <div className="h-7 w-14 animate-pulse rounded bg-zinc-800" />
              <div className="h-3 w-28 animate-pulse rounded bg-zinc-800/60" />
            </div>
          ))}
        </div>
      </section>

      {/* Grid de tarjetas cinematográficas skeleton */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="h-6 w-48 animate-pulse rounded-lg bg-zinc-800" />
          <div className="h-4 w-24 animate-pulse rounded bg-zinc-800/70" />
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, index) => (
            <div
              key={index}
              className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60"
            >
              <div className="aspect-[2/3] w-full animate-pulse bg-zinc-800/80" />
              <div className="space-y-2.5 p-3.5">
                <div className="h-4 w-4/5 animate-pulse rounded bg-zinc-800" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-zinc-800/70" />
                <div className="flex gap-1.5 pt-1">
                  <div className="h-5 w-16 animate-pulse rounded-md bg-zinc-800/80" />
                  <div className="h-5 w-20 animate-pulse rounded-md bg-zinc-800/60" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
