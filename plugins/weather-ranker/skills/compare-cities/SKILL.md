---
name: compare-cities
description: Compare 2–5 cities for one activity (skiing, surfing, outdoor or indoor sightseeing) over the next 7 days with the weather-ranker MCP tools. Use when the user asks where to go, e.g. "Biarritz or Hossegor for surfing this week?".
---

# Compare cities for one activity

1. Work out the cities (2–5) and one activity: `SKIING`, `SURFING`, `OUTDOOR_SIGHTSEEING` or `INDOOR_SIGHTSEEING`. If the activity is unclear, ask before calling any tool.
2. Call `get_best_days` once per city with that activity and `limit: 3`. The calls are independent, so make them together. Use the tool results as they are: never estimate, compute or adjust a score or rank yourself.
3. If a tool call fails, say so for that city (e.g. the city was not found) and continue with the others.
4. If a city has `available: false`, list it with its `unavailableReason` (for example `NO_MARINE_DATA` for surfing inland). It is not a bad score: leave it out of the ordering.
5. Show one table, ordered by each city's best score:

   | City | Best day | Score | Why |
   | ---- | -------- | ----- | --- |

   Take "Why" from that day's `reasons`. Dates are local to each city.

6. Finish with one sentence naming the best choice. Scores of one activity use the same 0–100 scale in every city, so they can be compared; ranks only order days within one city.
