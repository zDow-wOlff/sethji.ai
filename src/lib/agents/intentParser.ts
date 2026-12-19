import { z } from "zod";

export const ParsedLineItemSchema = z.object({
  query: z.string().min(1),
  quantity: z.number().positive().nullable().default(null),
});

export const BaghaIntentSchema = z.object({
  detectedLanguage: z
    .enum([
      "hindi_devanagari",
      "hinglish",
      "english",
      "gujarati",
      "marathi",
      "other",
    ])
    .default("hinglish"),
  intent: z
    .enum([
      "greeting",
      "quote_request",
      "negotiate",
      "credit_request",
      "order_confirm",
      "general_question",
    ])
    .default("quote_request"),
  items: z.array(ParsedLineItemSchema).default([]),
  itemQuery: z.string().nullable().default(null),
  quantity: z.number().positive().nullable().default(null),
  deliveryPincode: z.string().nullable().default(null),
  requestedDiscountPct: z.number().min(0).max(100).nullable().default(null),
  customerName: z.string().nullable().default(null),
  shopName: z.string().nullable().default(null),
  isCreditRequest: z.boolean().default(false),
});

export type BaghaIntent = z.infer<typeof BaghaIntentSchema>;

function extractQtyAndQuery(clause: string): {
  query: string;
  quantity: number | null;
} {
  const withoutPctOrPin = clause
    .replace(/\d+(?:\.\d+)?\s*%/g, " ")
    .replace(/\b[1-9]\d{5}\b/g, " ");
  const unitQtyMatch = withoutPctOrPin.match(
    /\b(\d{1,6})\s*(?:kg|kilo|bag|bags|bori|piece|pieces|pcs|sheet|sheets|ton|tons)\b/i
  );
  const bareQtyMatch = withoutPctOrPin.match(/\b(\d{1,6})\b/);
  const quantity = unitQtyMatch
    ? Number(unitQtyMatch[1])
    : bareQtyMatch
    ? Number(bareQtyMatch[1])
    : null;
  const cleanedQuery = withoutPctOrPin
    .replace(
      /\b(kg|kilo|bag|bags|bori|piece|pieces|pcs|sheet|sheets|ton|tons)\b/gi,
      " "
    )
    .replace(/\b\d{1,6}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return {
    query: cleanedQuery || clause.trim(),
    quantity,
  };
}

export function fallbackParseIntent(text: string): BaghaIntent {
  const lower = text.toLowerCase();
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasGujarati = /[\u0A80-\u0AFF]/.test(text);

  const detectedLanguage: BaghaIntent["detectedLanguage"] = hasGujarati
    ? "gujarati"
    : hasDevanagari
    ? "hindi_devanagari"
    : /\b(bhai|ji|sariya|bori|chahiye|kitna|rate|bhejo|discount|udhaar|namaste|karo|pakka)\b/i.test(
        lower
      )
    ? "hinglish"
    : "english";

  const isCreditRequest =
    /\b(udhaar|udhar|credit|30 days|45 days|khata|baaki)\b/i.test(lower);
  const isConfirm =
    /\b(confirm|book|lock order|order lock|pakka|ok dispatch|book karo|confirm dispatch|finalize)\b/i.test(
      lower
    ) && !/\b(discount|rate|kitna|\?)\b/i.test(lower);

  const pctMatch = text.match(/(\d+(?:\.\d+)?)\s*%/);
  const requestedDiscountPct = pctMatch ? Number(pctMatch[1]) : null;
  const pincodeMatch = text.match(/\b([1-9]\d{5})\b/);
  const deliveryPincode = pincodeMatch ? pincodeMatch[1] : null;

  const isNegotiate =
    requestedDiscountPct !== null ||
    /\b(discount|kam karo|less|rate kam|best price|margin|thoda aur)\b/i.test(
      lower
    );

  const rawClauses = text
    .split(/,|\+|\band\b|\baur\b/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);

  const parsedItems =
    rawClauses.length > 1
      ? rawClauses
          .map(extractQtyAndQuery)
          .filter((item) => item.query.length >= 2)
      : [extractQtyAndQuery(text)];

  const first = parsedItems[0] ?? { query: text, quantity: null };

  return {
    detectedLanguage,
    intent: isCreditRequest
      ? "credit_request"
      : isConfirm
      ? "order_confirm"
      : isNegotiate
      ? "negotiate"
      : first.quantity || lower.length > 14
      ? "quote_request"
      : "greeting",
    items: parsedItems,
    itemQuery: first.query,
    quantity: first.quantity,
    deliveryPincode,
    requestedDiscountPct,
    customerName: null,
    shopName: null,
    isCreditRequest,
  };
}
