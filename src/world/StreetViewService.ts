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

  async fetchNearestStreetView(lat: number, lon: number): Promise<{
    lat: number; lon: number; imageUrl: string | null; id?: string; needsToken?: boolean;
  }> {
    const location = { lat, lon, imageUrl: null };
    const token = this.getSavedToken();
    if (!token) return { ...location, needsToken: true };

    const delta = 0.0012;
    const bbox = `${lon - delta},${lat - delta},${lon + delta},${lat + delta}`;
    const url = `https://graph.mapillary.com/images?access_token=${encodeURIComponent(token)}&fields=id,thumb_1024_url&bbox=${bbox}&limit=1`;
    try {
      const res = await fetch(url);
      if (!res.ok) return location;
      const json = (await res.json()) as { data?: Array<{ id: string; thumb_1024_url?: string }> };
      const img = json.data?.[0];
      if (img?.thumb_1024_url) return { ...location, id: img.id, imageUrl: img.thumb_1024_url };
    } catch {
      // Keep the coordinate preview if street imagery cannot be reached.
    }
    return location;
  }
}
