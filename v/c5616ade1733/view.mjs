import { createChartView } from "./charts.mjs";
import { historyMonths, sliceWindow, windowBounds } from "./chart-math.mjs";
import {
  formatDate,
  formatNumber,
  MARKERS,
  markerSummary,
} from "./summary.mjs";

const DAY_COLUMNS = [
  ["date", "Datum"],
  ["resting_hr", "Rusthartslag"],
  ["resting_hr_14d_mean", "Rusthartslag gemiddelde over 2 weken"],
  ["resting_hr_28d_mean", "Rusthartslag gemiddelde over 4 weken"],
  ["resting_hr_band_low", "Rusthartslag normaal bereik ondergrens"],
  ["resting_hr_band_high", "Rusthartslag normaal bereik bovengrens"],
  ["rule_a_threshold", "Hoge alarmgrens"],
  ["rule_a_breach", "Hoge alarmgrens overschreden"],
  ["rule_b_threshold", "Lage alarmgrens"],
  ["rule_b_breach", "Lage alarmgrens overschreden"],
  ["overnight_hrv_average", "Nachtelijke HRV"],
  ["overnight_hrv_average_14d_mean", "HRV gemiddelde over 2 weken"],
  ["overnight_hrv_average_28d_mean", "HRV gemiddelde over 4 weken"],
  ["overnight_hrv_average_band_low", "HRV normaal bereik ondergrens"],
  ["overnight_hrv_average_band_high", "HRV normaal bereik bovengrens"],
];

function element(name, className = "", text = null) {
  const node = document.createElement(name);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

function tableValue(value, key) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Ja" : "Nee";
  if (key === "date") return formatDate(value, { year: "numeric" });
  return typeof value === "number" ? formatNumber(value) : String(value);
}

function renderTable(container, days) {
  const scroller = element("div", "table-scroll");
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", "Dagelijkse waarden; scrol horizontaal om alle kolommen te bekijken");
  const table = element("table", "data-table");
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const [, label] of DAY_COLUMNS) {
    const cell = element("th", "", label);
    cell.scope = "col";
    headerRow.append(cell);
  }
  head.append(headerRow);
  const body = document.createElement("tbody");
  for (const day of days) {
    const row = document.createElement("tr");
    for (const [key] of DAY_COLUMNS) row.append(element("td", "", tableValue(day[key], key)));
    body.append(row);
  }
  table.append(head, body);
  scroller.append(table);
  container.replaceChildren(scroller);
}

export function rangeOptions(maximum) {
  const limit = Math.max(1, Number.isSafeInteger(maximum) ? maximum : 1);
  const options = [1, 3, 6, 12]
    .filter((months) => months < limit)
    .map((months) => ({ months, label: `${months}M` }));
  options.push({ months: limit, label: "Alles" });
  return options;
}

function nearestRange(options, desired) {
  return options.reduce((nearest, option) => (
    Math.abs(option.months - desired) < Math.abs(nearest.months - desired) ? option : nearest
  ));
}

function addStatusChip(parent, state) {
  const chip = element("span", `status-chip tone-${state.tone}`);
  const dot = element("i", `status-dot tone-${state.tone}`);
  dot.setAttribute("aria-hidden", "true");
  chip.append(dot, document.createTextNode(state.label));
  parent.append(chip);
  return chip;
}

function createTabs(days, onSelect, signal) {
  const tabs = element("div", "marker-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Kies een grafiek");
  const buttons = {};
  for (const [name, marker] of Object.entries(MARKERS)) {
    const summary = markerSummary(days, name);
    const button = element("button", "marker-tab");
    button.type = "button";
    button.id = `marker-tab-${name}`;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", "marker-chart");
    button.tabIndex = -1;
    button.setAttribute("aria-label", `${marker.tab}: ${summary.status.label}`);
    button.append(element("span", "marker-tab-label", marker.tab));
    const dot = element("i", `status-dot tone-${summary.status.tone}`);
    dot.setAttribute("aria-hidden", "true");
    button.append(dot);
    button.addEventListener("click", () => onSelect(name), { signal });
    button.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const names = Object.keys(MARKERS);
      const current = names.indexOf(name);
      const next = event.key === "Home" ? names[0]
        : event.key === "End" ? names.at(-1)
          : names[(current + (event.key === "ArrowRight" ? 1 : names.length - 1)) % names.length];
      onSelect(next);
      buttons[next].focus();
    }, { signal });
    buttons[name] = button;
    tabs.append(button);
  }
  return { tabs, buttons };
}

function renderLegend(container, hasRules) {
  const legend = element("div", "chart-legend");
  legend.setAttribute("aria-label", "Legenda van de grafiek");
  const entries = [
    { keys: ["key-14"], label: "Gemiddelde over 2 weken" },
    { keys: ["key-band"], label: "Je normale bereik" },
    { keys: ["key-daily"], label: "Dagwaarde" },
  ];
  if (hasRules) entries.push({ keys: ["key-rule-a", "key-rule-b"], label: "Alarmgrenzen" });
  for (const entry of entries) {
    const item = element("span", "legend-item");
    for (const key of entry.keys) {
      const swatch = element("i", `legend-key ${key}`);
      swatch.setAttribute("aria-hidden", "true");
      item.append(swatch);
    }
    item.append(document.createTextNode(entry.label));
    legend.append(item);
  }
  container.replaceChildren(legend);
}

function renderHeadline(container, days, markerName) {
  const { marker, average, range, status, trend } = markerSummary(days, markerName);
  const heading = element("div", "focus-headline");
  heading.append(element("p", "focus-eyebrow", `${marker.name} · gemiddelde over 2 weken`));

  const valueLine = element("div", "focus-value-line");
  const value = element("strong", "focus-value", formatNumber(average));
  const unit = element("span", "focus-unit", marker.unit);
  valueLine.append(value, unit);
  addStatusChip(valueLine, status);
  heading.append(valueLine);

  heading.append(element(
    "p",
    "focus-subline",
    trend
      ? `Normaal bereik ${range} ${marker.unit} · ${trend} t.o.v. 4 weken geleden`
      : `Normaal bereik ${range} ${marker.unit}`,
  ));
  container.replaceChildren(heading);
}

function createOtherMarker(onSelect, signal) {
  const tile = element("button", "other-marker-tile");
  tile.type = "button";
  tile.addEventListener("click", () => onSelect(tile.getAttribute("data-marker")), { signal });
  return tile;
}

function renderOtherMarker(tile, days, activeName) {
  const otherName = activeName === "resting" ? "hrv" : "resting";
  const { marker, average, status } = markerSummary(days, otherName);
  tile.setAttribute("data-marker", otherName);
  tile.setAttribute("aria-label", `${marker.name}: ${formatNumber(average)} ${marker.unit}, ${status.label}. Bekijk de grafiek.`);

  const label = element("span", "other-marker-label");
  const dot = element("i", `status-dot tone-${status.tone}`);
  dot.setAttribute("aria-hidden", "true");
  label.append(dot, document.createTextNode(marker.name));
  const value = element("strong", "other-marker-value", `${formatNumber(average)} ${marker.unit}`);
  const chip = element("span", `status-chip tone-${status.tone}`, status.label);
  const arrow = element("span", "other-marker-arrow", "›");
  arrow.setAttribute("aria-hidden", "true");
  tile.replaceChildren(label, value, chip, arrow);
}

function buildExplainer() {
  const details = element("details", "info-details");
  details.append(element("summary", "", "Wat zie ik hier?"));
  const body = element("div", "details-body");
  body.append(
    element("p", "", "Je normale bereik is het middelste deel van je eigen gemiddelden over 4 weken in de afgelopen 6 maanden. Het beweegt dus met je mee."),
    element("p", "", "Bij rusthartslag liggen de alarmgrenzen 1 bpm boven of onder de rand van je normale bereik. Korte uitschieters kunnen voorkomen; een verandering die aanhoudt is relevanter."),
    element("p", "", "Rusthartslag is Garmins voortschrijdende gemiddelde over 7 dagen. Nachtelijke HRV is de variatie tussen hartslagen tijdens je slaap; die kan per nacht schommelen."),
  );
  details.append(body);
  return details;
}

function buildDataTable(initialDays) {
  const details = element("details", "data-details");
  details.open = false;
  const summary = element("summary", "", "Bekijk de cijfers");
  const panel = element("div", "table-panel");
  details.append(summary, panel);
  const update = () => {
    if (details.open === true) {
      renderTable(panel, initialDays());
    } else {
      panel.replaceChildren();
    }
  };
  return { details, update };
}

// Renders the decrypted page. `unmount()` removes every handler and rendered
// value so locking the page also clears its chart, table and summaries.
export function mountStatusView(payload, elements, options = {}) {
  const maximum = historyMonths(payload.days);
  const ranges = rangeOptions(maximum);
  const storedMonths = Number.isSafeInteger(options.months) ? options.months : 4;
  let months = nearestRange(ranges, Math.min(maximum, Math.max(1, storedMonths))).months;
  let visible = sliceWindow(payload.days, months);
  let bounds = windowBounds(payload.days, months);
  let chart = null;
  const listeners = new AbortController();
  const { signal } = listeners;

  const page = element("div", "status-view");
  const focus = element("section", "focus-card");
  const { tabs, buttons } = createTabs(payload.days, selectMarker, signal);
  const headline = element("div", "focus-summary");
  const chartRoot = element("div", "focus-chart");
  chartRoot.id = "marker-chart";
  chartRoot.setAttribute("role", "tabpanel");
  const rangesRoot = element("div", "range-pills");
  rangesRoot.setAttribute("role", "radiogroup");
  rangesRoot.setAttribute("aria-label", "Kies een periode");
  const legendRoot = element("div", "legend-slot");
  const chartControls = element("div", "chart-controls");
  chartControls.append(rangesRoot, legendRoot);
  focus.append(tabs, headline, chartRoot, chartControls);

  const otherMarker = element("section", "other-marker");
  otherMarker.setAttribute("aria-label", "Andere meting");
  const otherMarkerButton = createOtherMarker(selectMarker, signal);
  otherMarker.append(otherMarkerButton);
  const explainer = buildExplainer();
  const table = buildDataTable(() => visible);
  page.append(focus, otherMarker, explainer, table.details);
  elements.root.replaceChildren(page);

  table.details.addEventListener("toggle", table.update, { signal });

  const rangeButtons = [];
  for (const option of ranges) {
    const button = element("button", "range-pill", option.label);
    button.type = "button";
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(option.months === months));
    button.setAttribute("aria-label", option.label === "Alles" ? `Alles, ${maximum} maanden` : `${option.months} maanden`);
    button.tabIndex = option.months === months ? 0 : -1;
    button.addEventListener("click", () => chooseRange(option), { signal });
    button.addEventListener("keydown", (event) => {
      const offset = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
      if (!offset) return;
      event.preventDefault();
      const index = rangeButtons.indexOf(button);
      const nextIndex = (index + offset + ranges.length) % ranges.length;
      chooseRange(ranges[nextIndex]);
      rangeButtons[nextIndex].focus();
    }, { signal });
    rangeButtons.push(button);
    rangesRoot.append(button);
  }

  function updateChart() {
    visible = sliceWindow(payload.days, months);
    bounds = windowBounds(payload.days, months);
    chart?.update(visible, bounds, months);
    if (table.details.open === true) table.update();
  }

  function chooseRange(option) {
    months = option.months;
    const selectedIndex = ranges.indexOf(option);
    for (let index = 0; index < rangeButtons.length; index += 1) {
      const selected = index === selectedIndex;
      rangeButtons[index].setAttribute("aria-checked", String(selected));
      rangeButtons[index].tabIndex = selected ? 0 : -1;
    }
    updateChart();
    options.onMonthsChange?.(months);
  }

  function selectMarker(name) {
    if (!MARKERS[name]) return;
    for (const [tabName, button] of Object.entries(buttons)) {
      const selected = tabName === name;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    chartRoot.setAttribute("aria-labelledby", buttons[name].id);
    renderHeadline(headline, payload.days, name);
    renderOtherMarker(otherMarkerButton, payload.days, name);
    renderLegend(legendRoot, MARKERS[name].hasRules);
    chart?.destroy();
    chart = null;
    visible = sliceWindow(payload.days, months);
    bounds = windowBounds(payload.days, months);
    chart = createChartView(chartRoot, MARKERS[name].chart, payload.meta.api_start, visible, bounds, months);
  }

  selectMarker("resting");
  elements.updatedDate.textContent = formatDate(payload.meta.latest_date);

  const unmount = () => {
    listeners.abort();
    chart?.destroy();
    chart = null;
    payload = null;
    visible = [];
    bounds = null;
    elements.updatedDate.textContent = "";
    elements.root.replaceChildren();
  };

  return { maximum, months, unmount };
}
