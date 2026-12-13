import {
  NpsListResponse,
  NpsParkResponseItem,
  NpsAlertResponseItem,
  NpsCampgroundResponseItem,
  NpsPlaceResponseItem,
  NpsThingToDoResponseItem,
  NpsVisitorCenterResponseItem,
  NpsWebcamResponseItem,
} from './nps.types';

export interface ListParksParams {
  parkCode?: string[];
  stateCode?: string[];
  limit?: number;
  start?: number;
  q?: string;
  fields?: string[];
  sort?: string[];
}

export interface ListAlertsParams {
  parkCode?: string[];
  limit?: number;
  start?: number;
}

export interface ListCampgroundsParams {
  parkCode?: string[];
  limit?: number;
  start?: number;
  fields?: string[];
}

export interface ListPlacesParams {
  parkCode?: string[];
  limit?: number;
  start?: number;
  q?: string;
}
export interface ListThingsToDoParams {
  parkCode?: string[];
  limit?: number;
  start?: number;
  q?: string;
}
export interface ListVisitorCentersParams {
  parkCode?: string[];
  limit?: number;
  start?: number;
}
export interface ListWebcamsParams {
  parkCode?: string[];
  limit?: number;
  start?: number;
}

export interface NpsResponse<T> {
  data: T[];
  total: number;
  rateLimitRemaining: number | null;
}

export class NpsClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  listParks(
    params: ListParksParams,
  ): Promise<NpsResponse<NpsParkResponseItem>> {
    return this.fetchList<NpsParkResponseItem>('/parks', params);
  }

  listAlerts(
    params: ListAlertsParams,
  ): Promise<NpsResponse<NpsAlertResponseItem>> {
    return this.fetchList<NpsAlertResponseItem>('/alerts', params);
  }

  listCampgrounds(
    params: ListCampgroundsParams,
  ): Promise<NpsResponse<NpsCampgroundResponseItem>> {
    return this.fetchList<NpsCampgroundResponseItem>('/campgrounds', params);
  }

  listPlaces(
    params: ListPlacesParams,
  ): Promise<NpsResponse<NpsPlaceResponseItem>> {
    return this.fetchList<NpsPlaceResponseItem>('/places', params);
  }

  listThingsToDo(
    params: ListThingsToDoParams,
  ): Promise<NpsResponse<NpsThingToDoResponseItem>> {
    return this.fetchList<NpsThingToDoResponseItem>('/thingstodo', params);
  }

  listVisitorCenters(
    params: ListVisitorCentersParams,
  ): Promise<NpsResponse<NpsVisitorCenterResponseItem>> {
    return this.fetchList<NpsVisitorCenterResponseItem>(
      '/visitorcenters',
      params,
    );
  }

  listWebcams(
    params: ListWebcamsParams,
  ): Promise<NpsResponse<NpsWebcamResponseItem>> {
    return this.fetchList<NpsWebcamResponseItem>('/webcams', params);
  }

  private async fetchList<T>(
    path: string,
    params:
      | ListParksParams
      | ListAlertsParams
      | ListCampgroundsParams
      | ListPlacesParams
      | ListThingsToDoParams
      | ListVisitorCentersParams
      | ListWebcamsParams,
  ): Promise<NpsResponse<T>> {
    const url = this.buildUrl(path, params);
    const res = await fetch(url, {
      headers: { 'X-Api-Key': this.apiKey, Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`NPS API ${res.status} for ${url}: ${await res.text()}`);
    }
    const body = (await res.json()) as NpsListResponse<T>;
    const headroom = res.headers.get('X-RateLimit-Remaining');
    return {
      data: body.data ?? [],
      total: parseInt(body.total ?? '0', 10),
      rateLimitRemaining: headroom !== null ? parseInt(headroom, 10) : null,
    };
  }

  private buildUrl(
    path: string,
    params:
      | ListParksParams
      | ListAlertsParams
      | ListCampgroundsParams
      | ListPlacesParams
      | ListThingsToDoParams
      | ListVisitorCentersParams
      | ListWebcamsParams,
  ): string {
    const u = new URL(this.baseUrl + path);
    const setCsv = (key: string, val?: string[]) => {
      if (val && val.length) u.searchParams.set(key, val.join(','));
    };
    setCsv('parkCode', (params as ListParksParams).parkCode);
    setCsv('stateCode', (params as ListParksParams).stateCode);
    setCsv('fields', (params as ListParksParams).fields);
    setCsv('sort', (params as ListParksParams).sort);
    if (params.limit !== undefined)
      u.searchParams.set('limit', String(params.limit));
    if (params.start !== undefined)
      u.searchParams.set('start', String(params.start));
    if ('q' in params && params.q) u.searchParams.set('q', params.q);
    return u.toString();
  }
}
