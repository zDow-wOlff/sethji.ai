import test from "node:test";
import assert from "node:assert/strict";
import { fallbackParseIntent } from "../../agents/intentParser";
import { generateProformaPdfBytes } from "../renderProformaPdf";
import type { Quote } from "../../../types/database";

test("fallbackParseIntent parses multi-SKU baskets and order_confirm intent", () => {
  const multi = fallbackParseIntent(
    "500 kg 12mm sariya aur 50 bag cement 455001 pe bhejna hai"
  );
  assert.equal(multi.intent, "quote_request");
  assert.equal(multi.deliveryPincode, "455001");
  assert.equal(multi.items.length, 2);
  assert.equal(multi.items[0].quantity, 500);
  assert.equal(multi.items[1].quantity, 50);

  const confirm = fallbackParseIntent("OK confirm book karo");
  assert.equal(confirm.intent, "order_confirm");
});

test("generateProformaPdfBytes produces a valid GST Proforma PDF binary", async () => {
  const quote: Quote = {
    id: "00000000-0000-0000-0000-000000000001",
    organization_id: "00000000-0000-0000-0000-000000000002",
    customer_id: "00000000-0000-0000-0000-000000000003",
    conversation_id: "00000000-0000-0000-0000-000000000004",
    quote_number: "SJ-20261218-AB12",
    line_items: [
      {
        sku_code: "TMT-12MM",
        name: "TMT Steel Bar 12mm (Fe-550D)",
        unit: "kg",
        hsn_code: "7214",
        quantity: 600,
        unit_price_inr: 52.5,
        line_subtotal_inr: 31500,
        discount_pct: 0,
        discount_inr: 0,
        taxable_inr: 31500,
        gst_rate_pct: 18,
        gst_inr: 5670,
      },
    ],
    subtotal_inr: 31500,
    discount_pct: 0,
    discount_inr: 0,
    freight_inr: 500,
    tax_type: "CGST_SGST",
    cgst_inr: 2880,
    sgst_inr: 2880,
    igst_inr: 0,
    total_inr: 37760,
    margin_protected_inr: 1575,
    status: "sent",
    valid_until: "2026-12-19T12:00:00Z",
    created_at: "2026-12-18T12:00:00Z",
  };

  const bytes = await generateProformaPdfBytes({
    organization: {
      name: "Shree Balaji Hardware & Steel",
      owner_phone: "+919826011001",
      base_city: "Indore",
      base_pincode: "452001",
      subscription_status: "TRIAL_ACTIVE",
    },
    customer: {
      name: "Ramesh Sharma",
      shop_name: "Sharma Traders",
      phone: "+919826055101",
      city: "Indore",
      pincode: "452010",
    },
    quote,
  });

  const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
  assert.equal(header, "%PDF-");
  assert.ok(bytes.length > 1000);
});
