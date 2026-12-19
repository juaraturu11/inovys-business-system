// Fields that must be sent as null (not empty string) when left blank.
// Empty strings would break unique indexes (sku) or foreign keys.
export const NULL_IF_EMPTY = new Set([
  "sku",
  "category_id",
  "cash_account_id",
  "product_id",
  "email"
]);

export function buildRecordPayload(fields, readValue, isChecked = () => false) {
  const payload = {};

  for (const [key, , type] of fields) {
    if (type === "checkbox") {
      payload[key] = Boolean(isChecked(key));
      continue;
    }

    const raw = readValue(key);

    if (type === "number") {
      payload[key] = raw === "" || raw === null || raw === undefined ? 0 : Number(raw);
      continue;
    }

    const value = (raw ?? "").toString().trim();
    payload[key] = value === "" && NULL_IF_EMPTY.has(key) ? null : value;
  }

  return payload;
}
