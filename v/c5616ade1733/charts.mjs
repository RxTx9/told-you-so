import {
  axisNumber,
  dateToUtcMs,
  makeYTicks,
  thinXAxisTicks,
  xAxisTicks,
} from "./chart-math.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const CHART_HEIGHT = 270;
const MARKERS = {
  resting: {
    title: "Rusthartslag",
    unit: "bpm",
    daily: "resting_hr",
    average14: "resting_hr_14d_mean",
    average28: "resting_hr_28d_mean",
    low: "resting_hr_band_low",
    high: "resting_hr_band_high",
    rules: [
      { label: "Hoge alarmgrens", state: "Hoge alarmgrens overschreden", threshold: "rule_a_threshold", breach: "rule_a_breach", key: "key-rule-a", series: "series-rule-a", shade: "breach-a" },
      { label: "Lage alarmgrens", state: "Lage alarmgrens overschreden", threshold: "rule_b_threshold", breach: "rule_b_breach", key: "key-rule-b", series: "series-rule-b", shade: "breach-b" },
    ],
  },
  hrv: {
    title: "Nachtelijke HRV",
    unit: "ms",
    daily: "overnight_hrv_average",
    average14: "overnight_hrv_average_14d_mean",
    average28: "overnight_hrv_average_28d_mean",
    low: "overnight_hrv_average_band_low",
    high: "overnight_hrv_average_band_high",
    rules: [],
  },
};

function svgElement(name, attributes = {}, text = null) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  if (text !== null) element.textContent = text;
  return element;
}

function htmlElement(name, className, text = null) {
  const element = document.createElement(name);
  if (className) element.className = className;
  if (text !== null) element.textContent = text;
  return element;
}

function number(value, unit) {
  if (typeof value !== "number") return "—";
  const formatted = new Intl.NumberFormat("nl-NL", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

function shortDate(value) {
  return new Intl.DateTimeFormat("nl-NL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

function pathForLine(days, key, x, y) {
  let path = "";
  let drawing = false;
  for (const day of days) {
    const value = day[key];
    if (typeof value !== "number") {
      drawing = false;
      continue;
    }
    path += `${drawing ? "L" : "M"}${x(day.date).toFixed(2)},${y(value).toFixed(2)} `;
    drawing = true;
  }
  return path.trim();
}

function bandPaths(days, lowKey, highKey, x, y) {
  const paths = [];
  let run = [];
  const flush = () => {
    if (run.length > 0) {
      const upper = run.map((day) => `${x(day.date).toFixed(2)},${y(day[highKey]).toFixed(2)}`);
      const lower = run.slice().reverse().map((day) => `${x(day.date).toFixed(2)},${y(day[lowKey]).toFixed(2)}`);
      paths.push(`M${upper.join(" L")} L${lower.join(" L")} Z`);
    }
    run = [];
  };
  for (const day of days) {
    if (typeof day[lowKey] !== "number" || typeof day[highKey] !== "number") {
      flush();
    } else {
      run.push(day);
    }
  }
  flush();
  return paths;
}

function renderTooltip(tooltip, day, marker) {
  tooltip.replaceChildren();
  const date = htmlElement("p", "tooltip-date", shortDate(day.date));
  const list = htmlElement("div", "tooltip-list");
  const rows = [
    { label: "Dagwaarde", key: "key-daily", value: number(day[marker.daily], marker.unit) },
    {
      label: "Je normale bereik",
      key: "key-band",
      value: typeof day[marker.low] === "number" && typeof day[marker.high] === "number"
        ? `${number(day[marker.low], "")}–${number(day[marker.high], "")} ${marker.unit}`
        : "—",
    },
    { label: "Gemiddelde over 4 weken", key: "key-28", value: number(day[marker.average28], marker.unit) },
    { label: "Gemiddelde over 2 weken", key: "key-14", value: number(day[marker.average14], marker.unit) },
  ];
  for (const rule of marker.rules) {
    const breached = day[rule.breach];
    rows.push({
      label: rule.label,
      key: rule.key,
      value: number(day[rule.threshold], marker.unit),
    });
    rows.push({
      label: rule.state,
      key: rule.key,
      value: typeof breached === "boolean" ? (breached ? "Ja" : "Nee") : "—",
    });
  }
  for (const item of rows) {
    const row = htmlElement("div", "tooltip-row");
    const key = htmlElement("i", `tooltip-key ${item.key}`);
    key.setAttribute("aria-hidden", "true");
    const label = htmlElement("span", "tooltip-label", item.label);
    const value = htmlElement("strong", "tooltip-value", item.value);
    row.append(key, label, value);
    list.append(row);
  }
  tooltip.append(date, list);
  tooltip.hidden = false;
}

function allNumericValues(days, marker) {
  const keys = [marker.daily, marker.average14, marker.average28, marker.low, marker.high];
  for (const rule of marker.rules) keys.push(rule.threshold);
  return days.flatMap((day) => keys.map((key) => day[key]));
}

function addBreachShading(group, days, rule, x, yTop, yBottom, startMs, endMs, plotLeft, plotRight) {
  const dayWidth = 24 * 60 * 60 * 1000;
  for (const day of days) {
    if (day[rule.breach] !== true) continue;
    const date = dateToUtcMs(day.date);
    const left = Math.max(plotLeft, x(Math.max(startMs, date - dayWidth / 2)));
    const right = Math.min(plotRight, x(Math.min(endMs, date + dayWidth / 2)));
    if (right <= left) continue;
    group.append(svgElement("rect", {
      class: rule.shade,
      x: left,
      y: yTop,
      width: Math.max(right - left, Math.min(plotRight - plotLeft, 1)),
      height: yBottom - yTop,
    }));
  }
}

function addSeriesPath(group, days, key, className, x, y) {
  const data = pathForLine(days, key, x, y);
  if (data) group.append(svgElement("path", { class: className, d: data }));
}

function addBand(group, days, marker, x, y) {
  for (const data of bandPaths(days, marker.low, marker.high, x, y)) {
    group.append(svgElement("path", { class: "band-area", d: data }));
  }
}

function addDailyPoints(group, days, marker, x, y) {
  addSeriesPath(group, days, marker.daily, "series-daily", x, y);
  for (const day of days) {
    if (typeof day[marker.daily] !== "number") continue;
    group.append(svgElement("circle", {
      class: "daily-dot",
      cx: x(day.date),
      cy: y(day[marker.daily]),
      r: 2.1,
    }));
  }
}

function renderChartSvg(svg, days, marker, apiStart, bounds, months, selectedDate, width, height) {
  svg.replaceChildren();
  const plot = { left: 46, right: Math.max(50, width - 13), top: 16, bottom: height - 34 };
  plot.right = Math.max(plot.left + 70, plot.right);
  const startMs = dateToUtcMs(bounds.start);
  const endMs = dateToUtcMs(bounds.end);
  const duration = Math.max(1, endMs - startMs);
  const x = (dateOrMs) => {
    const time = typeof dateOrMs === "number" ? dateOrMs : dateToUtcMs(dateOrMs);
    return plot.left + ((time - startMs) / duration) * (plot.right - plot.left);
  };
  const ticks = makeYTicks(allNumericValues(days, marker), 4);
  let yMinimum = ticks[0] ?? 0;
  let yMaximum = ticks.at(-1) ?? 1;
  if (yMinimum === yMaximum) {
    yMinimum -= 1;
    yMaximum += 1;
  }
  const y = (value) => plot.bottom - ((value - yMinimum) / (yMaximum - yMinimum)) * (plot.bottom - plot.top);

  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-label", `${marker.title}. Gebruik de pijltjestoetsen links en rechts om datums te bekijken.`);
  const defs = svgElement("title", {}, `${marker.title} voor de geselecteerde periode`);
  svg.append(defs);

  const shading = svgElement("g", { "aria-hidden": "true" });
  for (const rule of marker.rules) {
    addBreachShading(shading, days, rule, x, plot.top, plot.bottom, startMs, endMs, plot.left, plot.right);
  }
  svg.append(shading);

  const band = svgElement("g", { "aria-hidden": "true" });
  addBand(band, days, marker, x, y);
  svg.append(band);

  const grid = svgElement("g", { "aria-hidden": "true" });
  for (const tick of ticks) {
    const yPosition = y(tick);
    grid.append(svgElement("line", { class: "grid-line", x1: plot.left, x2: plot.right, y1: yPosition, y2: yPosition }));
    grid.append(svgElement("text", {
      class: "axis-label",
      x: plot.left - 8,
      y: yPosition + 4,
      "text-anchor": "end",
    }, axisNumber(tick, ticks)));
  }
  grid.append(svgElement("line", { class: "axis-line", x1: plot.left, x2: plot.left, y1: plot.top, y2: plot.bottom }));
  grid.append(svgElement("line", { class: "axis-line", x1: plot.left, x2: plot.right, y1: plot.bottom, y2: plot.bottom }));
  const dateTicks = thinXAxisTicks(
    xAxisTicks(bounds.start, bounds.end, months),
    plot.right - plot.left,
    bounds,
  );
  for (const tick of dateTicks) {
    const xPosition = x(tick.date);
    if (xPosition < plot.left - 1 || xPosition > plot.right + 1) continue;
    grid.append(svgElement("line", { class: "grid-line", x1: xPosition, x2: xPosition, y1: plot.bottom, y2: plot.bottom + 4 }));
    grid.append(svgElement("text", {
      class: "axis-label",
      x: xPosition,
      y: plot.bottom + 20,
      "text-anchor": tick.anchor,
    }, tick.label));
  }
  svg.append(grid);

  const series = svgElement("g", { "aria-hidden": "true" });
  addDailyPoints(series, days, marker, x, y);
  addSeriesPath(series, days, marker.average14, "series-14", x, y);
  for (const rule of marker.rules) {
    addSeriesPath(series, days, rule.threshold, rule.series, x, y);
  }
  svg.append(series);

  if (apiStart && apiStart >= bounds.start && apiStart <= bounds.end) {
    const apiX = x(apiStart);
    svg.append(svgElement("line", { class: "api-line", x1: apiX, x2: apiX, y1: plot.top, y2: plot.bottom }));
    const rightAligned = apiX > plot.right - 80;
    svg.append(svgElement("text", {
      class: "api-label",
      x: apiX + (rightAligned ? -4 : 4),
      y: plot.top + 11,
      "text-anchor": rightAligned ? "end" : "start",
    }, "Garmin-data →"));
  }

  const selectedIndex = days.findIndex((day) => day.date === selectedDate);
  if (selectedIndex >= 0) {
    const selected = days[selectedIndex];
    const xPosition = x(selected.date);
    svg.append(svgElement("line", {
      class: "crosshair-line",
      x1: xPosition,
      x2: xPosition,
      y1: plot.top,
      y2: plot.bottom,
    }));
    if (typeof selected[marker.average14] === "number") {
      svg.append(svgElement("circle", {
        class: "crosshair-point",
        cx: xPosition,
        cy: y(selected[marker.average14]),
        r: 4,
      }));
    }
  }

  const hasValue = days.some((day) => marker.daily === "resting_hr"
    ? typeof day.resting_hr === "number" || typeof day.resting_hr_14d_mean === "number"
    : typeof day.overnight_hrv_average === "number" || typeof day.overnight_hrv_average_14d_mean === "number");
  if (!hasValue) {
    svg.append(svgElement("text", {
      class: "empty-chart-label",
      x: (plot.left + plot.right) / 2,
      y: (plot.top + plot.bottom) / 2,
      "text-anchor": "middle",
    }, "Geen waarden in deze periode"));
  }
  return { plot, x };
}

export function createChartView(root, markerName, apiStart, initialDays, initialBounds, initialMonths) {
  const marker = MARKERS[markerName];
  if (!marker) throw new TypeError("Unknown chart marker");
  const card = htmlElement("figure", "chart-card");
  const heading = htmlElement("div", "chart-heading");
  heading.append(htmlElement("h3", "", marker.title));
  const plotElement = htmlElement("div", "chart-plot");
  const svg = svgElement("svg", {
    class: "chart-svg",
    role: "img",
    tabindex: "0",
    focusable: "true",
  });
  const tooltip = htmlElement("div", "chart-tooltip");
  tooltip.setAttribute("role", "status");
  tooltip.setAttribute("aria-live", "polite");
  tooltip.hidden = true;
  plotElement.append(svg, tooltip);
  card.append(heading, plotElement);
  root.replaceChildren(card);

  let days = initialDays;
  let bounds = initialBounds;
  let months = initialMonths;
  let selectedDate = null;
  let plot = { left: 46, right: 0 };

  const showDate = (date) => {
    const day = days.find((item) => item.date === date);
    if (!day) return;
    selectedDate = date;
    const box = plotElement.getBoundingClientRect();
    const width = Math.max(200, box.width || plotElement.clientWidth || 720);
    const height = Math.max(210, box.height || CHART_HEIGHT);
    const result = renderChartSvg(svg, days, marker, apiStart, bounds, months, selectedDate, width, height);
    plot = result.plot;
    renderTooltip(tooltip, day, marker);
  };

  const clearDate = () => {
    selectedDate = null;
    tooltip.hidden = true;
    const box = plotElement.getBoundingClientRect();
    const width = Math.max(200, box.width || plotElement.clientWidth || 720);
    const height = Math.max(210, box.height || CHART_HEIGHT);
    const result = renderChartSvg(svg, days, marker, apiStart, bounds, months, null, width, height);
    plot = result.plot;
  };

  const redraw = () => {
    const box = plotElement.getBoundingClientRect();
    const width = Math.max(200, box.width || plotElement.clientWidth || 720);
    const height = Math.max(210, box.height || CHART_HEIGHT);
    const result = renderChartSvg(svg, days, marker, apiStart, bounds, months, selectedDate, width, height);
    plot = result.plot;
    if (selectedDate) {
      const day = days.find((item) => item.date === selectedDate);
      if (day) renderTooltip(tooltip, day, marker);
    }
  };

  const selectNearestPointerDate = (event) => {
    if (days.length === 0 || !bounds) return;
    const rect = svg.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const fraction = Math.min(1, Math.max(0, (localX - plot.left) / Math.max(1, plot.right - plot.left)));
    const startMs = dateToUtcMs(bounds.start);
    const endMs = dateToUtcMs(bounds.end);
    const target = startMs + fraction * (endMs - startMs);
    let nearest = days[0];
    let nearestDistance = Math.abs(dateToUtcMs(nearest.date) - target);
    for (const day of days.slice(1)) {
      const distance = Math.abs(dateToUtcMs(day.date) - target);
      if (distance < nearestDistance) {
        nearest = day;
        nearestDistance = distance;
      }
    }
    showDate(nearest.date);
  };

  const listeners = new AbortController();
  const { signal } = listeners;
  svg.addEventListener("pointermove", selectNearestPointerDate, { signal });
  svg.addEventListener("pointerleave", () => {
    if (document.activeElement !== svg) clearDate();
  }, { signal });
  svg.addEventListener("focus", () => {
    if (!selectedDate && days.length > 0) showDate(days.at(-1).date);
  }, { signal });
  svg.addEventListener("blur", clearDate, { signal });
  svg.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    let index = days.findIndex((day) => day.date === selectedDate);
    if (index < 0) index = days.length - 1;
    index = Math.min(days.length - 1, Math.max(0, index + (event.key === "ArrowRight" ? 1 : -1)));
    if (days[index]) showDate(days[index].date);
  }, { signal });

  renderChartSvg(svg, days, marker, apiStart, bounds, months, null, 720, CHART_HEIGHT);
  let observer = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(redraw);
    observer.observe(plotElement);
  } else {
    globalThis.addEventListener?.("resize", redraw, { signal });
  }

  return {
    // Removes the chart and every listener or observer it attached.
    destroy() {
      listeners.abort();
      observer?.disconnect();
      observer = null;
      days = [];
      bounds = null;
      selectedDate = null;
      root.replaceChildren();
    },
    update(nextDays, nextBounds, nextMonths) {
      days = nextDays;
      bounds = nextBounds;
      months = nextMonths;
      if (!days.some((day) => day.date === selectedDate)) {
        selectedDate = null;
        tooltip.hidden = true;
      }
      redraw();
    },
  };
}
