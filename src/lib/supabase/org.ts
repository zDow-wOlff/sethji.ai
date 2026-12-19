import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { evaluateLifecycle, type LifecycleEvaluation } from "@/lib/lifecycle/subscription";
import { getTestOverrides } from "@/lib/testing/runtimeOverrides";
import type { Organization, StaffRole } from "@/types/database";

if (typeof window !== "undefined") {
  throw new Error("src/lib/supabase/org.ts must only be used on the server.");
}

export interface AuthenticatedOrgContext {
  user: {
    id: string;
    email: string | null;
    fullName: string | null;
  };
  organization: Organization | null;
  role: StaffRole;
  lifecycle: LifecycleEvaluation | null;
}

export async function getAuthenticatedOrgContext(): Promise<AuthenticatedOrgContext | null> {
  const testOverrides = getTestOverrides();
  if (testOverrides && "orgContext" in testOverrides) {
    return testOverrides.orgContext ?? null;
  }

  await connection();
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const admin = createAdminClient();

  // 1. Check owned organization first
  const { data: ownedOrg } = await admin
    .from("organizations")
    .select("*")
    .eq("owner_user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (ownedOrg) {
    const org = ownedOrg as Organization;
    return {
      user: {
        id: user.id,
        email: user.email ?? null,
        fullName: (user.user_metadata?.full_name as string | undefined) ?? org.owner_name,
      },
      organization: org,
      role: "owner",
      lifecycle: evaluateLifecycle(org),
    };
  }

  // 2. Fallback: check active staff membership
  const { data: staffMembership } = await admin
    .from("staff_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .eq("active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (staffMembership) {
    const { data: memberOrg } = await admin
      .from("organizations")
      .select("*")
      .eq("id", staffMembership.organization_id)
      .maybeSingle();

    if (memberOrg) {
      const org = memberOrg as Organization;
      return {
        user: {
          id: user.id,
          email: user.email ?? null,
          fullName: (user.user_metadata?.full_name as string | undefined) ?? null,
        },
        organization: org,
        role: staffMembership.role as StaffRole,
        lifecycle: evaluateLifecycle(org),
      };
    }
  }

  return {
    user: {
      id: user.id,
      email: user.email ?? null,
      fullName: (user.user_metadata?.full_name as string | undefined) ?? null,
    },
    organization: null,
    role: "owner",
    lifecycle: null,
  };
}

export async function requireOrgContext(options?: {
  allowUnonboarded?: boolean;
  allowBlockedBilling?: boolean;
}): Promise<{
  user: AuthenticatedOrgContext["user"];
  organization: Organization;
  role: StaffRole;
  lifecycle: LifecycleEvaluation;
}> {
  const ctx = await getAuthenticatedOrgContext();
  if (!ctx) {
    redirect("/login");
  }

  if (!ctx.organization || !ctx.lifecycle) {
    redirect("/onboarding");
  }

  if (!options?.allowUnonboarded && !ctx.organization.onboarding_completed) {
    redirect("/onboarding");
  }

  if (!options?.allowBlockedBilling && ctx.lifecycle.isDashboardBlocked) {
    redirect("/pricing");
  }

  return {
    user: ctx.user,
    organization: ctx.organization,
    role: ctx.role,
    lifecycle: ctx.lifecycle,
  };
}

export function isAdminRole(role: StaffRole): boolean {
  return role === "owner" || role === "admin";
}
