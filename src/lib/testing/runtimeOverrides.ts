import type { AuthenticatedOrgContext } from "@/lib/supabase/org";

export interface SethjiTestOverrides {
  adminClient?: unknown;
  orgContext?: AuthenticatedOrgContext | null;
  afterHook?: (fn: () => Promise<void>) => void;
}

const GLOBAL_KEY = "__SETHJI_TEST_OVERRIDES__";

export function setTestOverrides(overrides: SethjiTestOverrides | null): void {
  (globalThis as Record<string, unknown>)[GLOBAL_KEY] = overrides;
}

export function getTestOverrides(): SethjiTestOverrides | null {
  if (process.env.NODE_ENV !== "test") {
    return null;
  }
  return (
    ((globalThis as Record<string, unknown>)[GLOBAL_KEY] as
      | SethjiTestOverrides
      | undefined) ?? null
  );
}
