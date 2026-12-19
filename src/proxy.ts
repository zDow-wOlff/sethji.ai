import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { evaluateLifecycle } from "@/lib/lifecycle/subscription";
import type { Organization } from "@/types/database";

const PROTECTED_PREFIXES = ["/dashboard", "/onboarding"];
const AUTH_PAGES = ["/login", "/signup"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request,
  });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return response;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );
  const isAuthPage = AUTH_PAGES.some((page) => pathname.startsWith(page));

  if (!user && isProtected) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (user && isAuthPage) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // Enforce GRACE_FAILOVER / SUSPENDED redirect on /dashboard/* unless dev simulator bypass is enabled
  if (user && pathname.startsWith("/dashboard")) {
    const isDevStudioBypass =
      process.env.NODE_ENV === "development" &&
      pathname.startsWith("/dashboard/studio") &&
      (request.cookies.get("sethji_dev_studio_bypass")?.value === "1" ||
        request.nextUrl.searchParams.get("dev_bypass") === "1");

    if (!isDevStudioBypass) {
      const { data: orgRow } = await supabase
        .from("organizations")
        .select(
          "id, subscription_status, trial_ends_at, grace_ends_at, onboarding_completed"
        )
        .limit(1)
        .maybeSingle();

      if (orgRow) {
        const evalResult = evaluateLifecycle({
          ...(orgRow as Pick<
            Organization,
            "subscription_status" | "trial_ends_at" | "grace_ends_at"
          >),
          monthly_reply_count: 0,
          monthly_reply_limit: 1500,
        });
        if (evalResult.isDashboardBlocked) {
          const pricingUrl = new URL("/pricing", request.url);
          pricingUrl.searchParams.set("status", evalResult.effectiveStatus);
          return NextResponse.redirect(pricingUrl);
        }
      }
    }
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
