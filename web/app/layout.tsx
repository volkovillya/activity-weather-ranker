import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';
import { Nav } from './nav';

const body = Inter({ subsets: ['latin'], variable: '--font-body' });
const display = Space_Grotesk({ subsets: ['latin'], variable: '--font-display' });

export const metadata: Metadata = {
  title: 'Activity Weather Ranker',
  description: 'The next 7 days ranked for skiing, surfing and sightseeing.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`}>
      <body>
        {/* The slowly drifting aurora behind everything. Decorative only. */}
        <div className="aurora" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <header className="topbar">
          <Link href="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>
              Weather<b>Ranker</b>
            </span>
          </Link>
          <Nav />
        </header>
        {children}
        <footer className="footer">
          Forecasts by Open-Meteo · Scores are computed, never guessed
        </footer>
      </body>
    </html>
  );
}
