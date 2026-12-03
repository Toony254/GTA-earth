export interface StreetViewPreview {
  title: string;
  subtitle: string;
  imageUrl: string | null;
  lat: number;
  lon: number;
}

const TOKEN_STORAGE_KEY = 'gta-earth-mapillary-token';

export class StreetViewService {
  getSavedToken(): string {
    return localStorage.getItem(TOKEN_STORAGE_KEY) ?? '';
  }

  setToken(token: string): void {
    if (token.trim()) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  }

  async fetchNearestStreetView(lat: number, lon: number, label: string): Promise<StreetViewPreview> {
    const token = this.getSavedToken();
    if (!token) {
      return {
        title: label,
        subtitle: `OSM Location (${lat.toFixed(5)}, ${lon.toFixed(5)}) · Add Mapillary Token in City Menu for live street photos`,
        imageUrl: null,
        lat,
        lon,
      };
    }

    const delta = 0.0012;
    const bbox = `${lon - delta},${lat - delta},${lon + delta},${lat + delta}`;
    const url = `https://graph.mapillary.com/images?access_token=${encodeURIComponent(token)}&fields=id,thumb_1024_url,captured_at&bbox=${bbox}&limit=1`;

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Array<{ id: string; thumb_1024_url?: string }> };
      const img = json.data?.[0];
      if (img?.thumb_1024_url) {
        return {
          title: label,
          subtitle: `Mapillary Street View #${img.id}`,
          imageUrl: img.thumb_1024_url,
          lat,
          lon,
        };
      }
    } catch {
      // fall through to metadata preview
    }

    return {
      title: label,
      subtitle: `No street imagery found at (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      imageUrl: null,
      lat,
      lon,
    };
  }
}
