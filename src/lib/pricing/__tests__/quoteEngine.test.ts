import test from "node:test";
import assert from "node:assert/strict";
import {
  computeBasketQuote,
  computeDeterministicQuote,
  computeNegotiationLadder,
  haversineKm,
  selectConsignmentUnitRate,
  selectDeliverySlab,
} from "../quoteEngine";
import { lookupPincode } from "../pincodeGeocoder";

test("computeNegotiationLadder handles steps === 1 without division by zero", () => {
  assert.deepEqual(computeNegotiationLadder(5, 1), [0]);
  assert.deepEqual(computeNegotiationLadder(10, 1), [0]);
});

test("computeNegotiationLadder produces exact 3-step ladders for 5% and 10% caps", () => {
  assert.deepEqual(computeNegotiationLadder(5, 3), [0, 2.5, 5]);
  assert.deepEqual(computeNegotiationLadder(10, 3), [0, 5, 10]);
});

test("selectConsignmentUnitRate chooses exact slab across boundaries", () => {
  const slabs = [
    { min_qty: 100, max_qty: 499, unit_price_inr: 54 },
    { min_qty: 500, max_qty: 1999, unit_price_inr: 52.5 },
    { min_qty: 2000, max_qty: null, unit_price_inr: 51 },
  ];

  assert.equal(selectConsignmentUnitRate(56, slabs, 50).unitPriceInr, 56);
  assert.equal(selectConsignmentUnitRate(56, slabs, 100).unitPriceInr, 54);
  assert.equal(selectConsignmentUnitRate(56, slabs, 600).unitPriceInr, 52.5);
  assert.equal(selectConsignmentUnitRate(56, slabs, 2500).unitPriceInr, 51);
});

test("Haversine Indore to Dewas fits within 20-60km slab and Mumbai triggers out_of_radius", () => {
  const indore = lookupPincode("452001")!;
  const dewas = lookupPincode("455001")!;
  const mumbai = lookupPincode("400001")!;

  const kmDewas = haversineKm(indore.lat, indore.lng, dewas.lat, dewas.lng);
  assert.ok(kmDewas > 20 && kmDewas < 60, `Expected 20-60km, got ${kmDewas}`);

  const kmMumbai = haversineKm(indore.lat, indore.lng, mumbai.lat, mumbai.lng);
  assert.ok(kmMumbai > 400, `Expected >400km, got ${kmMumbai}`);

  const radiusSlabs = [
    { min_km: 0, max_km: 20, freight_fee_inr: 500, escalate_above_max: false },
    { min_km: 20, max_km: 60, freight_fee_inr: 1400, escalate_above_max: false },
    { min_km: 60, max_km: 120, freight_fee_inr: 2800, escalate_above_max: true },
  ];

  const dewasSlab = selectDeliverySlab(kmDewas, radiusSlabs);
  assert.equal(dewasSlab.freightFeeInr, 1400);
  assert.equal(dewasSlab.outOfRadius, false);

  const mumbaiSlab = selectDeliverySlab(kmMumbai, radiusSlabs);
  assert.equal(mumbaiSlab.outOfRadius, true);
});

test("computeDeterministicQuote calculates exact GST, discount, freight, and escalations", () => {
  const radiusSlabs = [
    { min_km: 0, max_km: 20, freight_fee_inr: 500, escalate_above_max: false },
    { min_km: 20, max_km: 60, freight_fee_inr: 1400, escalate_above_max: false },
    { min_km: 60, max_km: 120, freight_fee_inr: 2800, escalate_above_max: true },
  ];

  const quote = computeDeterministicQuote({
    skuCode: "TMT-12MM",
    itemName: "TMT Steel Bar 12mm (Fe-550D)",
    unit: "kg",
    quantity: 600,
    basePriceInr: 56,
    consignmentSlabs: [
      { min_qty: 100, max_qty: 499, unit_price_inr: 54 },
      { min_qty: 500, max_qty: 1999, unit_price_inr: 52.5 },
      { min_qty: 2000, max_qty: null, unit_price_inr: 51 },
    ],
    isRegisteredRegular: true,
    regularCapPct: 5,
    newCustomerCapPct: 10,
    negotiationSteps: 3,
    currentNegotiationStep: 1,
    orgBaseLat: 22.7196,
    orgBaseLng: 75.8577,
    orgBaseState: "MP",
    deliveryPincode: "452010",
    radiusSlabs,
    gstPercent: 18,
  });

  // 600 * 52.5 = 31500; 2.5% discount = 787.5; discounted = 30712.5; + 500 freight = 31212.5; 18% GST = 5618.25; total = 36830.75
  assert.equal(quote.unitPriceInr, 52.5);
  assert.equal(quote.appliedDiscountPct, 2.5);
  assert.equal(quote.discountAmountInr, 787.5);
  assert.equal(quote.marginProtectedInr, 787.5); // 5% cap - 2.5% applied = 2.5% saved
  assert.equal(quote.freightFeeInr, 500);
  assert.equal(quote.taxType, "CGST_SGST");
  assert.equal(quote.cgstInr, 2809.13);
  assert.equal(quote.sgstInr, 2809.12);
  assert.equal(quote.igstInr, 0);
  assert.equal(quote.gstAmountInr, 5618.25);
  assert.equal(quote.grandTotalInr, 36830.75);
  assert.equal(quote.escalationRequired, false);

  // Above-cap discount triggers escalation
  const escalated = computeDeterministicQuote({
    skuCode: "TMT-12MM",
    itemName: "TMT Steel Bar 12mm (Fe-550D)",
    unit: "kg",
    quantity: 600,
    basePriceInr: 56,
    consignmentSlabs: [],
    isRegisteredRegular: true,
    regularCapPct: 5,
    newCustomerCapPct: 10,
    negotiationSteps: 3,
    currentNegotiationStep: 0,
    requestedDiscountPct: 8,
    orgBaseLat: 22.7196,
    orgBaseLng: 75.8577,
    deliveryPincode: "452010",
    radiusSlabs,
  });
  assert.equal(escalated.escalationRequired, true);
  assert.equal(escalated.escalationReason, "discount_above_cap");
});

test("computeBasketQuote handles multi-SKU mixed GST (18% + 28%), single freight, CGST/SGST vs IGST, and marginProtectedInr", () => {
  const radiusSlabs = [
    { min_km: 0, max_km: 20, freight_fee_inr: 500, escalate_above_max: false },
    { min_km: 20, max_km: 60, freight_fee_inr: 1400, escalate_above_max: false },
    { min_km: 60, max_km: 120, freight_fee_inr: 2800, escalate_above_max: true },
  ];

  // Intra-state Indore (MP) -> Dewas (MP)
  const intra = computeBasketQuote({
    items: [
      {
        skuCode: "TMT-12MM",
        itemName: "TMT Steel Bar 12mm",
        unit: "kg",
        hsnCode: "7214",
        quantity: 100,
        basePriceInr: 56,
        consignmentSlabs: [{ min_qty: 100, max_qty: null, unit_price_inr: 54 }],
        gstRatePct: 18,
      },
      {
        skuCode: "CEM-OPC53",
        itemName: "OPC 53 Cement",
        unit: "bag",
        hsnCode: "2523",
        quantity: 10,
        basePriceInr: 400,
        consignmentSlabs: [],
        gstRatePct: 28,
      },
    ],
    isRegisteredRegular: false, // 10% cap, step 0 -> 0% applied
    regularCapPct: 5,
    newCustomerCapPct: 10,
    negotiationSteps: 3,
    currentNegotiationStep: 0,
    orgBaseLat: 22.7196,
    orgBaseLng: 75.8577,
    orgBasePincode: "452001",
    deliveryPincode: "455001",
    radiusSlabs,
  });

  // Item1: 100 * 54 = 5400, GST 18% = 972
  // Item2: 10 * 400 = 4000, GST 28% = 1120
  // Subtotal = 9400, single freight = 1400 @ highest rate 28% = 392
  // Total GST = 972 + 1120 + 392 = 2484 -> CGST 1242 + SGST 1242
  // Margin protected = 10% of 9400 = 940
  assert.equal(intra.subtotalInr, 9400);
  assert.equal(intra.freightFeeInr, 1400);
  assert.equal(intra.freightGstRatePct, 28);
  assert.equal(intra.freightGstInr, 392);
  assert.equal(intra.taxType, "CGST_SGST");
  assert.equal(intra.cgstInr, 1242);
  assert.equal(intra.sgstInr, 1242);
  assert.equal(intra.igstInr, 0);
  assert.equal(intra.totalGstInr, 2484);
  assert.equal(intra.grandTotalInr, 9400 + 1400 + 2484);
  assert.equal(intra.marginProtectedInr, 940);

  // Inter-state Indore (MP) -> Mumbai (MH)
  const inter = computeBasketQuote({
    items: [
      {
        skuCode: "TMT-12MM",
        itemName: "TMT Steel Bar 12mm",
        unit: "kg",
        quantity: 100,
        basePriceInr: 56,
        consignmentSlabs: [],
        gstRatePct: 18,
      },
    ],
    isRegisteredRegular: true,
    regularCapPct: 5,
    newCustomerCapPct: 10,
    negotiationSteps: 3,
    currentNegotiationStep: 0,
    orgBaseLat: 22.7196,
    orgBaseLng: 75.8577,
    orgBasePincode: "452001",
    deliveryPincode: "400001",
    radiusSlabs,
  });

  assert.equal(inter.taxType, "IGST");
  assert.equal(inter.cgstInr, 0);
  assert.equal(inter.sgstInr, 0);
  assert.ok(inter.igstInr > 0);
  assert.equal(inter.escalationRequired, true);
  assert.equal(inter.escalationReason, "out_of_radius");
});
