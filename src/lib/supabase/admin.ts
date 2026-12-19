import { createClient, type SupabaseClientOptions } from "@supabase/supabase-js";
import WebSocket from "ws";
import { getTestOverrides } from "@/lib/testing/runtimeOverrides";

function getServerRealtimeOptions(): SupabaseClientOptions<"public">["realtime"] {
  if (typeof globalThis.WebSocket !== "undefined") {
    return undefined;
  }
  return {
    transport: WebSocket as unknown as NonNullable<
      SupabaseClientOptions<"public">["realtime"]
    >["transport"],
  };
}

export function createAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("createAdminClient() must only be called on the server.");
  }

  const testOverride = getTestOverrides()?.adminClient;
  if (testOverride) {
    return testOverride as ReturnType<typeof createClient>;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY"
    );
  }

  const realtime = getServerRealtimeOptions();

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    ...(realtime ? { realtime } : {}),
  });
}
