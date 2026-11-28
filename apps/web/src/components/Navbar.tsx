'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Dices,
  Download,
  History,
  LayoutDashboard,
  Library,
  ListVideo,
  LogOut,
  Menu,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/library', label: 'Biblioteca', icon: Library },
  { href: '/search', label: 'Buscar', icon: Search },
  { href: '/lists', label: 'Listas', icon: ListVideo },
  { href: '/picker', label: '¿Qué veo hoy?', icon: Dices },
  { href: '/downloads', label: 'Descargas', icon: Download },
  { href: '/history', label: 'Historial', icon: History },
  { href: '/recommendations', label: 'Recomendaciones', icon: Sparkles },
] as const;

const HIDDEN_ROUTES = ['/login', '/register'];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  if (HIDDEN_ROUTES.includes(pathname) || pathname.startsWith('/auth/')) {
    return null;
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 text-zinc-100 transition-colors hover:text-amber-400"
        >
          <Image
            src="/logo.png"
            alt="CineShelf"
            width={36}
            height={36}
            className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-amber-500/30"
          />
          <span className="text-lg font-bold tracking-tight whitespace-nowrap">
            Cine<span className="text-amber-400">Shelf</span>
          </span>
        </Link>

        <nav className="hidden min-w-0 items-center gap-1 xl:flex" aria-label="Principal">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isActive =
              href === '/' ? pathname === '/' : pathname.startsWith(href);

            return (
              <Link
                key={href}
                href={href}
                className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="hidden shrink-0 items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm font-medium whitespace-nowrap text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50 xl:flex"
          >
            <LogOut className="h-4 w-4 shrink-0 text-zinc-400" />
            <span>{signingOut ? 'Saliendo...' : 'Cerrar sesión'}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 xl:hidden"
            aria-label={mobileOpen ? 'Cerrar menú' : 'Abrir menú'}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-zinc-800 bg-zinc-950 px-4 py-3 xl:hidden">
          <nav className="flex flex-col gap-1" aria-label="Menú móvil">
            {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const isActive =
                href === '/' ? pathname === '/' : pathname.startsWith(href);

              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="mt-2 flex items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
            >
              <LogOut className="h-4 w-4 text-zinc-400" />
              <span>{signingOut ? 'Saliendo...' : 'Cerrar sesión'}</span>
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
