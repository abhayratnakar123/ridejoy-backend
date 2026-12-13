export interface NpsImage {
  url: string;
  altText?: string;
  caption?: string;
  credit?: string;
  title?: string;
}

export interface NpsAddress {
  type?: 'Physical' | 'Mailing';
  line1?: string;
  line2?: string;
  line3?: string;
  city?: string;
  stateCode?: string;
  postalCode?: string;
}

export interface NpsActivity {
  id: string;
  name: string;
}

export interface NpsContacts {
  phoneNumbers?: Array<{
    phoneNumber?: string;
    type?: string;
    description?: string;
  }>;
  emailAddresses?: Array<{ emailAddress?: string; description?: string }>;
}

export interface NpsFee {
  cost?: string;
  title?: string;
  description?: string;
}

export interface NpsOperatingHours {
  name?: string;
  description?: string;
  standardHours?: Record<string, string>;
  exceptions?: unknown[];
}

export interface NpsParkResponseItem {
  id: string;
  parkCode: string;
  url?: string;
  fullName: string;
  name?: string;
  designation?: string;
  description?: string;
  states?: string;
  latitude?: string;
  longitude?: string;
  latLong?: string;
  directionsInfo?: string;
  directionsUrl?: string;
  weatherInfo?: string;
  activities?: NpsActivity[];
  topics?: NpsActivity[];
  contacts?: NpsContacts;
  entranceFees?: NpsFee[];
  entrancePasses?: NpsFee[];
  fees?: NpsFee[];
  operatingHours?: NpsOperatingHours[];
  addresses?: NpsAddress[];
  images?: NpsImage[];
  multimedia?: unknown[];
}

export interface NpsListResponse<T> {
  total: string;
  limit: string;
  start: string;
  data: T[];
}

export interface NpsAlertResponseItem {
  id: string;
  url?: string;
  title: string;
  parkCode: string;
  description?: string;
  category?: 'Information' | 'Caution' | 'Park Closure' | 'Danger';
  lastIndexedDate?: string;
}

export interface NpsCampgroundResponseItem {
  id: string;
  url?: string;
  name: string;
  parkCode: string;
  description?: string;
  latitude?: string;
  longitude?: string;
  campsites?: {
    totalSites?: string;
    horse?: string;
    group?: string;
    tentOnly?: string;
    electricalHookups?: string;
    rvOnly?: string;
    walkBoatTo?: string;
    other?: string;
  };
  amenities?: unknown;
  accessibility?: unknown;
  fees?: unknown[];
  reservationInfo?: string;
  reservationUrl?: string;
  operatingHours?: unknown[];
  addresses?: unknown[];
}

export interface NpsPlaceResponseItem {
  id: string;
  url?: string;
  title: string;
  parkCode: string;
  bodyText?: string;
  listingDescription?: string;
  latitude?: string;
  longitude?: string;
  amenities?: string[];
  tags?: string[];
}

export interface NpsThingToDoResponseItem {
  id: string;
  url?: string;
  title: string;
  parkCode: string;
  shortDescription?: string;
  longDescription?: string;
  duration?: string;
  activities?: Array<{ id: string; name: string }>;
  seasonDescription?: string;
  accessibility?: string;
}

export interface NpsVisitorCenterResponseItem {
  id: string;
  url?: string;
  name: string;
  parkCode: string;
  description?: string;
  latitude?: string;
  longitude?: string;
  operatingHours?: unknown[];
  addresses?: unknown[];
  directionsInfo?: string;
}

export interface NpsWebcamResponseItem {
  id: string;
  url?: string;
  title: string;
  parkCode?: string;
  description?: string;
  status?: 'Active' | 'Inactive' | 'Unavailable';
  isStreaming?: boolean;
  streamUrl?: string;
  imageUrl?: string;
  relatedParks?: Array<{ parkCode: string }>;
}
