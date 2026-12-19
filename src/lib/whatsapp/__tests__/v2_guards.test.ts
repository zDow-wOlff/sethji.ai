import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { isOutside24HourWindow } from "../sender";
import { verifyHmacSha256 } from "../../security/webhook";
import { isFatalClientError, isRetryableModelError } from "../../ai/geminiClient";
import { lookupPincode, normalizeStateCode } from "../../pricing/pincodeGeocoder";

test("isOutside24HourWindow detects expired Meta 24h customer-service windows", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const within24h = new Date(now - 2 * 60 * 60 * 1000).toISOString();
  const over24h = new Date(now - 25 * 60 * 60 * 1000).toISOString();

  assert.equal(isOutside24HourWindow(null, now), false);
  assert.equal(isOutside24HourWindow(within24h, now), false);
  assert.equal(isOutside24HourWindow(over24h, now), true);
});

test("verifyHmacSha256 validates raw-body Meta sha256 signatures in constant time", () => {
  const secret = "test_meta_app_secret_2026";
  const rawBody = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  const digest = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");

  assert.equal(
    verifyHmacSha256({
      rawBody,
      signatureHeader: `sha256=${digest}`,
      secret,
      prefix: "sha256=",
    }),
    true
  );
  assert.equal(
    verifyHmacSha256({
      rawBody: rawBody + " ",
      signatureHeader: `sha256=${digest}`,
      secret,
      prefix: "sha256=",
    }),
    false
  );
  assert.equal(
    verifyHmacSha256({
      rawBody,
      signatureHeader: null,
      secret,
      prefix: "sha256=",
    }),
    false
  );
});

test("Gemini error classification fails fast on 400/401/403 and cascades on 429/503/404", () => {
  assert.equal(isFatalClientError({ status: 400, message: "API key not valid" }), true);
  assert.equal(isRetryableModelError({ status: 400, message: "API key not valid" }), false);
  assert.equal(isFatalClientError({ status: 401 }), true);
  assert.equal(isFatalClientError({ status: 403 }), true);

  assert.equal(isFatalClientError({ status: 429 }), false);
  assert.equal(isRetryableModelError({ status: 429 }), true);
  assert.equal(isRetryableModelError({ status: 503 }), true);
  assert.equal(isRetryableModelError({ status: 404 }), true);
});

test("normalizeStateCode and lookupPincode resolve Indian states accurately", () => {
  assert.equal(normalizeStateCode("Madhya Pradesh"), "MP");
  assert.equal(normalizeStateCode("Maharashtra"), "MH");
  assert.equal(lookupPincode("452001")?.state, "MP");
  assert.equal(lookupPincode("400001")?.state, "MH");
});
