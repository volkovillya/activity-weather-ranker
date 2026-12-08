import { Inject, Injectable } from '@nestjs/common';
import { Prompt } from '@nestjs/mcp';
import { z } from 'zod';
import { weekDates } from '../domain/dates';
import type { LocationService } from '../services/locationService';
import { validateCity } from '../services/rankingService';
import { LOCATION_SERVICE } from '../tokens';
import { withClientErrors } from './errors';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The weekday of a 'YYYY-MM-DD' date (the date is already local to the place). */
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;

/**
 * The Saturday and the Sunday among the forecast week's dates, in date order. Seven consecutive
 * days always hold exactly one of each; on a Sunday that is today and the next Saturday.
 */
export function weekendOf(dates: readonly string[]): string[] {
  return dates.filter((date) => ['Saturday', 'Sunday'].includes(weekday(date)));
}

@Injectable()
export class WeatherPrompts {
  constructor(@Inject(LOCATION_SERVICE) private readonly locationService: LocationService) {}

  /**
   * A template the user picks (e.g. `/mcp__weather__weekend-plan Biarritz` in Claude Code). The
   * server works out the weekend's dates in the city's time zone, so the model is told exactly
   * which two days to plan, and gets every number from the tool.
   */
  @Prompt({
    name: 'weekend-plan',
    title: 'Plan the weekend',
    description: 'Plan the coming weekend in a city: the best activity for Saturday and Sunday.',
    argsSchema: z.object({
      city: z.string().describe('City or town name, e.g. "Biarritz" or "Paris, Texas".'),
    }),
  })
  async weekendPlan({ city }: { city: string }) {
    const location = await withClientErrors(() =>
      this.locationService.resolveLocation(validateCity(city)),
    );
    const weekend = weekendOf(weekDates(location.timezone, new Date()));
    const place = [location.name, location.admin1, location.country].filter(Boolean).join(', ');
    const days = weekend.map((date) => `${weekday(date)} ${date}`).join(' and ');

    return [
      `Plan the coming weekend in ${place}: ${days} (local dates, time zone ${location.timezone}).`,
      '',
      `1. Call get_activity_rankings with city "${city.trim()}".`,
      `2. Use only the days ${weekend.join(' and ')} from its result; ignore the rest of the week.`,
      '3. For each of those two days, recommend the best available activity and one alternative, ' +
        'quoting each score and rank exactly as returned, with its reasons.',
      '4. If an activity is unavailable, say why (its unavailableReason) instead of judging it.',
      '5. Never estimate, adjust or compute scores yourself.',
    ].join('\n');
  }
}
