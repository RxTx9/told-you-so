export const META_KEYS = ["schema", "generated_at", "latest_date", "api_start"];
export const DAY_KEYS = [
  "date",
  "resting_hr",
  "resting_hr_14d_mean",
  "resting_hr_28d_mean",
  "resting_hr_band_low",
  "resting_hr_band_high",
  "rule_a_threshold",
  "rule_b_threshold",
  "rule_a_breach",
  "rule_b_breach",
  "overnight_hrv_average",
  "overnight_hrv_average_14d_mean",
  "overnight_hrv_average_28d_mean",
  "overnight_hrv_average_band_low",
  "overnight_hrv_average_band_high",
];
const NUMBER_KEYS = DAY_KEYS.filter((key) => !["date", "rule_a_breach", "rule_b_breach"].includes(key));
const BOOLEAN_KEYS = ["rule_a_breach", "rule_b_breach"];

function hasExactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key));
}

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validatePayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
      || !hasExactKeys(payload.meta, META_KEYS) || !Array.isArray(payload.days)) {
    throw new TypeError("Invalid status data");
  }
  const { meta } = payload;
  if (meta.schema !== 1 || typeof meta.generated_at !== "string"
      || !Number.isFinite(Date.parse(meta.generated_at))
      || !isDate(meta.latest_date)
      || (meta.api_start !== null && !isDate(meta.api_start))
      || payload.days.length === 0) {
    throw new TypeError("Invalid status data");
  }
  let previousDate = "";
  for (const day of payload.days) {
    if (!hasExactKeys(day, DAY_KEYS) || !isDate(day.date) || day.date <= previousDate) {
      throw new TypeError("Invalid status data");
    }
    previousDate = day.date;
    for (const key of NUMBER_KEYS) {
      const value = day[key];
      if (value !== null && typeof value !== "number") {
        throw new TypeError("Invalid status data");
      }
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new TypeError("Invalid status data");
      }
    }
    for (const key of BOOLEAN_KEYS) {
      if (day[key] !== null && typeof day[key] !== "boolean") {
        throw new TypeError("Invalid status data");
      }
    }
  }
  if (payload.days.at(-1).date !== meta.latest_date) {
    throw new TypeError("Invalid status data");
  }
  return payload;
}
