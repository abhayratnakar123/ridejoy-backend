export interface NpsBoundaryFeature {
  type: 'Feature';
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown };
  properties: { UNIT_CODE?: string; UNIT_NAME?: string };
}

export interface NpsBoundaryFeatureCollection {
  type: 'FeatureCollection';
  features: NpsBoundaryFeature[];
  exceededTransferLimit?: boolean;
}

// NPS Land Resources Division Boundary + Tract Data Service.
// FeatureServer layer 2 = nps_boundary (the polygon layer).
// (The previous NPS_Park_Boundaries service was retired and now returns 400/500.)
const BASE =
  'https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2/query';

export class NpsBoundaryClient {
  async fetchPage(
    offset: number,
    pageSize: number,
  ): Promise<NpsBoundaryFeatureCollection> {
    const u = new URL(BASE);
    u.searchParams.set('where', '1=1');
    u.searchParams.set('outFields', 'UNIT_CODE,UNIT_NAME');
    u.searchParams.set('outSR', '4326');
    u.searchParams.set('f', 'geojson');
    u.searchParams.set('resultOffset', String(offset));
    u.searchParams.set('resultRecordCount', String(pageSize));
    const res = await fetch(u.toString(), {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok)
      throw new Error(`NPS boundary ${res.status}: ${await res.text()}`);
    return (await res.json()) as NpsBoundaryFeatureCollection;
  }

  async *iterateAll(pageSize = 200): AsyncGenerator<NpsBoundaryFeature> {
    let offset = 0;
    while (true) {
      const page = await this.fetchPage(offset, pageSize);
      for (const f of page.features) yield f;
      if (!page.exceededTransferLimit || page.features.length === 0) break;
      offset += page.features.length;
    }
  }
}
