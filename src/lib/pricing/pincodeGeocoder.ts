export interface PincodeGeoPoint {
  pincode: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  source?: "curated" | "pincode_cache" | "india_post";
}

const STATE_NAME_TO_CODE: Record<string, string> = {
  "andhra pradesh": "AP",
  "arunachal pradesh": "AR",
  assam: "AS",
  bihar: "BR",
  chhattisgarh: "CG",
  delhi: "DL",
  "new delhi": "DL",
  goa: "GA",
  gujarat: "GJ",
  haryana: "HR",
  "himachal pradesh": "HP",
  jharkhand: "JH",
  karnataka: "KA",
  kerala: "KL",
  "madhya pradesh": "MP",
  maharashtra: "MH",
  odisha: "OD",
  punjab: "PB",
  rajasthan: "RJ",
  "tamil nadu": "TN",
  telangana: "TS",
  "uttar pradesh": "UP",
  uttarakhand: "UK",
  "west bengal": "WB",
  chandigarh: "CH",
};

const STATE_CENTROIDS: Record<string, { lat: number; lng: number }> = {
  MP: { lat: 22.9734, lng: 78.6569 },
  GJ: { lat: 22.2587, lng: 71.1924 },
  MH: { lat: 19.7515, lng: 75.7139 },
  RJ: { lat: 27.0238, lng: 74.2179 },
  PB: { lat: 31.1471, lng: 75.3412 },
  DL: { lat: 28.6139, lng: 77.209 },
  UP: { lat: 26.8467, lng: 80.9462 },
  HR: { lat: 29.0588, lng: 76.0856 },
  CG: { lat: 21.2787, lng: 81.8661 },
  TS: { lat: 18.1124, lng: 79.0193 },
  KA: { lat: 15.3173, lng: 75.7139 },
  TN: { lat: 11.1271, lng: 78.6569 },
  WB: { lat: 22.9868, lng: 87.855 },
  BR: { lat: 25.0961, lng: 85.3131 },
  JH: { lat: 23.6102, lng: 85.2799 },
  OD: { lat: 20.9517, lng: 85.0985 },
  AP: { lat: 15.9129, lng: 79.74 },
  KL: { lat: 10.8505, lng: 76.2711 },
  AS: { lat: 26.2006, lng: 92.9376 },
  CH: { lat: 30.7333, lng: 76.7794 },
};

/**
 * Curated deterministic coordinate registry for Indian Tier-1/2/3 B2B industrial & mandi hubs.
 */
const PINCODE_COORDS: Record<string, Omit<PincodeGeoPoint, "pincode" | "source">> = {
  // Madhya Pradesh (Indore / Malwa / Bhopal belt)
  "452001": { city: "Indore", state: "MP", lat: 22.7196, lng: 75.8577 },
  "452002": { city: "Indore (Malharganj)", state: "MP", lat: 22.7244, lng: 75.8473 },
  "452003": { city: "Indore (Navlakha)", state: "MP", lat: 22.7014, lng: 75.8758 },
  "452010": { city: "Indore (Vijay Nagar)", state: "MP", lat: 22.7533, lng: 75.8937 },
  "452012": { city: "Indore (Rajendra Nagar)", state: "MP", lat: 22.6775, lng: 75.8295 },
  "453331": { city: "Rau (Indore)", state: "MP", lat: 22.6347, lng: 75.8065 },
  "454775": { city: "Pithampur Industrial Area", state: "MP", lat: 22.6079, lng: 75.6961 },
  "455001": { city: "Dewas", state: "MP", lat: 22.9676, lng: 76.0534 },
  "456001": { city: "Ujjain", state: "MP", lat: 23.1765, lng: 75.7885 },
  "454001": { city: "Dhar", state: "MP", lat: 22.6013, lng: 75.3025 },
  "457001": { city: "Ratlam", state: "MP", lat: 23.3315, lng: 75.0367 },
  "450001": { city: "Khandwa", state: "MP", lat: 21.8257, lng: 76.3526 },
  "462001": { city: "Bhopal", state: "MP", lat: 23.2599, lng: 77.4126 },
  "482001": { city: "Jabalpur", state: "MP", lat: 23.1815, lng: 79.9864 },
  "474001": { city: "Gwalior", state: "MP", lat: 26.2183, lng: 78.1828 },

  // Gujarat
  "395001": { city: "Surat", state: "GJ", lat: 21.1702, lng: 72.8311 },
  "395003": { city: "Surat (Ring Road)", state: "GJ", lat: 21.1904, lng: 72.8387 },
  "380001": { city: "Ahmedabad", state: "GJ", lat: 23.0225, lng: 72.5714 },
  "390001": { city: "Vadodara", state: "GJ", lat: 22.3072, lng: 73.1812 },
  "360001": { city: "Rajkot", state: "GJ", lat: 22.3039, lng: 70.8022 },
  "396195": { city: "Vapi", state: "GJ", lat: 20.3893, lng: 72.9106 },

  // Maharashtra
  "400001": { city: "Mumbai", state: "MH", lat: 18.9388, lng: 72.8354 },
  "411001": { city: "Pune", state: "MH", lat: 18.5204, lng: 73.8567 },
  "440001": { city: "Nagpur", state: "MH", lat: 21.1458, lng: 79.0882 },
  "422001": { city: "Nashik", state: "MH", lat: 19.9975, lng: 73.7898 },
  "431001": { city: "Chhatrapati Sambhajinagar", state: "MH", lat: 19.8762, lng: 75.3433 },
  "416001": { city: "Kolhapur", state: "MH", lat: 16.705, lng: 74.2433 },

  // Rajasthan
  "302001": { city: "Jaipur", state: "RJ", lat: 26.9124, lng: 75.7873 },
  "342001": { city: "Jodhpur", state: "RJ", lat: 26.2389, lng: 73.0243 },
  "313001": { city: "Udaipur", state: "RJ", lat: 24.5854, lng: 73.7125 },
  "324001": { city: "Kota", state: "RJ", lat: 25.2138, lng: 75.8648 },

  // Punjab / NCR / UP / CG / South / East
  "141001": { city: "Ludhiana", state: "PB", lat: 30.901, lng: 75.8573 },
  "144001": { city: "Jalandhar", state: "PB", lat: 31.326, lng: 75.5762 },
  "160001": { city: "Chandigarh", state: "CH", lat: 30.7333, lng: 76.7794 },
  "110001": { city: "New Delhi", state: "DL", lat: 28.6139, lng: 77.209 },
  "201301": { city: "Noida", state: "UP", lat: 28.5355, lng: 77.391 },
  "122001": { city: "Gurugram", state: "HR", lat: 28.4595, lng: 77.0266 },
  "208001": { city: "Kanpur", state: "UP", lat: 26.4499, lng: 80.3319 },
  "226001": { city: "Lucknow", state: "UP", lat: 26.8467, lng: 80.9462 },
  "492001": { city: "Raipur", state: "CG", lat: 21.2514, lng: 81.6296 },
  "500001": { city: "Hyderabad", state: "TS", lat: 17.385, lng: 78.4867 },
  "560001": { city: "Bengaluru", state: "KA", lat: 12.9716, lng: 77.5946 },
  "600001": { city: "Chennai", state: "TN", lat: 13.0827, lng: 80.2707 },
  "641001": { city: "Coimbatore", state: "TN", lat: 11.0168, lng: 76.9558 },
  "700001": { city: "Kolkata", state: "WB", lat: 22.5726, lng: 88.3639 },
};

export function normalizeStateCode(rawState: string | null | undefined): string {
  if (!rawState) return "";
  const trimmed = rawState.trim();
  if (trimmed.length === 2) return trimmed.toUpperCase();
  return STATE_NAME_TO_CODE[trimmed.toLowerCase()] ?? trimmed.toUpperCase();
}

export function lookupExactCuratedPincode(
  rawPincode: string | null | undefined
): PincodeGeoPoint | null {
  if (!rawPincode) return null;
  const cleaned = rawPincode.replace(/\D/g, "").slice(0, 6);
  if (cleaned.length !== 6) return null;
  const exact = PINCODE_COORDS[cleaned];
  return exact ? { pincode: cleaned, ...exact, source: "curated" } : null;
}

export function lookupPincode(rawPincode: string | null | undefined): PincodeGeoPoint | null {
  if (!rawPincode) return null;
  const cleaned = rawPincode.replace(/\D/g, "").slice(0, 6);
  if (cleaned.length !== 6) return null;

  const exact = PINCODE_COORDS[cleaned];
  if (exact) {
    return { pincode: cleaned, ...exact, source: "curated" };
  }

  const prefix3 = cleaned.slice(0, 3);
  const districtEntry = Object.entries(PINCODE_COORDS).find(([code]) =>
    code.startsWith(prefix3)
  );
  if (districtEntry) {
    return {
      pincode: cleaned,
      ...districtEntry[1],
      source: "curated",
    };
  }

  return null;
}

/**
 * Queries India Post public directory with a strict 2-second timeout.
 */
export async function fetchIndiaPostPincode(
  rawPincode: string
): Promise<PincodeGeoPoint | null> {
  const cleaned = rawPincode.replace(/\D/g, "").slice(0, 6);
  if (cleaned.length !== 6) return null;

  try {
    const res = await fetch(`https://api.postalpincode.in/pincode/${cleaned}`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as Array<{
      Status?: string;
      PostOffice?: Array<{ District?: string; State?: string }>;
    }>;

    const office = json?.[0]?.Status === "Success" ? json[0].PostOffice?.[0] : null;
    if (!office?.District || !office?.State) return null;

    const stateCode = normalizeStateCode(office.State);
    const cityMatch = Object.values(PINCODE_COORDS).find(
      (p) =>
        p.state === stateCode &&
        p.city.toLowerCase().includes(office.District!.toLowerCase())
    );
    const prefixFallback = lookupPincode(cleaned);
    const coords =
      cityMatch ??
      prefixFallback ??
      STATE_CENTROIDS[stateCode] ?? { lat: 22.7196, lng: 75.8577 };

    return {
      pincode: cleaned,
      city: office.District,
      state: stateCode,
      lat: coords.lat,
      lng: coords.lng,
      source: "india_post",
    };
  } catch {
    return null;
  }
}

export function listSupportedHubs(): PincodeGeoPoint[] {
  return Object.entries(PINCODE_COORDS).map(([pincode, meta]) => ({
    pincode,
    ...meta,
    source: "curated",
  }));
}
