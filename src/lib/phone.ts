/**
 * Deterministic Indian E.164 phone number normalizer & deduplication helpers.
 */
export function normalizeIndianPhone(raw: string | null | undefined): string {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+${digits}`;
  }
  if (raw.trim().startsWith("+")) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

export function isValidIndianPhone(raw: string): boolean {
  const normalized = normalizeIndianPhone(raw);
  return /^\+91[6-9]\d{9}$/.test(normalized) || /^\+\d{10,15}$/.test(normalized);
}

export function maskPhone(raw: string): string {
  const normalized = normalizeIndianPhone(raw);
  if (normalized.length < 8) return normalized;
  return `${normalized.slice(0, 5)}••••${normalized.slice(-4)}`;
}
