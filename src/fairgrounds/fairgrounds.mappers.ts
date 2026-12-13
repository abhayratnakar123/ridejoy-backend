import { US_STATE_NAMES } from '../parks/us-states';
import type { Fairground } from './entities/fairground.entity';
import type { FairgroundArena } from './entities/fairground-arena.entity';
import type { FairgroundEvent } from './entities/fairground-event.entity';
import type { FairgroundPhoto } from './entities/fairground-photo.entity';

/** Response shapes shared by the public API and the admin console. */

export interface FairgroundPhotoDto {
  id: string;
  url: string;
  credit: string | null;
  caption: string | null;
  altText: string | null;
  sortOrder: number;
}

export function toPhoto(p: FairgroundPhoto): FairgroundPhotoDto {
  return {
    id: p.id,
    url: p.url,
    credit: p.credit,
    caption: p.caption,
    altText: p.altText,
    sortOrder: p.sortOrder,
  };
}

export interface FairgroundArenaDto {
  id: string;
  name: string;
  kind: FairgroundArena['kind'];
  lengthFt: number | null;
  widthFt: number | null;
  footing: string | null;
  lighted: boolean;
  seating: number | null;
  notes: string | null;
  sortOrder: number;
}

export function toArena(a: FairgroundArena): FairgroundArenaDto {
  return {
    id: a.id,
    name: a.name,
    kind: a.kind,
    lengthFt: a.lengthFt,
    widthFt: a.widthFt,
    footing: a.footing,
    lighted: a.lighted,
    seating: a.seating,
    notes: a.notes,
    sortOrder: a.sortOrder,
  };
}

export interface FairgroundEventDto {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  discipline: string | null;
  description: string | null;
  url: string | null;
  isActive: boolean;
}

export function toEvent(e: FairgroundEvent): FairgroundEventDto {
  return {
    id: e.id,
    name: e.name,
    startsOn: e.startsOn,
    endsOn: e.endsOn,
    discipline: e.discipline,
    description: e.description,
    url: e.url,
    isActive: e.isActive,
  };
}

export interface FairgroundCard {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  state: string;
  stateName: string;
  location: { lat: number; lng: number } | null;
  isStateFair: boolean;
  arenaCount: number;
  nextEvent: { name: string; startsOn: string; endsOn: string } | null;
  photos: FairgroundPhotoDto[];
  distance_miles?: number;
}

/** A card in a `POST /fairgrounds/route` response. */
export interface FairgroundRouteCard extends FairgroundCard {
  /** Straight-line miles from the route to the fairground. */
  detour_miles: number;
  /** 0 at the start of the trip, 1 at the end; the list is sorted by it. */
  route_position: number;
}

export interface FairgroundDetail extends Omit<FairgroundCard, 'arenaCount' | 'nextEvent' | 'distance_miles'> {
  description: string | null;
  streetAddress: string | null;
  county: string | null;
  zip: string | null;
  websiteUrl: string | null;
  facebookUrl: string | null;
  phone: string | null;
  email: string | null;
  bookingUrl: string | null;
  bookingContact: string | null;
  officeHours: string | null;
  arenas: FairgroundArenaDto[];
  /** Upcoming only: events that haven't ended yet, soonest first. */
  events: FairgroundEventDto[];
}

export function stateName(code: string): string {
  return US_STATE_NAMES[code?.toUpperCase()] ?? code;
}

export function toDetail(
  f: Fairground,
  photos: FairgroundPhoto[],
  arenas: FairgroundArena[],
  events: FairgroundEvent[],
): FairgroundDetail {
  return {
    id: f.id,
    slug: f.slug,
    name: f.name,
    city: f.city,
    state: f.state,
    stateName: stateName(f.state),
    location: f.location,
    isStateFair: f.isStateFair,
    photos: photos.map(toPhoto),
    description: f.description,
    streetAddress: f.streetAddress,
    county: f.county,
    zip: f.zip,
    websiteUrl: f.websiteUrl,
    facebookUrl: f.facebookUrl,
    phone: f.phone,
    email: f.email,
    bookingUrl: f.bookingUrl,
    bookingContact: f.bookingContact,
    officeHours: f.officeHours,
    arenas: arenas.map(toArena),
    events: events.map(toEvent),
  };
}

/** Today's calendar date in UTC ("2026-10-12"), for "upcoming" comparisons. */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
