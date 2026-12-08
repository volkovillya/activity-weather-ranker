import { Injectable, NotFoundException } from '@nestjs/common';
import { Resource, ResourceTemplate } from '@nestjs/mcp';
import { buildSchema, GraphQLEnumType, GraphQLObjectType } from 'graphql';
import { indoorSightseeing, travelGates } from '../domain/indoor';
import { outdoorModel } from '../domain/outdoor';
import type { ActivityModel, Measure } from '../domain/scoreActivity';
import { skiingModel } from '../domain/skiing';
import { surfingModel } from '../domain/surfing';
import { ACTIVITIES, type Activity, type DailyWeather } from '../domain/types';
import { typeDefs } from '../graphql/schema';

// Everything below is read from the code that scores and serves the rankings (the domain
// models and the GraphQL schema's descriptions), so these resources cannot drift from it.

const MODELS: Record<Exclude<Activity, 'INDOOR_SIGHTSEEING'>, ActivityModel> = {
  SKIING: skiingModel,
  SURFING: surfingModel,
  OUTDOOR_SIGHTSEEING: outdoorModel,
};

const schema = buildSchema(typeDefs);
const reasons = schema.getType('UnavailableReason') as GraphQLEnumType;
const dayScore = schema.getType('DayScore') as GraphQLObjectType;

/** The URI of an activity's scoring rules: `weather://scoring/surfing`. */
const scoringUri = (activity: Activity) => `weather://scoring/${activity.toLowerCase()}`;

/**
 * An ordinary day with every input present. A measure is a pair of functions (read a value,
 * describe it), so the resource shows what it reads by applying both to this day: the
 * description in the words the API's reasons use, and the curve's x for that reading.
 */
const SAMPLE_DAY: DailyWeather = {
  date: '2026-01-01',
  marineFetched: true,
  tempMaxC: 10,
  precipitationMm: 5,
  snowfallCm: 5,
  snowDepthM: 0.3,
  windSpeedMaxKmh: 20,
  sunshineS: 18_000,
  daylightS: 36_000,
  waveHeightMaxM: 1.5,
  swellPeriodMaxS: 10,
};

function describeMeasure(measure: Measure) {
  return {
    reading: measure.note(SAMPLE_DAY),
    x: measure.value(SAMPLE_DAY),
    curve: measure.curve,
  };
}

const CURVES =
  'Each curve is a list of [x, y] points: y (0-1) is interpolated linearly between points and ' +
  'clamped outside them. "reading" is a sample day as the API describes it, "x" its value on ' +
  'the curve, which shows the curve units (e.g. sunshine is a 0-1 share of daylight).';

@Injectable()
export class WeatherResources {
  @Resource({
    uri: 'weather://activities',
    name: 'activities',
    title: 'Activities and how to read scores',
    description:
      'The four activities, what a score and a rank mean, and why an activity can be unavailable.',
    mimeType: 'application/json',
  })
  activities() {
    return {
      rankings: schema.getQueryType()!.getFields().activityRankings!.description,
      score: dayScore.getFields().score!.description,
      rank: dayScore.getFields().rank!.description,
      unavailable: reasons.description,
      unavailableReasons: reasons.getValues().map((value) => ({
        reason: value.name,
        meaning: value.description,
      })),
      activities: ACTIVITIES.map((activity) => ({
        activity,
        inputs:
          activity === 'INDOOR_SIGHTSEEING' ? indoorSightseeing.inputs : MODELS[activity].inputs,
        scoringRules: scoringUri(activity),
      })),
    };
  }

  @ResourceTemplate({
    uriTemplate: 'weather://scoring/{activity}',
    name: 'activity-scoring',
    title: 'Scoring rules of one activity',
    description:
      'How one activity is scored: its inputs, gates and weighted factors with their curves. ' +
      'activity: skiing, surfing, outdoor_sightseeing or indoor_sightseeing.',
    mimeType: 'application/json',
  })
  scoring({ activity }: { activity: string }) {
    const name = ACTIVITIES.find((a) => a === activity.toUpperCase());
    // A 404 becomes the protocol's resource-not-found error ("Resource not found: <uri>").
    // The valid values are in the template's description.
    if (!name) throw new NotFoundException();

    if (name === 'INDOOR_SIGHTSEEING') {
      return {
        activity: name,
        formula: 'score = round(gate × (50 + (100 - outdoorScore) / 2)); gate = lowest travel gate',
        derivedFrom: scoringUri('OUTDOOR_SIGHTSEEING'),
        meaning:
          'How good a choice indoor sightseeing is: 50 on a perfect outdoor day, rising as the ' +
          'outdoor score falls, capped when the weather makes travel unpleasant.',
        inputs: indoorSightseeing.inputs,
        curves: CURVES,
        travelGates: travelGates.map(describeMeasure),
      };
    }

    const model = MODELS[name];
    return {
      activity: name,
      formula:
        'score = round(100 × gate × quality); gate = the lowest gate; ' +
        'quality = the sum of weight × factor (weights sum to 1)',
      inputs: model.inputs,
      curves: CURVES,
      gates: model.gates.map(describeMeasure),
      factors: model.factors.map((factor) => ({
        weight: factor.weight,
        ...describeMeasure(factor),
      })),
    };
  }
}
