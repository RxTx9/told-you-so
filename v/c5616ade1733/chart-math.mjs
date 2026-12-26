const DAY_MS = 24 * 60 * 60 * 1000;
const AVERAGE_MONTH_DAYS = 30.436875;

export function dateToUtcMs(value) {
  return Date.parse(`${value}T00:00:00Z`);
}

export function addMonths(value, amount) {
  const date = new Date(dateToUtcMs(value));
  const day = date.getUTCDate();
  const targetMonth = date.getUTCFullYear() * 12 + date.getUTCMonth() + amount;
  const year = Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function historyMonths(days) {
  if (!Array.isArray(days) || days.length < 2) return 1;
  const first = days[0].date;
  const last = days.at(-1).date;
  const firstDate = new Date(dateToUtcMs(first));
  const lastDate = new Date(dateToUtcMs(last));
  const monthDifference = (lastDate.getUTCFullYear() - firstDate.getUTCFullYear()) * 12
    + lastDate.getUTCMonth() - firstDate.getUTCMonth();
  return Math.max(1, monthDifference + (addMonths(last, -monthDifference) <= first ? 0 : 1));
}

export function windowBounds(days, months) {
  if (!Array.isArray(days) || days.length === 0) return null;
  const end = days.at(-1).date;
  return { start: addMonths(end, -months), end };
}

export function sliceWindow(days, months) {
  const bounds = windowBounds(days, months);
  if (!bounds) return [];
  return days.filter((day) => day.date >= bounds.start && day.date <= bounds.end);
}

function niceStep(rawStep) {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const exponent = Math.floor(Math.log10(rawStep));
  const magnitude = 10 ** exponent;
  const fraction = rawStep / magnitude;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return niceFraction * magnitude;
}

export function niceTicks(minimum, maximum, targetCount = 4) {
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) return [];
  if (minimum > maximum) [minimum, maximum] = [maximum, minimum];
  if (minimum === maximum) {
    const padding = minimum === 0 ? 1 : Math.abs(minimum) * 0.08;
    minimum -= padding;
    maximum += padding;
  }
  const step = niceStep((maximum - minimum) / Math.max(1, targetCount));
  const first = Math.floor(minimum / step) * step;
  const last = Math.ceil(maximum / step) * step;
  const precision = Math.min(10, Math.max(0, -Math.floor(Math.log10(step)) + (step / (10 ** Math.floor(Math.log10(step))) === 2.5 ? 1 : 0)));
  const ticks = [];
  for (let value = first, index = 0; value <= last + step * 1e-8 && index < 100; value += step, index += 1) {
    ticks.push(Number(value.toFixed(precision)));
  }
  return ticks;
}

function formatDateLabel(value, monthly) {
  const date = new Date(dateToUtcMs(value));
  return new Intl.DateTimeFormat("nl-NL", monthly
    ? { month: "short", year: "numeric", timeZone: "UTC" }
    : { day: "2-digit", month: "short", timeZone: "UTC" }).format(date);
}

export function xAxisTicks(startValue, endValue, months) {
  const start = dateToUtcMs(startValue);
  const end = dateToUtcMs(endValue);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return [];
  const monthly = months > 3;
  const ticks = [];
  if (!monthly) {
    for (let time = start, index = 0; time <= end && index < 100; time += 7 * DAY_MS, index += 1) {
      const date = new Date(time).toISOString().slice(0, 10);
      ticks.push({ date, label: formatDateLabel(date, false) });
    }
    if (ticks.length === 0) {
      const date = new Date(start).toISOString().slice(0, 10);
      ticks.push({ date, label: formatDateLabel(date, false) });
    }
    return ticks;
  }
  const startDate = new Date(start);
  let year = startDate.getUTCFullYear();
  let month = startDate.getUTCMonth();
  if (startDate.getUTCDate() > 1) {
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  for (let time = Date.UTC(year, month, 1), index = 0; time <= end && index < 100; index += 1) {
    const date = new Date(time).toISOString().slice(0, 10);
    ticks.push({ date, label: formatDateLabel(date, true) });
    const next = new Date(time);
    next.setUTCMonth(next.getUTCMonth() + 1);
    time = next.getTime();
  }
  return ticks;
}

// Axis labels are 11px system-ui; estimate their width from character count
// because the page has no layout engine to measure SVG text before drawing.
const AXIS_CHARACTER_WIDTH = 6.2;
const AXIS_LABEL_GAP = 8;

// Horizontal extent of an x-axis label drawn at `position` with the given
// SVG text-anchor.
export function xAxisLabelBox(position, label, anchor = "middle") {
  const width = String(label).length * AXIS_CHARACTER_WIDTH;
  const left = anchor === "start" ? position
    : anchor === "end" ? position - width
      : position - width / 2;
  return { left, right: left + width };
}

// Keep x-axis labels whose rendered boxes (including the inward-aligned first
// and last labels) stay clear of each other at the measured chart width.
// Returned ticks carry the text-anchor they must be drawn with.
export function thinXAxisTicks(ticks, plotWidth, bounds = {}) {
  if (ticks.length === 0) return [];
  if (ticks.length === 1 || !Number.isFinite(plotWidth) || plotWidth <= 0) {
    return ticks.map((tick, index) => ({ ...tick, anchor: edgeAnchor(index, ticks.length) }));
  }
  const start = dateToUtcMs(bounds.start ?? ticks[0].date);
  const end = dateToUtcMs(bounds.end ?? ticks.at(-1).date);
  if (end <= start) return [{ ...ticks[0], anchor: "middle" }];
  const position = (tick) => ((dateToUtcMs(tick.date) - start) / (end - start)) * plotWidth;
  const clear = (leftBox, rightBox) => rightBox.left - leftBox.right >= AXIS_LABEL_GAP;

  const first = ticks[0];
  const last = ticks.at(-1);
  const firstBox = xAxisLabelBox(position(first), first.label, "start");
  const lastBox = xAxisLabelBox(position(last), last.label, "end");
  if (!clear(firstBox, lastBox)) return [{ ...first, anchor: "middle" }];

  const selected = [{ ...first, anchor: "start" }];
  let previousBox = firstBox;
  for (const tick of ticks.slice(1, -1)) {
    const box = xAxisLabelBox(position(tick), tick.label, "middle");
    if (clear(previousBox, box) && clear(box, lastBox)) {
      selected.push({ ...tick, anchor: "middle" });
      previousBox = box;
    }
  }
  selected.push({ ...last, anchor: "end" });
  return selected;
}

function edgeAnchor(index, count) {
  if (count === 1) return "middle";
  if (index === 0) return "start";
  return index === count - 1 ? "end" : "middle";
}

export function makeYTicks(values, targetCount = 4) {
  const finite = values.filter((value) => typeof value === "number" && Number.isFinite(value));
  if (finite.length === 0) return [];
  return niceTicks(Math.min(...finite), Math.max(...finite), targetCount);
}

export function axisNumber(value, ticks) {
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  const digits = Math.max(0, Math.min(2, -Math.floor(Math.log10(step))));
  return new Intl.NumberFormat("nl-NL", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function monthDurationDays(months) {
  return months * AVERAGE_MONTH_DAYS;
}
