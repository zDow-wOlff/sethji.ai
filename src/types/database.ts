import { z } from "zod";

// ---------------------------------------------------------------------------
// UNION TYPES & ZOD ENUMS
// ---------------------------------------------------------------------------

export const BusinessPersonaSchema = z.enum(["small", "mid_20_50", "large"]);
export type BusinessPersona = z.infer<typeof BusinessPersonaSchema>;

export const SubscriptionStatusSchema = z.enum([
  "TRIAL_ACTIVE",
  "GRACE_FAILOVER",
  "SUSPENDED",
  "ACTIVE_PAID",
]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatusSchema>;

export const StaffRoleSchema = z.enum(["owner", "admin", "employee"]);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const CatalogStatusSchema = z.enum(["draft_pending_approval", "live"]);
export type CatalogStatus = z.infer<typeof CatalogStatusSchema>;

export const ChatheadSchema = z.enum(["bagha", "nattu_kaka"]);
export type Chathead = z.infer<typeof ChatheadSchema>;

export const ConversationStatusSchema = z.enum(["open", "awaiting_owner", "closed"]);
export type ConversationStatus = z.infer<typeof ConversationStatusSchema>;

export const MessageSenderTypeSchema = z.enum([
  "customer",
  "bagha",
  "owner",
  "staff",
  "nattu_kaka",
  "system",
]);
export type MessageSenderType = z.infer<typeof MessageSenderTypeSchema>;

export const EscalationReasonSchema = z.enum([
  "discount_above_cap",
  "out_of_radius",
  "unlisted_sku",
  "credit_request",
  "low_rag_confidence",
]);
export type EscalationReason = z.infer<typeof EscalationReasonSchema>;

export const EscalationStatusSchema = z.enum([
  "pending",
  "approved",
  "countered",
  "rejected",
]);
export type EscalationStatus = z.infer<typeof EscalationStatusSchema>;

// ---------------------------------------------------------------------------
// STRUCTURED JSONB SCHEMAS
// ---------------------------------------------------------------------------

export const ConsignmentSlabSchema = z.object({
  min_qty: z.number().nonnegative(),
  max_qty: z.number().positive().nullable(),
  unit_price_inr: z.number().nonnegative(),
});
export type ConsignmentSlab = z.infer<typeof ConsignmentSlabSchema>;

export const FailoverRecipientSchema = z.object({
  name: z.string(),
  phone: z.string(),
  role: StaffRoleSchema,
  channel: z.enum(["whatsapp", "simulator"]),
  status: z.enum(["sent", "failed"]),
});
export type FailoverRecipient = z.infer<typeof FailoverRecipientSchema>;

export const JsonRecordSchema = z.record(z.string(), z.unknown());
export type JsonRecord = z.infer<typeof JsonRecordSchema>;

// ---------------------------------------------------------------------------
// TABLE SCHEMAS & INTERFACES
// ---------------------------------------------------------------------------

export const OrganizationSchema = z.object({
  id: z.string().uuid(),
  owner_user_id: z.string().uuid(),
  name: z.string().min(1),
  owner_name: z.string().min(1),
  owner_phone: z.string().min(8),
  business_persona: BusinessPersonaSchema,
  base_pincode: z.string().nullable(),
  base_city: z.string().nullable(),
  base_lat: z.number().nullable(),
  base_lng: z.number().nullable(),
  subscription_status: SubscriptionStatusSchema,
  trial_starts_at: z.string(),
  trial_ends_at: z.string(),
  grace_ends_at: z.string(),
  plan_tier: z.string(),
  negotiation_regular_cap: z.number().min(0).max(50),
  negotiation_new_cap: z.number().min(0).max(50),
  negotiation_steps: z.number().int().min(1).max(6),
  onboarding_completed: z.boolean(),
  monthly_reply_count: z.number().int().nonnegative().optional(),
  monthly_reply_limit: z.number().int().positive().optional(),
  billing_cycle_start: z.string().optional(),
  razorpay_plan_id: z.string().nullable().optional(),
  razorpay_subscription_id: z.string().nullable().optional(),
  overage_cap_inr: z.number().nonnegative().optional(),
  gst_percent: z.number().min(0).max(28).optional(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const StaffMemberSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  user_id: z.string().uuid().nullable(),
  name: z.string().min(1),
  phone: z.string().min(8),
  role: StaffRoleSchema,
  department_pod: z.string(),
  notify_on_escalation: z.boolean(),
  active: z.boolean(),
  last_inbound_at: z.string().nullable().optional(),
  created_at: z.string(),
});
export type StaffMember = z.infer<typeof StaffMemberSchema>;

export const DeliveryRadiusSlabSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  min_km: z.number().nonnegative(),
  max_km: z.number().positive(),
  freight_fee_inr: z.number().nonnegative(),
  escalate_above_max: z.boolean(),
  created_at: z.string(),
});
export type DeliveryRadiusSlab = z.infer<typeof DeliveryRadiusSlabSchema>;

export const CatalogItemSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  sku_code: z.string().min(1),
  name: z.string().min(1),
  synonyms: z.array(z.string()),
  unit: z.string().min(1),
  base_price_inr: z.number().nonnegative(),
  consignment_slabs: z.array(ConsignmentSlabSchema),
  status: CatalogStatusSchema,
  hsn_code: z.string().nullable().optional(),
  gst_rate_pct: z.number().optional(),
  embedding: z.array(z.number()).nullable(),
  source_file_url: z.string().nullable(),
  approved_by: z.string().uuid().nullable(),
  updated_at: z.string(),
});
export type CatalogItem = z.infer<typeof CatalogItemSchema>;

export const CustomerSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  phone: z.string().min(8),
  name: z.string().nullable(),
  shop_name: z.string().nullable(),
  city: z.string().nullable(),
  pincode: z.string().nullable(),
  is_registered_regular: z.boolean(),
  source_channel: z.string(),
  last_order_summary: z.string().nullable(),
  detected_language: z.string(),
  last_inbound_at: z.string().nullable().optional(),
  created_at: z.string(),
});
export type Customer = z.infer<typeof CustomerSchema>;

export const ConversationSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  customer_id: z.string().uuid().nullable(),
  chathead: ChatheadSchema,
  current_negotiation_step: z.number().int().nonnegative(),
  active_quote_context: JsonRecordSchema.nullable(),
  status: ConversationStatusSchema,
  updated_at: z.string(),
});
export type Conversation = z.infer<typeof ConversationSchema>;

export const MessageSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  conversation_id: z.string().uuid(),
  chathead: ChatheadSchema,
  sender_type: MessageSenderTypeSchema,
  sender_name: z.string().nullable(),
  sender_phone: z.string().nullable(),
  body: z.string(),
  metadata: JsonRecordSchema,
  created_at: z.string(),
});
export type Message = z.infer<typeof MessageSchema>;

export const EscalationSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  customer_id: z.string().uuid(),
  conversation_id: z.string().uuid(),
  reason: EscalationReasonSchema,
  requested_summary: JsonRecordSchema,
  status: EscalationStatusSchema,
  owner_decision_note: z.string().nullable(),
  counter_price_inr: z.number().nullable(),
  resolved_by: z.string().uuid().nullable(),
  created_at: z.string(),
  resolved_at: z.string().nullable(),
});
export type Escalation = z.infer<typeof EscalationSchema>;

export const FailoverNotificationSchema = z.object({
  id: z.string().uuid(),
  organization_id: z.string().uuid(),
  customer_phone: z.string(),
  message_body: z.string(),
  recipients: z.array(FailoverRecipientSchema),
  delivered_at: z.string(),
});
export type FailoverNotification = z.infer<typeof FailoverNotificationSchema>;

export interface HybridCatalogMatch {
  id: string;
  sku_code: string;
  name: string;
  synonyms: string[];
  unit: string;
  base_price_inr: number;
  consignment_slabs: ConsignmentSlab[];
  hsn_code?: string | null;
  gst_rate_pct?: number;
  trigram_score: number;
  vector_score: number;
  combined_score: number;
}

export type TaxType = "CGST_SGST" | "IGST";

export interface QuoteLineItem {
  sku_code: string;
  name: string;
  unit: string;
  hsn_code?: string | null;
  quantity: number;
  unit_price_inr: number;
  line_subtotal_inr: number;
  discount_pct: number;
  discount_inr: number;
  taxable_inr: number;
  gst_rate_pct: number;
  gst_inr: number;
}

export interface Quote {
  id: string;
  organization_id: string;
  customer_id: string | null;
  conversation_id: string | null;
  quote_number: string;
  line_items: QuoteLineItem[];
  subtotal_inr: number;
  discount_pct: number;
  discount_inr: number;
  freight_inr: number;
  tax_type: TaxType;
  cgst_inr: number;
  sgst_inr: number;
  igst_inr: number;
  total_inr: number;
  margin_protected_inr: number;
  status: "draft" | "sent" | "confirmed" | "expired" | "superseded";
  valid_until: string;
  created_at: string;
}

export interface PincodeCacheRow {
  pincode: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  source: string;
  updated_at: string;
}
