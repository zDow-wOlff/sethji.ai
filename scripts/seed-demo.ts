import { config } from "dotenv";
import { createAdminClient } from "../src/lib/supabase/admin";
import type { ConsignmentSlab } from "../src/types/database";

config({ path: ".env.local" });

const DEMO_EMAIL = "demo@sethji.ai";
const DEMO_PASSWORD = "SethjiDemo@2026";
const ORG_NAME = "Shree Balaji Hardware & Steel";

interface SeedCatalogRow {
  sku_code: string;
  name: string;
  synonyms: string[];
  unit: string;
  base_price_inr: number;
  consignment_slabs: ConsignmentSlab[];
}

const CATALOG_SEED: SeedCatalogRow[] = [
  {
    sku_code: "TMT-12MM",
    name: "TMT Steel Bar 12mm (Fe-550D)",
    synonyms: ["12mm sariya", "sariya 12mm", "barah mm sariya", "tmt 12", "loha 12mm"],
    unit: "kg",
    base_price_inr: 56,
    consignment_slabs: [
      { min_qty: 100, max_qty: 499, unit_price_inr: 54 },
      { min_qty: 500, max_qty: 1999, unit_price_inr: 52.5 },
      { min_qty: 2000, max_qty: null, unit_price_inr: 51 },
    ],
  },
  {
    sku_code: "TMT-10MM",
    name: "TMT Steel Bar 10mm (Fe-550D)",
    synonyms: ["10mm sariya", "das mm sariya", "tmt 10", "ring sariya"],
    unit: "kg",
    base_price_inr: 57,
    consignment_slabs: [
      { min_qty: 100, max_qty: 499, unit_price_inr: 55 },
      { min_qty: 500, max_qty: null, unit_price_inr: 53 },
    ],
  },
  {
    sku_code: "TMT-16MM",
    name: "TMT Steel Bar 16mm (Fe-550D)",
    synonyms: ["16mm sariya", "solah mm sariya", "heavy sariya", "column bar"],
    unit: "kg",
    base_price_inr: 55.5,
    consignment_slabs: [
      { min_qty: 200, max_qty: 999, unit_price_inr: 54 },
      { min_qty: 1000, max_qty: null, unit_price_inr: 52 },
    ],
  },
  {
    sku_code: "CEM-OPC53",
    name: "OPC 53 Grade Cement (50kg Bag)",
    synonyms: ["cement", "53 grade cement", "opc bori", "cement bag"],
    unit: "bag",
    base_price_inr: 385,
    consignment_slabs: [
      { min_qty: 50, max_qty: 199, unit_price_inr: 375 },
      { min_qty: 200, max_qty: 499, unit_price_inr: 365 },
      { min_qty: 500, max_qty: null, unit_price_inr: 355 },
    ],
  },
  {
    sku_code: "CEM-PPC",
    name: "PPC Weather-Shield Cement (50kg Bag)",
    synonyms: ["ppc cement", "plaster cement", "bori cement"],
    unit: "bag",
    base_price_inr: 365,
    consignment_slabs: [
      { min_qty: 50, max_qty: 199, unit_price_inr: 355 },
      { min_qty: 200, max_qty: null, unit_price_inr: 342 },
    ],
  },
  {
    sku_code: "BIND-WIRE-20G",
    name: "GI Binding Wire 20 Gauge",
    synonyms: ["binding wire", "bandhne ka taar", "taar", "gi wire"],
    unit: "kg",
    base_price_inr: 78,
    consignment_slabs: [
      { min_qty: 50, max_qty: 199, unit_price_inr: 74 },
      { min_qty: 200, max_qty: null, unit_price_inr: 70 },
    ],
  },
  {
    sku_code: "MS-ANGLE-50X5",
    name: "MS Angle 50x50x5mm",
    synonyms: ["loha angle", "ms angle", "50mm angle", "iron angle"],
    unit: "kg",
    base_price_inr: 61,
    consignment_slabs: [
      { min_qty: 200, max_qty: 999, unit_price_inr: 59 },
      { min_qty: 1000, max_qty: null, unit_price_inr: 57 },
    ],
  },
  {
    sku_code: "GI-SHEET-05",
    name: "Corrugated GI Roofing Sheet (0.50mm, 10ft)",
    synonyms: ["tin shed", "patra", "gi sheet", "chhat ka patra"],
    unit: "sheet",
    base_price_inr: 690,
    consignment_slabs: [
      { min_qty: 25, max_qty: 99, unit_price_inr: 665 },
      { min_qty: 100, max_qty: null, unit_price_inr: 640 },
    ],
  },
  {
    sku_code: "SS304-PIPE-2IN",
    name: "SS 304 Seamless Pipe 2 Inch (6m)",
    synonyms: ["ss pipe", "steel pipe 304", "2 inch pipe", "ss304"],
    unit: "piece",
    base_price_inr: 1450,
    consignment_slabs: [
      { min_qty: 20, max_qty: 49, unit_price_inr: 1390 },
      { min_qty: 50, max_qty: null, unit_price_inr: 1320 },
    ],
  },
  {
    sku_code: "PVC-PIPE-4IN",
    name: "UPVC Plumbing Pipe 4 Inch (6m, Sch 40)",
    synonyms: ["pvc pipe", "4 inch pipe", "pani ka pipe", "upvc pipe"],
    unit: "piece",
    base_price_inr: 540,
    consignment_slabs: [
      { min_qty: 30, max_qty: 99, unit_price_inr: 515 },
      { min_qty: 100, max_qty: null, unit_price_inr: 490 },
    ],
  },
];

async function seed() {
  const supabase = createAdminClient();

  // 1. Idempotently ensure demo Auth user
  const { data: usersList, error: listError } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listError) throw listError;

  let userId = usersList.users.find((u) => u.email === DEMO_EMAIL)?.id;

  if (!userId) {
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: "Rajesh Agrawal" },
    });
    if (createErr || !created.user) throw createErr ?? new Error("Failed to create demo user");
    userId = created.user.id;
    console.log("Created demo auth user:", DEMO_EMAIL);
  } else {
    console.log("Found existing demo auth user:", DEMO_EMAIL);
  }

  // 2. Idempotently ensure demo organization
  const { data: existingOrg, error: orgLookupErr } = await supabase
    .from("organizations")
    .select("id")
    .eq("owner_user_id", userId)
    .eq("name", ORG_NAME)
    .maybeSingle();
  if (orgLookupErr) throw orgLookupErr;

  let orgId = existingOrg?.id;

  if (!orgId) {
    const { data: insertedOrg, error: orgInsertErr } = await supabase
      .from("organizations")
      .insert({
        owner_user_id: userId,
        name: ORG_NAME,
        owner_name: "Rajesh Agrawal",
        owner_phone: "+919826011001",
        business_persona: "mid_20_50",
        base_pincode: "452001",
        base_city: "Indore",
        base_lat: 22.7196,
        base_lng: 75.8577,
        subscription_status: "TRIAL_ACTIVE",
        plan_tier: "trial",
        negotiation_regular_cap: 5,
        negotiation_new_cap: 10,
        negotiation_steps: 3,
        onboarding_completed: true,
      })
      .select("id")
      .single();
    if (orgInsertErr || !insertedOrg) throw orgInsertErr ?? new Error("Failed to create org");
    orgId = insertedOrg.id;
    console.log("Created organization:", ORG_NAME);
  } else {
    console.log("Found existing organization:", ORG_NAME);
  }

  // 3. Upsert 6 staff members (Owner + Admin + 4 Employees across pods)
  const staffRows = [
    {
      organization_id: orgId,
      user_id: userId,
      name: "Rajesh Agrawal",
      phone: "+919826011001",
      role: "owner",
      department_pod: "Management",
      notify_on_escalation: true,
      active: true,
    },
    {
      organization_id: orgId,
      user_id: null,
      name: "Sunita Agrawal",
      phone: "+919826011002",
      role: "admin",
      department_pod: "Operations",
      notify_on_escalation: true,
      active: true,
    },
    {
      organization_id: orgId,
      user_id: null,
      name: "Mahesh Verma",
      phone: "+919826011003",
      role: "employee",
      department_pod: "Sales",
      notify_on_escalation: true,
      active: true,
    },
    {
      organization_id: orgId,
      user_id: null,
      name: "Deepak Joshi",
      phone: "+919826011004",
      role: "employee",
      department_pod: "Sales",
      notify_on_escalation: true,
      active: true,
    },
    {
      organization_id: orgId,
      user_id: null,
      name: "Suresh Yadav",
      phone: "+919826011005",
      role: "employee",
      department_pod: "Dispatch",
      notify_on_escalation: true,
      active: true,
    },
    {
      organization_id: orgId,
      user_id: null,
      name: "Kavita Jain",
      phone: "+919826011006",
      role: "employee",
      department_pod: "Accounts",
      notify_on_escalation: false,
      active: true,
    },
  ];

  const { error: staffErr } = await supabase
    .from("staff_members")
    .upsert(staffRows, { onConflict: "organization_id,phone" });
  if (staffErr) throw staffErr;
  console.log("Upserted 6 staff_members.");

  // 4. Upsert 3 delivery radius slabs
  const radiusRows = [
    {
      organization_id: orgId,
      min_km: 0,
      max_km: 20,
      freight_fee_inr: 500,
      escalate_above_max: false,
    },
    {
      organization_id: orgId,
      min_km: 20,
      max_km: 60,
      freight_fee_inr: 1400,
      escalate_above_max: false,
    },
    {
      organization_id: orgId,
      min_km: 60,
      max_km: 120,
      freight_fee_inr: 2800,
      escalate_above_max: true,
    },
  ];

  const { error: radiusErr } = await supabase
    .from("delivery_radius_slabs")
    .upsert(radiusRows, { onConflict: "organization_id,min_km,max_km" });
  if (radiusErr) throw radiusErr;
  console.log("Upserted 3 delivery_radius_slabs.");

  // 5. Upsert 10 live catalog items
  const catalogRows = CATALOG_SEED.map((item) => ({
    organization_id: orgId,
    sku_code: item.sku_code,
    name: item.name,
    synonyms: item.synonyms,
    unit: item.unit,
    base_price_inr: item.base_price_inr,
    consignment_slabs: item.consignment_slabs,
    status: "live",
    approved_by: userId,
  }));

  const { error: catalogErr } = await supabase
    .from("catalog_items")
    .upsert(catalogRows, { onConflict: "organization_id,sku_code" });
  if (catalogErr) throw catalogErr;
  console.log("Upserted 10 live catalog_items.");

  // 6. Upsert 2 sample customers (1 Regular, 1 New)
  const customerRows = [
    {
      organization_id: orgId,
      phone: "+919826055101",
      name: "Ramesh Sharma",
      shop_name: "Sharma Traders",
      city: "Indore",
      pincode: "452010",
      is_registered_regular: true,
      source_channel: "direct",
      last_order_summary: "600 kg TMT 12mm + 100 bags OPC 53 Cement delivered 12 days ago",
      detected_language: "hinglish",
    },
    {
      organization_id: orgId,
      phone: "+919826055202",
      name: "Vikram Patel",
      shop_name: "Patel Infra",
      city: "Dewas",
      pincode: "455001",
      is_registered_regular: false,
      source_channel: "indiamart",
      last_order_summary: null,
      detected_language: "hinglish",
    },
  ];

  const { error: customerErr } = await supabase
    .from("customers")
    .upsert(customerRows, { onConflict: "organization_id,phone" });
  if (customerErr) throw customerErr;
  console.log("Upserted 2 customers.");

  console.log("Seed complete. Org ID:", orgId);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});