import type { CSSProperties, ReactNode } from 'react';
import type { Activity, UnavailableReason } from '../lib/graphql';

/** How each activity looks: its name, a one-line pitch, its accent colour and its icon. */
export const ACTIVITY_META: Record<
  Activity,
  { label: string; tagline: string; accent: string; icon: ReactNode }
> = {
  SKIING: {
    label: 'Skiing',
    tagline: 'Snow base, fresh powder, cold and calm',
    accent: '#7dd3fc',
    icon: <SnowIcon />,
  },
  SURFING: {
    label: 'Surfing',
    tagline: 'Wave height, swell period and wind',
    accent: '#2dd4bf',
    icon: <WaveIcon />,
  },
  OUTDOOR_SIGHTSEEING: {
    label: 'Outdoor sightseeing',
    tagline: 'Dry, mild and sunny',
    accent: '#fbbf24',
    icon: <SunIcon />,
  },
  INDOOR_SIGHTSEEING: {
    label: 'Indoor sightseeing',
    tagline: 'Best when the outdoors is not',
    accent: '#c084fc',
    icon: <MuseumIcon />,
  },
};

export const UNAVAILABLE_TEXT: Record<UnavailableReason, string> = {
  NO_MARINE_DATA: 'No wave data here — this place is probably inland.',
  MARINE_TEMPORARILY_UNAVAILABLE: 'Wave data is temporarily unavailable. It is retried shortly.',
  INCOMPLETE_DATA: 'Some weather data this activity needs is missing.',
};

/** Red (0) through amber to green (100): the score as a colour, for bars and rings. */
export function scoreStyle(score: number): CSSProperties {
  return {
    '--score': score,
    '--score-color': `hsl(${Math.round(score * 1.35)} 85% 58%)`,
  } as CSSProperties;
}

/** "2026-12-12" → { weekday: "Sat", day: "12 Dec" }. The date is already local to the place. */
export function formatDay(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  return {
    weekday: d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }),
    day: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  };
}

/** A circular gauge: the arc's length is the score. */
export function ScoreRing({ score, size = 72 }: { score: number; size?: number }) {
  return (
    <div className="ring" style={{ ...scoreStyle(score), width: size, height: size }}>
      <span>{score}</span>
    </div>
  );
}

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function SnowIcon() {
  return (
    <Svg>
      <path d="M12 2v20M4.9 6.5l14.2 11M19.1 6.5 4.9 17.5" />
      <path d="m9 4 3 2 3-2M9 20l3-2 3 2M3.5 9.5l1.4 3.4-3.1 1.6M20.5 9.5l-1.4 3.4 3.1 1.6" />
    </Svg>
  );
}

export function WaveIcon() {
  return (
    <Svg>
      <path d="M2 15c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2" />
      <path d="M2 20c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2" />
      <path d="M4 11c1-4 4-7 8.5-7 2.6 0 4.6 1.2 5.5 3-2.5-.6-5 .5-5.5 3" />
    </Svg>
  );
}

export function SunIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
    </Svg>
  );
}

export function MuseumIcon() {
  return (
    <Svg>
      <path d="M3 9.5 12 4l9 5.5M4.5 9.5h15M5.5 9.5V18M9.8 9.5V18M14.2 9.5V18M18.5 9.5V18M3.5 18h17M2.5 21h19" />
    </Svg>
  );
}

export function SearchIcon() {
  return (
    <Svg>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </Svg>
  );
}

export function PinIcon() {
  return (
    <Svg>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.4" />
    </Svg>
  );
}

export function SparkIcon() {
  return (
    <Svg>
      <path d="M12 3c.6 4.2 2.6 6.3 6.8 7-4.2.7-6.2 2.8-6.8 7-.6-4.2-2.6-6.3-6.8-7 4.2-.7 6.2-2.8 6.8-7Z" />
      <path d="M19 15.5c.3 1.6 1 2.3 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.2 2.2-.9 2.5-2.5Z" />
    </Svg>
  );
}

export function ToolIcon() {
  return (
    <Svg>
      <path d="M14.7 6.3a4 4 0 0 0 5 5L21 12.6l-8.3 8.3a2.1 2.1 0 0 1-3-3L18 9.6l-1.3-1.3a4 4 0 0 1-5-5L13 2l1.7 4.3Z" />
    </Svg>
  );
}

export function SendIcon() {
  return (
    <Svg>
      <path d="M4 12 20 4l-6 16-2.5-6.5L4 12Z" />
      <path d="m11.5 13.5 3-3" />
    </Svg>
  );
}
