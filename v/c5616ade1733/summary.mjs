export const MARKERS = {
  resting: {
    name: "Rusthartslag",
    tab: "Hartslag",
    chart: "resting",
    unit: "bpm",
    daily: "resting_hr",
    average14: "resting_hr_14d_mean",
    average28: "resting_hr_28d_mean",
    low: "resting_hr_band_low",
    high: "resting_hr_band_high",
    hasRules: true,
  },
  hrv: {
    name: "Nachtelijke HRV",
    tab: "HRV",
    chart: "hrv",
    unit: "ms",
    daily: "overnight_hrv_average",
    average14: "overnight_hrv_average_14d_mean",
    average28: "overnight_hrv_average_28d_mean",
    low: "overnight_hrv_average_band_low",
    high: "overnight_hrv_average_band_high",
    hasRules: false,
  },
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function latestWithAverage(days, markerName) {
  const marker = MARKERS[markerName];
  if (!marker) throw new TypeError("Unknown marker");
  for (let index = days.length - 1; index >= 0; index -= 1) {
    if (typeof days[index][marker.average14] === "number") return days[index];
  }
  return null;
}

export function formatNumber(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("nl-NL", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatDate(value, options = {}) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    ...options,
  }).format(new Date(`${value}T00:00:00Z`));
}

export function statusFor(day, markerName) {
  const marker = MARKERS[markerName];
  if (!marker) throw new TypeError("Unknown marker");
  if (!day || typeof day[marker.average14] !== "number") {
    return { tone: "none", label: "Nog geen gegevens" };
  }

  if (marker.hasRules && day.rule_a_breach === true) {
    return { tone: "alert", label: "Verhoogd" };
  }
  if (marker.hasRules && day.rule_b_breach === true) {
    return { tone: "alert", label: "Verlaagd" };
  }

  const current = day[marker.average14];
  const low = day[marker.low];
  const high = day[marker.high];
  if (typeof low !== "number" || typeof high !== "number") {
    return { tone: "none", label: "Nog geen gegevens" };
  }
  if (current > high) return { tone: "watch", label: "Iets boven normaal" };
  if (current < low) return { tone: "watch", label: "Iets onder normaal" };
  return { tone: "ok", label: "Binnen je normale bereik" };
}

export function trendDelta(days, markerName) {
  const marker = MARKERS[markerName];
  if (!marker) throw new TypeError("Unknown marker");
  const current = latestWithAverage(days, markerName);
  if (!current) return null;

  // Only a 14-day average 25–31 days before the latest one counts as
  // "4 weken geleden"; prefer the day closest to exactly 28 days.
  const latestMs = Date.parse(`${current.date}T00:00:00Z`);
  let earlier = null;
  let bestDistance = Infinity;
  for (const day of days) {
    if (typeof day[marker.average14] !== "number") continue;
    const daysBefore = Math.round((latestMs - Date.parse(`${day.date}T00:00:00Z`)) / DAY_MS);
    if (daysBefore < 25 || daysBefore > 31) continue;
    const distance = Math.abs(daysBefore - 28);
    if (distance < bestDistance) {
      earlier = day;
      bestDistance = distance;
    }
  }
  if (!earlier) return null;
  return current[marker.average14] - earlier[marker.average14];
}

export function trendText(delta, unit) {
  if (typeof delta !== "number" || !Number.isFinite(delta)) return "Nog geen vergelijking";
  if (Math.abs(delta) < 0.5) return "Stabiel";
  return `${delta > 0 ? "▲" : "▼"} ${formatNumber(Math.abs(delta))} ${unit}`;
}

// Trend phrase for the headline, or null when there is no four-week comparison.
function comparisonTrend(days, markerName, unit) {
  const delta = trendDelta(days, markerName);
  return delta === null ? null : trendText(delta, unit);
}

export function markerSummary(days, markerName) {
  const marker = MARKERS[markerName];
  if (!marker) throw new TypeError("Unknown marker");
  const latest = latestWithAverage(days, markerName);
  const low = latest?.[marker.low];
  const high = latest?.[marker.high];
  return {
    marker,
    latest,
    average: latest?.[marker.average14],
    low,
    high,
    range: typeof low === "number" && typeof high === "number"
      ? `${formatNumber(low)}–${formatNumber(high)}`
      : "—",
    status: statusFor(latest, markerName),
    trend: comparisonTrend(days, markerName, marker.unit),
  };
}
