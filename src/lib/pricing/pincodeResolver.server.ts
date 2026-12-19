import { createAdminClient } from "@/lib/supabase/admin";
import {
  fetchIndiaPostPincode,
  lookupExactCuratedPincode,
  lookupPincode,
  type PincodeGeoPoint,
} from "@/lib/pricing/pincodeGeocoder";

/**
 * Server-side 3-tier pincode resolution:
 * 1. Exact curated Tier-1/2/3 hub registry
 * 2. Supabase `pincode_cache` table
 * 3. Live India Post API (`api.postalpincode.in`, 2s timeout) -> persisted to `pincode_cache`
 * 4. Curated 3-digit postal prefix fallback
 */
export async function resolvePincodeAsync(
  rawPincode: string | null | undefined
): Promise<PincodeGeoPoint | null> {
  if (!rawPincode) return null;
  const cleaned = rawPincode.replace(/\D/g, "").slice(0, 6);
  if (cleaned.length !== 6) return null;

  const exact = lookupExactCuratedPincode(cleaned);
  if (exact) return exact;

  try {
    const admin = createAdminClient();
    const { data: cached } = await admin
      .from("pincode_cache")
      .select("pincode, city, state, lat, lng, source")
      .eq("pincode", cleaned)
      .maybeSingle();

    if (cached) {
      return {
        pincode: cached.pincode,
        city: cached.city,
        state: cached.state,
        lat: Number(cached.lat),
        lng: Number(cached.lng),
        source: "pincode_cache",
      };
    }

    const indiaPost = await fetchIndiaPostPincode(cleaned);
    if (indiaPost) {
      await admin.from("pincode_cache").upsert(
        {
          pincode: indiaPost.pincode,
          city: indiaPost.city,
          state: indiaPost.state,
          lat: indiaPost.lat,
          lng: indiaPost.lng,
          source: "india_post",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "pincode" }
      );
      return indiaPost;
    }
  } catch {
    // Graceful fallback if 003 pincode_cache table isn't migrated yet
  }

  return lookupPincode(cleaned);
}
