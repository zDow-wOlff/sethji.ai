import {
  lookupPincode,
  normalizeStateCode,
  type PincodeGeoPoint,
} from "@/lib/pricing/pincodeGeocoder";
import type {
  ConsignmentSlab,
  DeliveryRadiusSlab,
  EscalationReason,
  QuoteLineItem,
  TaxType,
} from "@/types/database";

export function roundInr(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Great-circle Haversine distance in kilometers, rounded to 1 decimal place.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Builds deterministic step-negotiation discount ladder in % starting from 0%.
 * Handles steps === 1 safely without division by zero (returns [0]).
 */
export function computeNegotiationLadder(
  maxCapPct: number,
  steps: number
): number[] {
  const safeCap = Math.max(0, Math.min(50, maxCapPct));
  const safeSteps = Math.max(1, Math.min(6, Math.floor(steps)));

  if (safeSteps === 1) {
    return [0];
  }

  const ladder: number[] = [];
  for (let i = 0; i < safeSteps; i++) {
    const pct = (safeCap * i) / (safeSteps - 1);
    ladder.push(roundInr(pct));
  }
  return ladder;
}

export function selectConsignmentUnitRate(
  basePriceInr: number,
  slabs: ConsignmentSlab[],
  quantity: number
): { unitPriceInr: number; appliedSlab: ConsignmentSlab | null } {
  const sorted = [...slabs].sort((a, b) => a.min_qty - b.min_qty);
  for (const slab of sorted) {
    const meetsMin = quantity >= slab.min_qty;
    const meetsMax = slab.max_qty === null || quantity <= slab.max_qty;
    if (meetsMin && meetsMax) {
      return {
        unitPriceInr: roundInr(slab.unit_price_inr),
        appliedSlab: slab,
      };
    }
  }

  return {
    unitPriceInr: roundInr(basePriceInr),
    appliedSlab: null,
  };
}

export function selectDeliverySlab(
  distanceKm: number,
  slabs: Pick<
    DeliveryRadiusSlab,
    "min_km" | "max_km" | "freight_fee_inr" | "escalate_above_max"
  >[]
): {
  matchedSlab: Pick<
    DeliveryRadiusSlab,
    "min_km" | "max_km" | "freight_fee_inr" | "escalate_above_max"
  > | null;
  freightFeeInr: number;
  outOfRadius: boolean;
} {
  if (slabs.length === 0) {
    return { matchedSlab: null, freightFeeInr: 0, outOfRadius: false };
  }

  const sorted = [...slabs].sort((a, b) => a.min_km - b.min_km);

  for (const slab of sorted) {
    if (distanceKm >= slab.min_km && distanceKm <= slab.max_km) {
      return {
        matchedSlab: slab,
        freightFeeInr: roundInr(slab.freight_fee_inr),
        outOfRadius: false,
      };
    }
  }

  const highestSlab = sorted[sorted.length - 1];
  if (distanceKm > highestSlab.max_km) {
    return {
      matchedSlab: highestSlab,
      freightFeeInr: roundInr(highestSlab.freight_fee_inr),
      outOfRadius: highestSlab.escalate_above_max,
    };
  }

  const lowestSlab = sorted[0];
  return {
    matchedSlab: lowestSlab,
    freightFeeInr: roundInr(lowestSlab.freight_fee_inr),
    outOfRadius: false,
  };
}

export interface BasketItemInput {
  skuCode: string;
  itemName: string;
  unit: string;
  hsnCode?: string | null;
  quantity: number;
  basePriceInr: number;
  consignmentSlabs: ConsignmentSlab[];
  gstRatePct?: number;
}

export interface BasketQuoteInput {
  items: BasketItemInput[];
  isRegisteredRegular: boolean;
  regularCapPct: number;
  newCustomerCapPct: number;
  negotiationSteps: number;
  currentNegotiationStep: number;
  requestedDiscountPct?: number | null;
  creditRequested?: boolean;
  orgBaseLat: number | null;
  orgBaseLng: number | null;
  orgBasePincode?: string | null;
  orgBaseState?: string | null;
  deliveryPincode: string | null;
  resolvedDeliveryGeo?: PincodeGeoPoint | null;
  radiusSlabs: Pick<
    DeliveryRadiusSlab,
    "min_km" | "max_km" | "freight_fee_inr" | "escalate_above_max"
  >[];
  defaultGstPercent?: number;
}

export interface BasketQuoteResult {
  lineItems: QuoteLineItem[];
  subtotalInr: number;
  customerTier: "regular" | "new_welcome";
  maxAllowedDiscountPct: number;
  negotiationLadderPct: number[];
  appliedStepIndex: number;
  appliedDiscountPct: number;
  discountAmountInr: number;
  discountedSubtotalInr: number;
  marginProtectedInr: number;
  distanceKm: number | null;
  deliveryCity: string | null;
  deliveryState: string | null;
  freightFeeInr: number;
  freightGstRatePct: number;
  freightGstInr: number;
  taxType: TaxType;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalGstInr: number;
  grandTotalInr: number;
  escalationRequired: boolean;
  escalationReason: EscalationReason | null;
  escalationDetail: string | null;
}

function normalizeGstSlab(rate: number | undefined, fallback: number): number {
  const candidate = rate ?? fallback;
  return [0, 5, 12, 18, 28].includes(candidate) ? candidate : 18;
}

/**
 * Multi-item deterministic B2B quote engine:
 * - Per-SKU consignment slabs & GST rate (0/5/12/18/28%)
 * - Single combined truck freight across the entire basket
 * - Automatic CGST+SGST (intra-state) vs IGST (inter-state) split
 * - Margin protected calculation vs max cap concession
 */
export function computeBasketQuote(
  input: BasketQuoteInput
): BasketQuoteResult {
  const defaultGst = normalizeGstSlab(input.defaultGstPercent, 18);
  const customerTier = input.isRegisteredRegular ? "regular" : "new_welcome";
  const maxAllowedDiscountPct = input.isRegisteredRegular
    ? input.regularCapPct
    : input.newCustomerCapPct;

  const negotiationLadderPct = computeNegotiationLadder(
    maxAllowedDiscountPct,
    input.negotiationSteps
  );
  const clampedStep = Math.max(
    0,
    Math.min(negotiationLadderPct.length - 1, input.currentNegotiationStep)
  );
  const stepDiscountPct = negotiationLadderPct[clampedStep] ?? 0;

  let escalationRequired = false;
  let escalationReason: EscalationReason | null = null;
  let escalationDetail: string | null = null;

  const requestedPct = input.requestedDiscountPct ?? null;
  let appliedDiscountPct = stepDiscountPct;

  if (input.creditRequested) {
    escalationRequired = true;
    escalationReason = "credit_request";
    escalationDetail = "Buyer requested credit (udhaar) terms.";
  } else if (requestedPct !== null && requestedPct > maxAllowedDiscountPct) {
    escalationRequired = true;
    escalationReason = "discount_above_cap";
    escalationDetail = `Requested ${requestedPct}% discount exceeds autonomous ${maxAllowedDiscountPct}% cap (${customerTier}).`;
  } else if (requestedPct !== null && requestedPct >= 0) {
    const matchingStep = negotiationLadderPct.find((s) => s >= requestedPct);
    appliedDiscountPct =
      matchingStep !== undefined
        ? Math.min(matchingStep, requestedPct)
        : Math.min(requestedPct, maxAllowedDiscountPct);
  }

  let subtotalInr = 0;
  let discountAmountInr = 0;
  let discountedSubtotalInr = 0;
  let itemsGstInr = 0;
  let highestItemGstRate = 0;

  const lineItems: QuoteLineItem[] = input.items.map((item) => {
    const qty = Math.max(1, item.quantity);
    const { unitPriceInr } = selectConsignmentUnitRate(
      item.basePriceInr,
      item.consignmentSlabs,
      qty
    );
    const lineSubtotalInr = roundInr(unitPriceInr * qty);
    const lineDiscountInr = roundInr(
      (lineSubtotalInr * appliedDiscountPct) / 100
    );
    const taxableInr = roundInr(lineSubtotalInr - lineDiscountInr);
    const gstRatePct = normalizeGstSlab(item.gstRatePct, defaultGst);
    const lineGstInr = roundInr((taxableInr * gstRatePct) / 100);

    subtotalInr = roundInr(subtotalInr + lineSubtotalInr);
    discountAmountInr = roundInr(discountAmountInr + lineDiscountInr);
    discountedSubtotalInr = roundInr(discountedSubtotalInr + taxableInr);
    itemsGstInr = roundInr(itemsGstInr + lineGstInr);
    if (gstRatePct > highestItemGstRate) {
      highestItemGstRate = gstRatePct;
    }

    return {
      sku_code: item.skuCode,
      name: item.itemName,
      unit: item.unit,
      hsn_code: item.hsnCode ?? null,
      quantity: qty,
      unit_price_inr: unitPriceInr,
      line_subtotal_inr: lineSubtotalInr,
      discount_pct: appliedDiscountPct,
      discount_inr: lineDiscountInr,
      taxable_inr: taxableInr,
      gst_rate_pct: gstRatePct,
      gst_inr: lineGstInr,
    };
  });

  // Margin protected = savings preserved by not giving maxAllowedDiscountPct upfront
  const marginProtectedInr = roundInr(
    (subtotalInr * Math.max(0, maxAllowedDiscountPct - appliedDiscountPct)) / 100
  );

  // Single combined truck freight calculation across basket
  let distanceKm: number | null = null;
  let deliveryCity: string | null = null;
  let deliveryState: string | null = null;
  let freightFeeInr = 0;

  const destGeo =
    input.resolvedDeliveryGeo ??
    (input.deliveryPincode ? lookupPincode(input.deliveryPincode) : null);

  if (input.deliveryPincode) {
    if (!destGeo) {
      if (!escalationRequired) {
        escalationRequired = true;
        escalationReason = "out_of_radius";
        escalationDetail = `Delivery pincode ${input.deliveryPincode} could not be geocoded deterministically.`;
      }
    } else {
      deliveryCity = `${destGeo.city}, ${destGeo.state}`;
      deliveryState = normalizeStateCode(destGeo.state);
      if (input.orgBaseLat !== null && input.orgBaseLng !== null) {
        distanceKm = haversineKm(
          input.orgBaseLat,
          input.orgBaseLng,
          destGeo.lat,
          destGeo.lng
        );
        const radiusResult = selectDeliverySlab(distanceKm, input.radiusSlabs);
        freightFeeInr = radiusResult.freightFeeInr;
        if (radiusResult.outOfRadius && !escalationRequired) {
          escalationRequired = true;
          escalationReason = "out_of_radius";
          escalationDetail = `Distance ${distanceKm} km to ${destGeo.city} (${input.deliveryPincode}) exceeds max delivery slab.`;
        }
      }
    }
  }

  // Ancillary freight GST uses highest supply GST rate in the basket
  const freightGstRatePct = lineItems.length > 0 ? highestItemGstRate : defaultGst;
  const freightGstInr = roundInr((freightFeeInr * freightGstRatePct) / 100);
  const totalGstInr = roundInr(itemsGstInr + freightGstInr);

  const originState =
    normalizeStateCode(input.orgBaseState) ||
    normalizeStateCode(
      input.orgBasePincode ? lookupPincode(input.orgBasePincode)?.state : null
    );

  const isInterState =
    Boolean(originState) &&
    Boolean(deliveryState) &&
    originState !== deliveryState;

  const taxType: TaxType = isInterState ? "IGST" : "CGST_SGST";
  const cgstInr = isInterState ? 0 : roundInr(totalGstInr / 2);
  const sgstInr = isInterState ? 0 : roundInr(totalGstInr - cgstInr);
  const igstInr = isInterState ? totalGstInr : 0;

  const grandTotalInr = roundInr(
    discountedSubtotalInr + freightFeeInr + totalGstInr
  );

  return {
    lineItems,
    subtotalInr,
    customerTier,
    maxAllowedDiscountPct,
    negotiationLadderPct,
    appliedStepIndex: clampedStep,
    appliedDiscountPct,
    discountAmountInr,
    discountedSubtotalInr,
    marginProtectedInr,
    distanceKm,
    deliveryCity,
    deliveryState,
    freightFeeInr,
    freightGstRatePct,
    freightGstInr,
    taxType,
    cgstInr,
    sgstInr,
    igstInr,
    totalGstInr,
    grandTotalInr,
    escalationRequired,
    escalationReason,
    escalationDetail,
  };
}

export interface QuoteCalculationInput {
  skuCode: string;
  itemName: string;
  unit: string;
  quantity: number;
  basePriceInr: number;
  consignmentSlabs: ConsignmentSlab[];
  isRegisteredRegular: boolean;
  regularCapPct: number;
  newCustomerCapPct: number;
  negotiationSteps: number;
  currentNegotiationStep: number;
  requestedDiscountPct?: number | null;
  creditRequested?: boolean;
  orgBaseLat: number | null;
  orgBaseLng: number | null;
  orgBaseState?: string | null;
  deliveryPincode: string | null;
  resolvedDeliveryGeo?: PincodeGeoPoint | null;
  radiusSlabs: Pick<
    DeliveryRadiusSlab,
    "min_km" | "max_km" | "freight_fee_inr" | "escalate_above_max"
  >[];
  gstPercent?: number;
}

export interface DeterministicQuoteResult {
  skuCode: string;
  itemName: string;
  unit: string;
  quantity: number;
  basePriceInr: number;
  unitPriceInr: number;
  appliedSlab: ConsignmentSlab | null;
  lineSubtotalInr: number;
  customerTier: "regular" | "new_welcome";
  maxAllowedDiscountPct: number;
  negotiationLadderPct: number[];
  appliedStepIndex: number;
  appliedDiscountPct: number;
  discountAmountInr: number;
  discountedSubtotalInr: number;
  marginProtectedInr: number;
  distanceKm: number | null;
  deliveryCity: string | null;
  freightFeeInr: number;
  taxableAmountInr: number;
  gstPercent: number;
  taxType: TaxType;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  gstAmountInr: number;
  grandTotalInr: number;
  escalationRequired: boolean;
  escalationReason: EscalationReason | null;
  escalationDetail: string | null;
}

export function computeDeterministicQuote(
  input: QuoteCalculationInput
): DeterministicQuoteResult {
  const qty = Math.max(1, input.quantity);
  const { appliedSlab } = selectConsignmentUnitRate(
    input.basePriceInr,
    input.consignmentSlabs,
    qty
  );

  const basket = computeBasketQuote({
    items: [
      {
        skuCode: input.skuCode,
        itemName: input.itemName,
        unit: input.unit,
        quantity: qty,
        basePriceInr: input.basePriceInr,
        consignmentSlabs: input.consignmentSlabs,
        gstRatePct: input.gstPercent,
      },
    ],
    isRegisteredRegular: input.isRegisteredRegular,
    regularCapPct: input.regularCapPct,
    newCustomerCapPct: input.newCustomerCapPct,
    negotiationSteps: input.negotiationSteps,
    currentNegotiationStep: input.currentNegotiationStep,
    requestedDiscountPct: input.requestedDiscountPct,
    creditRequested: input.creditRequested,
    orgBaseLat: input.orgBaseLat,
    orgBaseLng: input.orgBaseLng,
    orgBaseState: input.orgBaseState ?? "MP",
    deliveryPincode: input.deliveryPincode,
    resolvedDeliveryGeo: input.resolvedDeliveryGeo ?? null,
    radiusSlabs: input.radiusSlabs,
    defaultGstPercent: input.gstPercent ?? 18,
  });

  const line = basket.lineItems[0];
  return {
    skuCode: line.sku_code,
    itemName: line.name,
    unit: line.unit,
    quantity: line.quantity,
    basePriceInr: roundInr(input.basePriceInr),
    unitPriceInr: line.unit_price_inr,
    appliedSlab,
    lineSubtotalInr: line.line_subtotal_inr,
    customerTier: basket.customerTier,
    maxAllowedDiscountPct: basket.maxAllowedDiscountPct,
    negotiationLadderPct: basket.negotiationLadderPct,
    appliedStepIndex: basket.appliedStepIndex,
    appliedDiscountPct: basket.appliedDiscountPct,
    discountAmountInr: basket.discountAmountInr,
    discountedSubtotalInr: basket.discountedSubtotalInr,
    marginProtectedInr: basket.marginProtectedInr,
    distanceKm: basket.distanceKm,
    deliveryCity: basket.deliveryCity,
    freightFeeInr: basket.freightFeeInr,
    taxableAmountInr: roundInr(basket.discountedSubtotalInr + basket.freightFeeInr),
    gstPercent: line.gst_rate_pct,
    taxType: basket.taxType,
    cgstInr: basket.cgstInr,
    sgstInr: basket.sgstInr,
    igstInr: basket.igstInr,
    gstAmountInr: basket.totalGstInr,
    grandTotalInr: basket.grandTotalInr,
    escalationRequired: basket.escalationRequired,
    escalationReason: basket.escalationReason,
    escalationDetail: basket.escalationDetail,
  };
}
