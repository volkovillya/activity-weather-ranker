'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** The two pages, as pills; the current one is highlighted. */
export function Nav() {
  const pathname = usePathname();
  const links = [
    { href: '/', label: 'Rankings' },
    { href: '/chat', label: 'Ask the agent' },
  ];
  return (
    <nav className="nav" aria-label="Main">
      {links.map(({ href, label }) => (
        <Link key={href} href={href} className={pathname === href ? 'active' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
