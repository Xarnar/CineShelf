import type { Metadata } from 'next';
import './globals.css';
import { Navbar } from '@/components/Navbar';

export const metadata: Metadata = {
  title: 'CineShelf — Tu biblioteca cinematográfica personal',
  description:
    'Organiza tu biblioteca de películas, lleva el seguimiento de lo que ves, gestiona tus listas, descargas y descubre qué ver hoy.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className="dark">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased selection:bg-amber-500/30 selection:text-amber-200">
        <div className="relative flex min-h-screen flex-col overflow-x-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-96 bg-gradient-to-b from-amber-500/[0.06] via-zinc-950/0 to-transparent"
          />
          <Navbar />
          <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
