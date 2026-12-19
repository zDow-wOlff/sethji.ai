import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { Organization, Quote, QuoteLineItem } from "@/types/database";

function asciiSafe(text: string): string {
  return text.replace(/₹/g, "Rs.").replace(/[^\x20-\x7E]/g, " ");
}

function fmtInr(n: number): string {
  return `Rs. ${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function generateProformaPdfBytes(params: {
  organization: Pick<
    Organization,
    "name" | "owner_phone" | "base_city" | "base_pincode" | "subscription_status"
  >;
  customer: {
    name?: string | null;
    shop_name?: string | null;
    phone: string;
    city?: string | null;
    pincode?: string | null;
  } | null;
  quote: Quote;
}): Promise<Uint8Array> {
  const { organization, customer, quote } = params;
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const emerald = rgb(0.02, 0.45, 0.32);
  const slate900 = rgb(0.06, 0.09, 0.16);
  const slate600 = rgb(0.28, 0.33, 0.41);
  const border = rgb(0.85, 0.87, 0.9);
  const lightBg = rgb(0.96, 0.97, 0.98);

  let y = 795;
  const left = 42;
  const right = 553;

  // Header Banner
  page.drawRectangle({
    x: left,
    y: y - 54,
    width: right - left,
    height: 62,
    color: emerald,
  });

  page.drawText(asciiSafe(organization.name.toUpperCase()), {
    x: left + 14,
    y: y - 20,
    size: 14,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText(
    asciiSafe(
      `${organization.base_city ?? ""} ${organization.base_pincode ?? ""} | Tel: ${organization.owner_phone}`
    ),
    {
      x: left + 14,
      y: y - 38,
      size: 9,
      font,
      color: rgb(0.86, 0.97, 0.92),
    }
  );
  page.drawText("GST PROFORMA QUOTATION", {
    x: right - 178,
    y: y - 20,
    size: 11,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText(asciiSafe(`#${quote.quote_number}`), {
    x: right - 178,
    y: y - 38,
    size: 9,
    font,
    color: rgb(0.86, 0.97, 0.92),
  });

  y -= 82;

  // Meta + Buyer Box
  page.drawText("BILL / SHIP TO:", {
    x: left,
    y,
    size: 8.5,
    font: bold,
    color: slate600,
  });
  page.drawText("QUOTE DETAILS:", {
    x: 340,
    y,
    size: 8.5,
    font: bold,
    color: slate600,
  });

  y -= 15;
  const buyerLine1 =
    customer?.shop_name || customer?.name || customer?.phone || "Walk-in Buyer";
  page.drawText(asciiSafe(buyerLine1), {
    x: left,
    y,
    size: 11,
    font: bold,
    color: slate900,
  });
  page.drawText(
    asciiSafe(`Status: ${quote.status.toUpperCase()}`),
    { x: 340, y, size: 9.5, font: bold, color: emerald }
  );

  y -= 14;
  page.drawText(
    asciiSafe(
      `${customer?.name ? `${customer.name} | ` : ""}${customer?.phone ?? ""}`
    ),
    { x: left, y, size: 9, font, color: slate600 }
  );
  page.drawText(
    asciiSafe(
      `Issued: ${new Date(quote.created_at).toISOString().slice(0, 16).replace("T", " ")} UTC`
    ),
    { x: 340, y, size: 8.5, font, color: slate600 }
  );

  y -= 13;
  page.drawText(
    asciiSafe(
      `Delivery: ${customer?.city ?? ""} ${customer?.pincode ?? "N/A"}`
    ),
    { x: left, y, size: 9, font, color: slate600 }
  );
  page.drawText(
    asciiSafe(
      `Valid Until: ${new Date(quote.valid_until).toISOString().slice(0, 16).replace("T", " ")} UTC`
    ),
    { x: 340, y, size: 8.5, font, color: slate600 }
  );

  y -= 26;

  // Table Header
  page.drawRectangle({
    x: left,
    y: y - 6,
    width: right - left,
    height: 22,
    color: lightBg,
    borderColor: border,
    borderWidth: 0.8,
  });

  const cols = {
    idx: left + 6,
    sku: left + 26,
    name: left + 106,
    hsn: left + 265,
    qty: left + 312,
    rate: left + 365,
    gst: left + 435,
    amt: left + 475,
  };

  page.drawText("#", { x: cols.idx, y: y + 1, size: 8.5, font: bold, color: slate600 });
  page.drawText("SKU", { x: cols.sku, y: y + 1, size: 8.5, font: bold, color: slate600 });
  page.drawText("ITEM DESCRIPTION", { x: cols.name, y: y + 1, size: 8.5, font: bold, color: slate600 });
  page.drawText("HSN", { x: cols.hsn, y: y + 1, size: 8.5, font: bold, color: slate600 });
  page.drawText("QTY", { x: cols.qty, y: y + 1, size: 8.5, font: bold, color: slate600 });
  page.drawText("RATE", { x: cols.rate, y: y + 1, size: 8.5, font: bold, color: slate600 });
  page.drawText("GST", { x: cols.gst, y: y + 1, size: 8.5, font: bold, color: slate600 });
  page.drawText("TAXABLE", { x: cols.amt, y: y + 1, size: 8.5, font: bold, color: slate600 });

  y -= 22;

  const lineItems = (quote.line_items ?? []) as QuoteLineItem[];
  lineItems.forEach((item, index) => {
    if (y < 160) return;
    page.drawText(String(index + 1), { x: cols.idx, y, size: 8.5, font, color: slate900 });
    page.drawText(asciiSafe(item.sku_code.slice(0, 14)), {
      x: cols.sku,
      y,
      size: 8.5,
      font: bold,
      color: slate900,
    });
    page.drawText(asciiSafe(item.name.slice(0, 28)), {
      x: cols.name,
      y,
      size: 8.5,
      font,
      color: slate900,
    });
    page.drawText(asciiSafe(item.hsn_code || "—"), {
      x: cols.hsn,
      y,
      size: 8.5,
      font,
      color: slate600,
    });
    page.drawText(asciiSafe(`${item.quantity} ${item.unit}`), {
      x: cols.qty,
      y,
      size: 8.5,
      font,
      color: slate900,
    });
    page.drawText(asciiSafe(fmtInr(item.unit_price_inr)), {
      x: cols.rate,
      y,
      size: 8.5,
      font,
      color: slate900,
    });
    page.drawText(`${item.gst_rate_pct}%`, {
      x: cols.gst,
      y,
      size: 8.5,
      font,
      color: slate600,
    });
    page.drawText(asciiSafe(fmtInr(item.taxable_inr)), {
      x: cols.amt,
      y,
      size: 8.5,
      font: bold,
      color: slate900,
    });

    y -= 18;
    page.drawLine({
      start: { x: left, y: y + 12 },
      end: { x: right, y: y + 12 },
      thickness: 0.4,
      color: border,
    });
  });

  y -= 14;

  // Totals Summary Box
  const summaryLeft = 330;
  const rows: Array<[string, string, boolean?]> = [
    ["Items Subtotal:", fmtInr(Number(quote.subtotal_inr))],
  ];
  if (Number(quote.discount_inr) > 0) {
    rows.push([
      `Discount (${quote.discount_pct}%):`,
      `- ${fmtInr(Number(quote.discount_inr))}`,
    ]);
  }
  rows.push(["Truck Freight:", fmtInr(Number(quote.freight_inr))]);

  if (quote.tax_type === "IGST") {
    rows.push(["IGST:", fmtInr(Number(quote.igst_inr))]);
  } else {
    rows.push(["CGST:", fmtInr(Number(quote.cgst_inr))]);
    rows.push(["SGST:", fmtInr(Number(quote.sgst_inr))]);
  }
  rows.push(["GRAND TOTAL (INR):", fmtInr(Number(quote.total_inr)), true]);

  for (const [label, val, isTotal] of rows) {
    if (isTotal) {
      page.drawRectangle({
        x: summaryLeft - 6,
        y: y - 5,
        width: right - summaryLeft + 6,
        height: 22,
        color: emerald,
      });
      page.drawText(asciiSafe(label), {
        x: summaryLeft,
        y: y + 2,
        size: 10,
        font: bold,
        color: rgb(1, 1, 1),
      });
      page.drawText(asciiSafe(val), {
        x: right - 105,
        y: y + 2,
        size: 10,
        font: bold,
        color: rgb(1, 1, 1),
      });
      y -= 26;
    } else {
      page.drawText(asciiSafe(label), {
        x: summaryLeft,
        y,
        size: 9,
        font,
        color: slate600,
      });
      page.drawText(asciiSafe(val), {
        x: right - 105,
        y,
        size: 9,
        font: bold,
        color: slate900,
      });
      y -= 16;
    }
  }

  // Footer
  const footerText =
    organization.subscription_status === "TRIAL_ACTIVE"
      ? "Powered by seth.ji (sethji.ai) — Automated GST Proforma Quotation"
      : `${organization.name} — Computer Generated Proforma Quotation`;
  page.drawText(asciiSafe(footerText), {
    x: left,
    y: 40,
    size: 8,
    font,
    color: slate600,
  });

  return await pdf.save();
}
