# Meta WhatsApp Utility Templates Submission Pack (`sethji.ai`)

All 5 templates use strictly operational, transactional copy with **no promotional CTAs**, **no upgrade language**, and **no leading/trailing raw `{{n}}` variables**, ensuring approval under Meta's `UTILITY` category rather than `MARKETING`.

---

## 1. `sethji_utility_notification`
- **Category:** `UTILITY`
- **Language:** `en`
- **Header:** None
- **Footer:** None
- **Body Copy:**
  `Order desk update from {{1}}: {{2}}. Reply to this message to view full details.`
- **Parameter Mapping (`2` params):**
  - `{{1}}` = `org_name` (e.g., `Shree Balaji Hardware & Steel`)
  - `{{2}}` = `summary` (e.g., `Quote SJ-20261218-AB12 for 600 kg TMT 12mm is confirmed for dispatch`)

---

## 2. `sethji_staff_escalation_alert`
- **Category:** `UTILITY`
- **Language:** `en`
- **Header:** None
- **Footer:** None
- **Body Copy:**
  `Action required for {{1}}: Buyer {{2}} requested manual review ({{3}}). Reply OK, Counter, or Reject in Nattu Kaka.`
- **Parameter Mapping (`3` params):**
  - `{{1}}` = `org_name` (e.g., `Shree Balaji Hardware & Steel`)
  - `{{2}}` = `buyer_label` (e.g., `Sharma Traders (+919826055101)`)
  - `{{3}}` = `reason_summary` (e.g., `Requested 14% discount above 5% autonomous cap`)

---

## 3. `sethji_grace_failover_alert`
- **Category:** `UTILITY`
- **Language:** `en`
- **Header:** None
- **Footer:** None
- **Body Copy:**
  `Manual desk alert for {{1}}: Inbound inquiry received from {{2}} — "{{3}}". Automated replies are currently paused; please respond directly.`
- **Parameter Mapping (`3` params):**
  - `{{1}}` = `org_name` (e.g., `Shree Balaji Hardware & Steel`)
  - `{{2}}` = `buyer_phone` (e.g., `+919826055202`)
  - `{{3}}` = `message_snippet` (e.g., `Need 500 kg 12mm sariya at pincode 455001`)

---

## 4. `sethji_quote_followup`
- **Category:** `UTILITY`
- **Language:** `en`
- **Header:** None
- **Footer:** None
- **Body Copy:**
  `Quotation {{1}} from {{2}} is recorded on your account and remains valid until {{3}}. Reply CONFIRM to book or ask for revised rates.`
- **Parameter Mapping (`3` params):**
  - `{{1}}` = `quote_number` (e.g., `SJ-20261218-AB12`)
  - `{{2}}` = `org_name` (e.g., `Shree Balaji Hardware & Steel`)
  - `{{3}}` = `valid_until` (e.g., `19 Dec 2026, 18:00 IST`)

---

## 5. `sethji_escalation_resolution`
- **Category:** `UTILITY`
- **Language:** `en`
- **Header:** None
- **Footer:** None
- **Body Copy:**
  `Update from {{1}} regarding your inquiry ({{2}}): {{3}}. Reply here to proceed with dispatch.`
- **Parameter Mapping (`3` params):**
  - `{{1}}` = `org_name` (e.g., `Shree Balaji Hardware & Steel`)
  - `{{2}}` = `inquiry_ref` (e.g., `discount above cap`)
  - `{{3}}` = `decision_summary` (e.g., `Approved counter rate Rs. 51.50/kg for 600 kg TMT 12mm`)

---

## Meta Business Manager Pre-Submission Checklist
1. Submit all 5 templates under **WhatsApp Manager → Account Tools → Message Templates** with category **Utility** and language **English (`en`)**.
2. Paste exact body copy and attach the sample parameter values above for Meta review.
3. Verify each template status turns **Approved (`UTILITY`)** before flipping `ENABLE_LIVE_WHATSAPP=true`.
