"use strict";

const FEATURE_LABELS = {
  num__discharge_m3s: "Current discharge",
  num__discharge_3d_mean: "3-Day Average Flow",
  num__discharge_7d_mean: "7-Day Average Flow",
  num__discharge_change_1d: "Recent Flow Change",
  num__discharge_lag_1d: "Previous-Day Flow",
  num__discharge_lag_2d: "Flow (2 Days Prior)",
  num__precipitation_mm: "Current Rainfall",
  num__rainfall_lag_1d: "Recent Rainfall (1 Day)",
  num__rainfall_lag_2d: "Rainfall (2 Days Prior)",
  num__rainfall_lag_3d: "Rainfall (3 Days Prior)",
  num__rainfall_3d_sum: "3-Day Rainfall",
  num__rainfall_7d_sum: "7-Day Rainfall",
  num__humidity_mean_pct: "Mean Humidity",
  num__temp_max_c: "Max Temperature",
  num__temp_min_c: "Min Temperature",
  num__wind_speed_max_kmh: "Max Wind Speed",
  num__day_sin: "Time of year",
  num__day_cos: "Time of year",
  "cat__river_Deduru Oya": "River Basin: Deduru Oya",
  "cat__river_Gin Ganga": "River Basin: Gin Ganga",
  "cat__river_Kala Oya": "River Basin: Kala Oya",
  "cat__river_Kalu Ganga": "River Basin: Kalu Ganga",
  "cat__river_Kelani Ganga": "River Basin: Kelani Ganga",
  "cat__river_Mahaweli Ganga": "River Basin: Mahaweli Ganga",
  "cat__river_Nilwala Ganga": "River Basin: Nilwala Ganga",
  "cat__river_Walawe Ganga": "River Basin: Walawe Ganga",
};

const state = {
  metadata: null,
  perfFilter: "24-hour",
  mode: "auto",
  sessionForecasts: {},
  selectedMapRiver: null,
};

function el(id) {
  return document.getElementById(id);
}

function formatPct(val, decimals = 1) {
  return `${(val * 100).toFixed(decimals)}%`;
}

function humanizeFeature(name) {
  return FEATURE_LABELS[name] || name.replace(/^(num__|cat__river_)/, "");
}

function buildHistoryRows() {
  const tbody = el("historyTableBody");
  tbody.innerHTML = "";
  for (let lag = 1; lag <= 6; lag += 1) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <span class="history-day-label">Day t-${lag}</span>
        <span class="history-day-sub">${lag === 1 ? "Yesterday" : `${lag} days prior`}</span>
      </td>
      <td>
        <input
          type="number"
          id="rainLag${lag}"
          name="rain_lag_${lag}"
          step="0.1"
          min="0"
          max="1000"
          required
          placeholder="mm"
          aria-label="Rainfall at t-${lag} (mm)"
        >
      </td>
      <td>
        <input
          type="number"
          id="dischargeLag${lag}"
          name="discharge_lag_${lag}"
          step="0.01"
          min="0"
          max="50000"
          required
          placeholder="m³/s"
          aria-label="River discharge at t-${lag} (m³/s)"
        >
      </td>
    `;
    tbody.appendChild(tr);
  }
}

function setDefaultDate() {
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  el("observationDate").value = `${yyyy}-${mm}-${dd}`;
}

async function loadMetadata() {
  try {
    const res = await fetch("/api/metadata");
    if (!res.ok) throw new Error(`Failed to load metadata (${res.status})`);
    const meta = await res.json();
    state.metadata = meta;

    // Populate river dropdowns (both Automatic and Manual)
    const populateSelect = (selectId) => {
      const select = el(selectId);
      select.innerHTML = '<option value="">Select a river…</option>';
      meta.supported_rivers.forEach((river) => {
        const opt = document.createElement("option");
        opt.value = river;
        opt.textContent = river;
        select.appendChild(opt);
      });
    };
    populateSelect("riverSelect");
    populateSelect("autoRiverSelect");

    renderShapChart("shapChart24h", meta.shap_importance_24h, 6);
    renderShapChart("shapChart48h", meta.shap_importance_48h, 6);
    renderShapChart("shapAll24h", meta.shap_importance_24h, meta.shap_importance_24h.length, true);
    renderShapChart("shapAll48h", meta.shap_importance_48h, meta.shap_importance_48h.length, true);
    renderOverallMetrics(meta.final_test_metrics);
    renderPerRiverTable(meta.per_river_test_results, state.perfFilter);
    initLeafletRiverMap();
  } catch (err) {
    const banner = el("formErrorBanner");
    banner.textContent = `Unable to load model metadata from backend: ${err.message}`;
    banner.classList.remove("hidden");
  }
}

function updateSelectedRiverThreshold() {
  const river = el("riverSelect").value;
  const target = el("selectedRiverThreshold");
  if (!river || !state.metadata) {
    target.textContent = "Select a river to view";
    return;
  }
  const thresh = state.metadata.river_high_flow_thresholds[river];
  target.textContent = `${thresh.toFixed(2)} m³/s`;
}

function updateAutoRiverDetails() {
  const river = el("autoRiverSelect").value;
  const threshEl = el("autoSelectedRiverThreshold");
  const proxyEl = el("autoSelectedProxy");
  const asOfEl = el("autoDataAsOf");
  if (!river || !state.metadata) {
    threshEl.textContent = "Select a river";
    proxyEl.textContent = "—";
    if (asOfEl) asOfEl.textContent = "Latest available on forecast";
    return;
  }
  const thresh = state.metadata.river_high_flow_thresholds[river];
  threshEl.textContent = `${thresh.toFixed(2)} m³/s`;
  const loc = state.metadata.river_locations && state.metadata.river_locations[river];
  if (loc) {
    proxyEl.textContent = loc.weather_proxy_city;
  } else {
    proxyEl.textContent = "—";
  }
  if (asOfEl) asOfEl.textContent = "Latest available on forecast";
}

function setPredictionMode(mode) {
  state.mode = mode;
  const isAuto = mode === "auto";
  el("modeAutoBtn").classList.toggle("active", isAuto);
  el("modeManualBtn").classList.toggle("active", !isAuto);
  el("modeAutoBtn").setAttribute("aria-selected", String(isAuto));
  el("modeManualBtn").setAttribute("aria-selected", String(!isAuto));
  el("autoModePanel").classList.toggle("hidden", !isAuto);
  el("manualModePanel").classList.toggle("hidden", isAuto);
}

function renderShapChart(containerId, rows, limit = 6, showRaw = false) {
  const container = el(containerId);
  if (!container) return;
  container.innerHTML = "";
  const visibleRows = rows.slice(0, limit);
  const maxVal = Math.max(...rows.map((r) => r.mean_absolute_shap), 0.0001);

  visibleRows.forEach((row) => {
    const pct = (row.mean_absolute_shap / maxVal) * 100;
    const item = document.createElement("div");
    item.className = "bar-row";
    const friendly = humanizeFeature(row.feature);
    const labelText = showRaw ? `${friendly} (${row.feature})` : friendly;
    item.innerHTML = `
      <span class="bar-label" title="${row.feature}">${labelText}</span>
      <div class="bar-track" aria-hidden="true">
        <div class="bar-fill" style="width: ${pct.toFixed(1)}%"></div>
      </div>
      <span class="bar-val">${row.mean_absolute_shap.toFixed(3)}</span>
    `;
    container.appendChild(item);
  });
}

function renderOverallMetrics(metrics) {
  const grid = el("overallMetricsGrid");
  grid.innerHTML = "";
  metrics.forEach((m) => {
    const card = document.createElement("article");
    card.className = "card metric-summary-card";
    card.innerHTML = `
      <h3>${m.forecast_horizon} Model (Threshold ${m.threshold.toFixed(2)})</h3>
      <div class="kpi-row">
        <div class="kpi-box" title="When the model predicts high-flow risk, how often is it correct?"><span>Precision</span><strong>${formatPct(m.precision)}</strong></div>
        <div class="kpi-box" title="Of actual high-flow cases, how many did the model identify?"><span>Recall</span><strong>${formatPct(m.recall)}</strong></div>
        <div class="kpi-box" title="A balance between precision and recall"><span>F1 Score</span><strong>${formatPct(m.f1_score)}</strong></div>
        <div class="kpi-box" title="How well the model separates high-flow and normal cases across thresholds"><span>PR-AUC</span><strong>${m.pr_auc.toFixed(4)}</strong></div>
      </div>
      <p class="confusion-line">
        Confusion Matrix — TP: <strong>${m.true_positives}</strong>,
        FP: <strong>${m.false_positives}</strong>,
        TN: <strong>${m.true_negatives}</strong>,
        FN: <strong>${m.false_negatives}</strong>
      </p>
    `;
    grid.appendChild(card);
  });
}

function renderPerRiverTable(rows, filter) {
  const tbody = el("perRiverTableBody");
  tbody.innerHTML = "";
  const filtered = filter === "all" ? rows : rows.filter((r) => r.horizon === filter);

  filtered.forEach((r) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${r.river}</strong></td>
      <td>${r.horizon}</td>
      <td>${r.samples}</td>
      <td>${r.actual_positives}</td>
      <td>${r.predicted_positives}</td>
      <td>${formatPct(r.precision)}</td>
      <td>${formatPct(r.recall)}</td>
      <td>${formatPct(r.f1)}</td>
      <td>${r.pr_auc.toFixed(4)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function clearFieldErrors() {
  el("formErrorBanner").classList.add("hidden");
  el("formErrorBanner").textContent = "";
  document.querySelectorAll("[aria-invalid='true']").forEach((node) => {
    node.removeAttribute("aria-invalid");
  });
  document.querySelectorAll(".field-error").forEach((node) => {
    node.textContent = "";
  });
}

function setFieldError(inputId, errorId, message) {
  const input = el(inputId);
  if (input) input.setAttribute("aria-invalid", "true");
  if (errorId && el(errorId)) el(errorId).textContent = message;
}

function validateAndCollectPayload() {
  clearFieldErrors();
  const errors = [];

  const river = el("riverSelect").value.trim();
  if (!river) {
    setFieldError("riverSelect", "riverError", "Please select one of the eight supported rivers.");
    errors.push("River basin is required.");
  }

  const obsDate = el("observationDate").value;
  if (!obsDate) {
    setFieldError("observationDate", "dateError", "Please select an observation date.");
    errors.push("Observation date is required.");
  }

  const readNum = (inputId, errorId, label, min, max) => {
    const raw = el(inputId).value.trim();
    if (raw === "") {
      if (errorId) setFieldError(inputId, errorId, `${label} is required.`);
      else el(inputId).setAttribute("aria-invalid", "true");
      errors.push(`${label} is required.`);
      return null;
    }
    const val = Number(raw);
    if (!Number.isFinite(val) || val < min || val > max) {
      const msg = `${label} must be between ${min} and ${max}.`;
      if (errorId) setFieldError(inputId, errorId, msg);
      else el(inputId).setAttribute("aria-invalid", "true");
      errors.push(msg);
      return null;
    }
    return val;
  };

  const tempMax = readNum("tempMax", "tempMaxError", "Maximum temperature", -10, 55);
  const tempMin = readNum("tempMin", "tempMinError", "Minimum temperature", -10, 50);
  const precipNow = readNum("precipNow", "precipNowError", "Current precipitation", 0, 1000);
  const windMax = readNum("windMax", "windMaxError", "Maximum wind speed", 0, 300);
  const humidity = readNum("humidityMean", "humidityError", "Mean humidity", 0, 100);
  const dischargeNow = readNum("dischargeNow", "dischargeNowError", "Current river discharge", 0, 50000);

  if (tempMax !== null && tempMin !== null && tempMin > tempMax) {
    setFieldError("tempMin", "tempMinError", "Minimum temperature cannot exceed maximum temperature.");
    errors.push("Minimum temperature cannot exceed maximum temperature.");
  }

  const precipHist = [];
  const dischargeHist = [];
  for (let lag = 1; lag <= 6; lag += 1) {
    const p = readNum(`rainLag${lag}`, null, `Rainfall at t-${lag}`, 0, 1000);
    const q = readNum(`dischargeLag${lag}`, null, `Discharge at t-${lag}`, 0, 50000);
    if (p !== null) precipHist.push(p);
    if (q !== null) dischargeHist.push(q);
  }

  if (errors.length > 0) {
    const banner = el("formErrorBanner");
    banner.textContent = `Please fix ${errors.length} input issue${errors.length > 1 ? "s" : ""}: ${errors[0]}`;
    banner.classList.remove("hidden");
    return null;
  }

  return {
    river,
    observation_date: obsDate,
    temp_max_c: tempMax,
    temp_min_c: tempMin,
    precipitation_mm: precipNow,
    wind_speed_max_kmh: windMax,
    humidity_mean_pct: humidity,
    discharge_m3s: dischargeNow,
    precipitation_history: precipHist,
    discharge_history: dischargeHist,
  };
}

function renderHorizonCard(suffix, pred) {
  const card = el(`card${suffix}`);
  const badge = el(`badge${suffix}`);
  const probEl = el(`prob${suffix}`);
  const bar = el(`bar${suffix}`);
  const marker = el(`marker${suffix}`);
  const threshEl = el(`thresh${suffix}`);

  const pct = pred.probability * 100;
  const threshPct = pred.probability_threshold * 100;

  card.classList.toggle("is-high-flow", pred.high_flow_predicted);
  card.classList.toggle("is-normal-flow", !pred.high_flow_predicted);

  const labelText = pred.high_flow_predicted
    ? "High-Flow Risk Flagged"
    : "High-Flow Risk Not Flagged";

  badge.textContent = labelText;
  badge.className = `risk-pill ${pred.high_flow_predicted ? "high" : "normal"}`;

  probEl.textContent = `${pct.toFixed(1)}%`;
  bar.style.width = "0%";
  bar.className = `prob-bar-fill ${pred.high_flow_predicted ? "high" : "normal"}`;
  marker.style.left = `calc(${threshPct.toFixed(1)}% - 1.5px)`;
  bar.dataset.targetWidth = `${Math.min(100, Math.max(0, pct)).toFixed(1)}%`;

  const statusTextEl = el(`statusText${suffix}`);
  if (statusTextEl) {
    statusTextEl.textContent = pred.high_flow_predicted
      ? `Meets or exceeds ${threshPct.toFixed(0)}% threshold`
      : `Below ${threshPct.toFixed(0)}% threshold`;
  }

  threshEl.textContent = `${threshPct.toFixed(0)}% (${pred.probability_threshold.toFixed(2)})`;
}

function formatDisplayDate(isoDate) {
  if (!isoDate) return "—";
  const parts = String(isoDate).split("-");
  if (parts.length !== 3) return isoDate;
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function renderResults(data, { isAuto = false } = {}) {
  const formattedDate = formatDisplayDate(data.observation_date);
  el("resultsHeading").textContent = data.river;
  el("resultsContextLine").textContent = `Data as of ${formattedDate}`;

  const p24 = data.predictions["24-hour"];
  const p48 = data.predictions["48-hour"];
  const flaggedCount = Number(p24.high_flow_predicted) + Number(p48.high_flow_predicted);
  const summaryEl = el("combinedSummaryBanner");
  if (summaryEl) {
    if (flaggedCount === 2) {
      summaryEl.textContent = "High-flow risk was flagged in both forecast periods.";
      summaryEl.className = "combined-summary-banner flagged";
    } else if (flaggedCount === 1) {
      summaryEl.textContent = "High-flow risk was flagged in one forecast period.";
      summaryEl.className = "combined-summary-banner flagged";
    } else {
      summaryEl.textContent = "High-flow risk was not flagged in either forecast period.";
      summaryEl.className = "combined-summary-banner";
    }
  }

  renderHorizonCard("24h", p24);
  renderHorizonCard("48h", p48);

  const lag = isAuto && data.data_availability ? data.data_availability.data_lag_days : 0;
  const dateDisplay =
    isAuto && lag > 0
      ? `${formattedDate} (${lag} day${lag === 1 ? "" : "s"} prior to today)`
      : formattedDate;

  el("resRiverName").textContent = data.river;
  el("resObsDate").textContent = dateDisplay;
  el("resRiverThreshold").textContent = `${data.river_high_flow_threshold_m3s.toFixed(2)} m³/s`;
  el("resCurrentDischarge").textContent = `${data.current_discharge_m3s.toFixed(2)} m³/s`;
  el("resWeatherProxy").textContent = isAuto ? data.weather_proxy_city : "Manual entry";

  if (isAuto && el("autoDataAsOf")) {
    el("autoDataAsOf").textContent = formattedDate;
  }

  el("resDischargeComparison").textContent = data.current_exceeds_high_flow_threshold
    ? `Current modelled discharge (${data.current_discharge_m3s.toFixed(2)} m³/s) is at or above ${data.river}'s historical high-flow reference (${data.river_high_flow_threshold_m3s.toFixed(2)} m³/s).`
    : `Current modelled discharge (${data.current_discharge_m3s.toFixed(2)} m³/s) is below ${data.river}'s historical high-flow reference (${data.river_high_flow_threshold_m3s.toFixed(2)} m³/s).`;

  const detailsCard = el("autoDataDetails");
  if (isAuto) {
    const lag = data.data_availability.data_lag_days;
    el("autoDelayNotice").innerHTML = lag === 0
      ? `<strong>Observation Date Notice:</strong> Using complete overlapping records for <strong>${formattedDate}</strong>.`
      : `<strong>Archive Reporting Delay Notice:</strong> Latest complete overlapping observation date across both APIs is <strong>${formattedDate}</strong> (${lag} day${lag === 1 ? "" : "s"} prior to ${data.data_availability.reference_today}).`;

    el("provObsDate").textContent = `${formattedDate} (${data.observation_date})`;
    el("provDateRange").textContent = `${data.retrieved_date_range.start_date} to ${data.retrieved_date_range.end_date}`;
    el("provWeatherProxy").textContent = `${data.weather_proxy_city} (${data.weather_coordinates.latitude.toFixed(4)}, ${data.weather_coordinates.longitude.toFixed(4)})`;
    el("provRiverCoords").textContent = `${data.river_coordinates.latitude.toFixed(3)}, ${data.river_coordinates.longitude.toFixed(3)}`;
    el("provWeatherSource").textContent = "Open-Meteo Historical Weather Archive";
    el("provDischargeSource").textContent = "Open-Meteo Flood API / GloFAS modelled discharge";

    const raw = data.retrieved_raw_inputs;
    el("provRawInputs").innerHTML = `
      <div><dt>Max Temp</dt><dd>${Number(raw.temp_max_c).toFixed(1)} °C</dd></div>
      <div><dt>Min Temp</dt><dd>${Number(raw.temp_min_c).toFixed(1)} °C</dd></div>
      <div><dt>Precipitation</dt><dd>${Number(raw.precipitation_mm).toFixed(1)} mm</dd></div>
      <div><dt>Max Wind</dt><dd>${Number(raw.wind_speed_max_kmh).toFixed(1)} km/h</dd></div>
      <div><dt>Mean Humidity</dt><dd>${Number(raw.humidity_mean_pct).toFixed(1)} %</dd></div>
      <div><dt>GloFAS Discharge</dt><dd>${Number(raw.discharge_m3s).toFixed(2)} m³/s</dd></div>
    `;
    detailsCard.classList.remove("hidden");
  } else {
    detailsCard.classList.add("hidden");
  }

  const resultsSection = el("results");
  resultsSection.classList.remove("hidden");
  resultsSection.classList.remove("is-revealed");
  void resultsSection.offsetWidth;
  resultsSection.classList.add("is-revealed");

  // Trigger smooth probability bar animation on next paint
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      ["bar24h", "bar48h"].forEach((id) => {
        const barEl = el(id);
        if (barEl && barEl.dataset.targetWidth) {
          barEl.style.width = barEl.dataset.targetWidth;
        }
      });
    });
  });

  resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function handleAutoSubmit(event) {
  event.preventDefault();
  el("autoErrorBanner").classList.add("hidden");
  el("autoRiverError").textContent = "";
  el("autoRiverSelect").removeAttribute("aria-invalid");

  const river = el("autoRiverSelect").value.trim();
  if (!river) {
    el("autoRiverSelect").setAttribute("aria-invalid", "true");
    el("autoRiverError").textContent = "Please select one of the eight supported rivers.";
    return;
  }

  const btn = el("submitAutoBtn");
  const spinner = el("autoSpinner");
  const statusText = el("autoStatusText");

  btn.disabled = true;
  spinner.classList.remove("hidden");
  statusText.textContent = "Preparing your forecast…";

  try {
    const res = await fetch("/api/predict/auto", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ river }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error("Forecast unavailable. We couldn't retrieve complete data for this river. Please try again or use Manual Forecast.");
    }

    renderResults(body, { isAuto: true });
    statusText.textContent = `Data as of ${formatDisplayDate(body.observation_date)}.`;
  } catch (_err) {
    el("autoErrorText").textContent =
      "Forecast unavailable. We couldn't retrieve complete data for this river. Please try again or use Manual Forecast.";
    el("autoErrorBanner").classList.remove("hidden");
    statusText.textContent = "";
  } finally {
    btn.disabled = false;
    spinner.classList.add("hidden");
  }
}

async function handleSubmit(event) {
  event.preventDefault();
  const payload = validateAndCollectPayload();
  if (!payload) return;

  const btn = el("submitPredictBtn");
  const spinner = el("submitSpinner");
  const statusText = el("formStatusText");

  btn.disabled = true;
  spinner.classList.remove("hidden");
  statusText.textContent = "Preparing your forecast…";

  try {
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const body = await res.json();
    if (!res.ok) {
      throw new Error("Forecast could not be generated from the entered measurements. Please check your inputs and try again.");
    }

    renderResults(body);
    statusText.textContent = "Forecast ready.";
  } catch (err) {
    const banner = el("formErrorBanner");
    banner.textContent = err.message || "Forecast could not be generated. Please check your inputs and try again.";
    banner.classList.remove("hidden");
    statusText.textContent = "";
  } finally {
    btn.disabled = false;
    spinner.classList.add("hidden");
  }
}

function fillSample(type) {
  clearFieldErrors();
  if (!el("riverSelect").value) {
    el("riverSelect").value = "Kelani Ganga";
  }
  updateSelectedRiverThreshold();

  if (type === "dry") {
    el("observationDate").value = "2026-02-15";
    el("tempMax").value = "31.0";
    el("tempMin").value = "23.0";
    el("precipNow").value = "2.0";
    el("windMax").value = "12.0";
    el("humidityMean").value = "72.0";
    el("dischargeNow").value = "65.0";
    const rain = [0.0, 1.5, 0.0, 0.0, 3.0, 1.0];
    const disc = [68.0, 70.0, 71.0, 72.0, 75.0, 74.0];
    for (let i = 1; i <= 6; i += 1) {
      el(`rainLag${i}`).value = rain[i - 1];
      el(`dischargeLag${i}`).value = disc[i - 1];
    }
  } else {
    el("observationDate").value = "2026-05-20";
    el("tempMax").value = "28.5";
    el("tempMin").value = "24.0";
    el("precipNow").value = "115.0";
    el("windMax").value = "28.0";
    el("humidityMean").value = "94.0";
    el("dischargeNow").value = "360.0";
    const rain = [85.0, 62.0, 48.0, 35.0, 22.0, 18.0];
    const disc = [310.0, 265.0, 220.0, 180.0, 145.0, 120.0];
    for (let i = 1; i <= 6; i += 1) {
      el(`rainLag${i}`).value = rain[i - 1];
      el(`dischargeLag${i}`).value = disc[i - 1];
    }
  }
}

function setupControls() {
  // Mobile nav
  const toggle = el("navToggle");
  const nav = el("primaryNav");
  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      nav.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    });
  });

  // Mode switching (Automatic vs Manual)
  el("modeAutoBtn").addEventListener("click", () => setPredictionMode("auto"));
  el("modeManualBtn").addEventListener("click", () => setPredictionMode("manual"));

  const openManualBtn = el("openManualFallbackBtn");
  if (openManualBtn) {
    openManualBtn.addEventListener("click", () => {
      const selected = el("autoRiverSelect").value;
      if (selected) {
        el("riverSelect").value = selected;
        updateSelectedRiverThreshold();
      }
      setPredictionMode("manual");
      el("predict").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  // River threshold preview
  el("riverSelect").addEventListener("change", updateSelectedRiverThreshold);
  el("autoRiverSelect").addEventListener("change", updateAutoRiverDetails);

  // Form events
  el("autoPredictionForm").addEventListener("submit", handleAutoSubmit);
  el("predictionForm").addEventListener("submit", handleSubmit);
  el("fillDrySample").addEventListener("click", () => fillSample("dry"));
  el("fillHighFlowSample").addEventListener("click", () => fillSample("high"));
  el("resetFormBtn").addEventListener("click", () => {
    el("predictionForm").reset();
    setDefaultDate();
    clearFieldErrors();
    updateSelectedRiverThreshold();
    el("results").classList.add("hidden");
    el("formStatusText").textContent = "";
  });
  el("newPredictionBtn").addEventListener("click", () => {
    el("predict").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  // SHAP horizon switcher
  document.querySelectorAll("[data-shap-horizon]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-shap-horizon]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const mode = btn.dataset.shapHorizon;
      const grid = el("shapGrid");
      el("shapCard24h").classList.toggle("hidden", mode === "48h");
      el("shapCard48h").classList.toggle("hidden", mode === "24h");
      grid.classList.toggle("single-col", mode !== "both");
    });
  });

  // Per-river performance filter
  document.querySelectorAll("[data-perf-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-perf-filter]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.perfFilter = btn.dataset.perfFilter;
      if (state.metadata) {
        renderPerRiverTable(state.metadata.per_river_test_results, state.perfFilter);
      }
    });
  });
}

function initSlideshow() {
  const container = el("heroSlideshow");
  const dotsWrap = el("slideDots");
  if (!container || !dotsWrap) return;

  const slides = Array.from(container.querySelectorAll(".slide"));
  if (slides.length === 0) return;

  let current = 0;

  dotsWrap.innerHTML = "";
  const dots = slides.map((_, idx) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `slide-dot${idx === 0 ? " active" : ""}`;
    dot.setAttribute("role", "tab");
    dot.setAttribute("aria-selected", idx === 0 ? "true" : "false");
    dot.setAttribute("aria-label", `Show photograph ${idx + 1} of ${slides.length}`);
    dot.addEventListener("click", () => showSlide(idx));
    dotsWrap.appendChild(dot);
    return dot;
  });

  function showSlide(index) {
    current = (index + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle("active", i === current));
    dots.forEach((d, i) => {
      d.classList.toggle("active", i === current);
      d.setAttribute("aria-selected", i === current ? "true" : "false");
    });
    const heroInfoBtn = el("heroImageInfoBtn");
    const activeSlide = slides[current];
    if (heroInfoBtn && activeSlide && activeSlide.dataset.imgKey) {
      heroInfoBtn.dataset.imgKey = activeSlide.dataset.imgKey;
    }
  }

  const prevBtn = el("slidePrev");
  const nextBtn = el("slideNext");
  if (prevBtn) prevBtn.addEventListener("click", () => showSlide(current - 1));
  if (nextBtn) nextBtn.addEventListener("click", () => showSlide(current + 1));

  document.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (e.target && e.target.isContentEditable)) {
      return;
    }
    const modal = el("imageInfoModal");
    if (modal && !modal.classList.contains("hidden")) return;
    if (e.key === "ArrowLeft") showSlide(current - 1);
    if (e.key === "ArrowRight") showSlide(current + 1);
  });
}

function getPreviousCompletedUtcDate(daysBack = 1) {
  const d = new Date(Date.now() - daysBack * 86400000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function initLeafletRiverMap() {
  const mapEl = el("leafletRiverMap");
  if (!mapEl || typeof L === "undefined" || !state.metadata || !state.metadata.river_locations) return;

  const DEFAULT_CENTER = [7.87, 80.7];
  const DEFAULT_ZOOM = 8;

  const map = L.map(mapEl, {
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
    minZoom: 6,
    maxZoom: 12,
  });

  // Normal natural geographical map (never dark-inverted)
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  }).addTo(map);

  // River reference markers layer
  const markersLayer = L.layerGroup().addTo(map);
  const markersByRiver = {};

  function highlightMarker(selectedRiver) {
    Object.entries(markersByRiver).forEach(([name, m]) => {
      if (name === selectedRiver) {
        m.setStyle({
          radius: 11,
          color: "#0c2d48",
          weight: 3,
          fillColor: "#0f766e",
          fillOpacity: 1,
        });
        m.bringToFront();
      } else {
        m.setStyle({
          radius: 8,
          color: "#ffffff",
          weight: 2,
          fillColor: "#2563eb",
          fillOpacity: 0.9,
        });
      }
    });
  }

  Object.entries(state.metadata.river_locations).forEach(([river, info]) => {
    const { latitude, longitude } = info.river_coordinates;
    const marker = L.circleMarker([latitude, longitude], {
      radius: 8,
      color: "#ffffff",
      weight: 2,
      fillColor: "#2b6cb0",
      fillOpacity: 0.92,
    });

    marker.bindTooltip(river, { direction: "top", offset: [0, -6] });
    marker.on("click", () => {
      highlightMarker(river);
      selectEnvironmentalRiver(river);
    });

    marker.addTo(markersLayer);
    markersByRiver[river] = marker;
  });

  // Automatically select Mahaweli Ganga on initial map load
  const defaultRiver = markersByRiver["Mahaweli Ganga"]
    ? "Mahaweli Ganga"
    : Object.keys(markersByRiver)[0];
  if (defaultRiver) {
    highlightMarker(defaultRiver);
    selectEnvironmentalRiver(defaultRiver);
  }

  // NASA GIBS IMERG_Precipitation_Rate (Daily P1D, mm/hr, GoogleMapsCompatible_Level6)
  const yesterdayUtc = getPreviousCompletedUtcDate(1);
  const gibsUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/${yesterdayUtc}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`;
  const rainfallLayer = L.tileLayer(gibsUrl, {
    maxNativeZoom: 6,
    maxZoom: 12,
    tileSize: 256,
    opacity: 0.65,
    attribution: "NASA GIBS / GPM IMERG",
  });

  let tileErrorSeen = false;
  rainfallLayer.on("tileerror", () => {
    if (!tileErrorSeen) {
      tileErrorSeen = true;
      const errEl = el("rainfallErrorNote");
      if (errEl) errEl.classList.remove("hidden");
    }
  });

  const rainToggle = el("toggleRainfallLayer");
  const rainNotice = el("rainfallNotice");
  const rainDateLabel = el("rainfallDateLabel");
  if (rainDateLabel) {
    rainDateLabel.textContent = `Previous Completed Day (UTC): ${formatDisplayDate(yesterdayUtc)} (${yesterdayUtc})`;
  }
  if (rainToggle) {
    rainToggle.addEventListener("change", () => {
      if (rainToggle.checked) {
        tileErrorSeen = false;
        const errEl = el("rainfallErrorNote");
        if (errEl) errEl.classList.add("hidden");
        rainfallLayer.addTo(map);
        if (rainNotice) rainNotice.classList.remove("hidden");
      } else {
        map.removeLayer(rainfallLayer);
        if (rainNotice) rainNotice.classList.add("hidden");
      }
    });
  }

  const markersToggle = el("toggleRiverMarkers");
  if (markersToggle) {
    markersToggle.addEventListener("change", () => {
      if (markersToggle.checked) {
        markersLayer.addTo(map);
      } else {
        map.removeLayer(markersLayer);
      }
    });
  }

  const resetBtn = el("resetMapViewBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => map.setView(DEFAULT_CENTER, DEFAULT_ZOOM));
  }

  const openForecastBtn = el("mapSelectForecastBtn");
  if (openForecastBtn) {
    openForecastBtn.addEventListener("click", () => {
      if (!state.selectedMapRiver) return;
      el("autoRiverSelect").value = state.selectedMapRiver;
      updateAutoRiverDetails();
      el("riverSelect").value = state.selectedMapRiver;
      updateSelectedRiverThreshold();
      setPredictionMode("auto");
      el("predict").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
}

let mapSelectionToken = 0;
const imergRainfallCache = new Map();

function toUsDateString(isoDate) {
  const [yyyy, mm, dd] = isoDate.split("-");
  return `${mm}/${dd}/${yyyy}`;
}

async function fetchYesterdayRiverDischarge(lat, lon, yesterdayUtc) {
  try {
    const url = new URL("https://flood-api.open-meteo.com/v1/flood");
    url.searchParams.set("latitude", String(lat));
    url.searchParams.set("longitude", String(lon));
    url.searchParams.set("daily", "river_discharge");
    url.searchParams.set("start_date", yesterdayUtc);
    url.searchParams.set("end_date", yesterdayUtc);
    url.searchParams.set("timezone", "GMT");

    const res = await fetch(url.toString());
    if (!res.ok) return null;
    const payload = await res.json();
    const times = payload.daily && payload.daily.time;
    const vals = payload.daily && payload.daily.river_discharge;
    if (!Array.isArray(times) || !Array.isArray(vals)) return null;

    const idx = times.indexOf(yesterdayUtc);
    if (idx === -1 || vals[idx] === null || vals[idx] === undefined) return null;
    const num = Number(vals[idx]);
    return Number.isFinite(num) ? num : null;
  } catch (_err) {
    return null;
  }
}

async function fetchYesterdayNasaImergRainfall(lat, lon, yesterdayUtc) {
  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}:${yesterdayUtc}`;
  if (imergRainfallCache.has(cacheKey)) {
    return imergRainfallCache.get(cacheKey);
  }

  try {
    const usDate = toUsDateString(yesterdayUtc);
    const halfCell = 0.05;
    const geometry = {
      type: "Polygon",
      coordinates: [[
        [Number((lon - halfCell).toFixed(4)), Number((lat - halfCell).toFixed(4))],
        [Number((lon + halfCell).toFixed(4)), Number((lat - halfCell).toFixed(4))],
        [Number((lon + halfCell).toFixed(4)), Number((lat + halfCell).toFixed(4))],
        [Number((lon - halfCell).toFixed(4)), Number((lat + halfCell).toFixed(4))],
        [Number((lon - halfCell).toFixed(4)), Number((lat - halfCell).toFixed(4))],
      ]],
    };

    const submitUrl = new URL("https://climateserv.servirglobal.net/api/submitDataRequest/");
    submitUrl.searchParams.set("datatype", "227");
    submitUrl.searchParams.set("ensemble", "false");
    submitUrl.searchParams.set("begintime", usDate);
    submitUrl.searchParams.set("endtime", usDate);
    submitUrl.searchParams.set("intervaltype", "0");
    submitUrl.searchParams.set("operationtype", "5");
    submitUrl.searchParams.set("dateType_Category", "default");
    submitUrl.searchParams.set("isZip_CurrentDataType", "false");
    submitUrl.searchParams.set("geometry", JSON.stringify(geometry));

    const submitRes = await fetch(submitUrl.toString());
    if (!submitRes.ok) return null;
    const submitJson = await submitRes.json();
    const jobId = Array.isArray(submitJson) ? submitJson[0] : null;
    if (!jobId) return null;

    let completed = false;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const progRes = await fetch(
        `https://climateserv.servirglobal.net/api/getDataRequestProgress/?id=${encodeURIComponent(jobId)}`
      );
      if (!progRes.ok) return null;
      const progJson = await progRes.json();
      const pct = Array.isArray(progJson) ? Number(progJson[0]) : -1;
      if (pct >= 100) {
        completed = true;
        break;
      }
      if (pct < 0) return null;
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    if (!completed) return null;

    const dataRes = await fetch(
      `https://climateserv.servirglobal.net/api/getDataFromRequest/?id=${encodeURIComponent(jobId)}`
    );
    if (!dataRes.ok) return null;
    const dataJson = await dataRes.json();
    const rows = Array.isArray(dataJson && dataJson.data) ? dataJson.data : [];
    const match = rows.find((row) => row && (row.date === usDate || row.isodate === usDate));
    const avg = match && match.value ? Number(match.value.avg) : NaN;
    const result = Number.isFinite(avg) && avg >= 0 ? avg : null;
    imergRainfallCache.set(cacheKey, result);
    return result;
  } catch (_err) {
    return null;
  }
}

async function selectEnvironmentalRiver(river) {
  const token = ++mapSelectionToken;
  state.selectedMapRiver = river;
  const loc = state.metadata && state.metadata.river_locations && state.metadata.river_locations[river];

  el("mapRiverName").textContent = river;
  const areaEl = el("mapAreaSubtitle");
  if (areaEl && loc) {
    areaEl.textContent = `${loc.weather_proxy_city} area`;
    areaEl.classList.remove("hidden");
  }
  if (loc) {
    el("mapRiverCoords").textContent =
      `Approximate location: ${loc.river_coordinates.latitude.toFixed(3)}°N, ${loc.river_coordinates.longitude.toFixed(3)}°E`;
  }

  const aboutBlock = el("mapAboutBlock");
  if (aboutBlock) {
    el("mapAboutLocationText").textContent =
      `FloodCast uses this location to represent the ${river} in its research model.`;
    aboutBlock.classList.remove("hidden");
  }

  const btn = el("mapSelectForecastBtn");
  if (btn) btn.disabled = false;

  const yBlock = el("mapYesterdayBlock");
  const dischargeItem = el("mapDischargeItem");
  const rainfallItem = el("mapRainfallItem");
  const qEl = el("mapModelledDischarge");
  const rEl = el("mapImergRainfall");
  if (yBlock) yBlock.classList.add("hidden");
  if (dischargeItem) dischargeItem.classList.add("hidden");
  if (rainfallItem) rainfallItem.classList.add("hidden");
  if (!loc) return;

  const yesterdayUtc = getPreviousCompletedUtcDate(1);
  const { latitude, longitude } = loc.river_coordinates;

  const [dischargeVal, rainfallVal] = await Promise.all([
    fetchYesterdayRiverDischarge(latitude, longitude, yesterdayUtc),
    fetchYesterdayNasaImergRainfall(latitude, longitude, yesterdayUtc),
  ]);

  if (token !== mapSelectionToken) return;

  let hasAnyData = false;
  if (dischargeVal !== null && qEl && dischargeItem) {
    qEl.textContent = `${dischargeVal.toFixed(2)} m³/s`;
    dischargeItem.classList.remove("hidden");
    hasAnyData = true;
  }
  if (rainfallVal !== null && rEl && rainfallItem) {
    rEl.textContent = `${rainfallVal.toFixed(2)} mm`;
    rainfallItem.classList.remove("hidden");
    hasAnyData = true;
  }

  if (hasAnyData && yBlock) {
    el("mapPrevDayHeading").textContent = `Yesterday — ${formatDisplayDate(yesterdayUtc)}`;
    yBlock.classList.remove("hidden");
  }
}

function initThemeToggle() {
  const btn = el("themeToggle");
  const icon = el("themeToggleIcon");
  const text = el("themeToggleText");
  if (!btn || !icon || !text) return;

  const apply = (theme) => {
    const isDark = theme !== "light";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    icon.innerHTML = isDark ? "&#9728;&#65039;" : "&#127769;";
    text.textContent = isDark ? "Light" : "Dark";
    btn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    btn.setAttribute("aria-pressed", String(isDark));
    try {
      localStorage.setItem("floodcast_theme", isDark ? "dark" : "light");
    } catch (_e) {
      // Ignore storage restrictions
    }
  };

  apply(document.documentElement.dataset.theme || "dark");
  btn.addEventListener("click", () => {
    const current = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    apply(current === "dark" ? "light" : "dark");
  });
}

function initScrollReveals() {
  const targets = document.querySelectorAll("[data-reveal]");
  if (!targets.length) return;
  if (!("IntersectionObserver" in window)) {
    targets.forEach((t) => t.classList.add("is-visible"));
    return;
  }
  const obs = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          obs.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.1 }
  );
  targets.forEach((t) => obs.observe(t));
}

const IMAGE_ATTRIBUTIONS = {
  flood_ai_aerial_damage: {
    badge: "AI-Generated Illustration",
    title: "Aerial Flood Damage Illustration",
    creator: "AI-generated illustrative image created using OpenAI.",
    sourceText: "FloodCast LK",
    sourceUrl: null,
    licenceText: "AI-generated illustration for FloodCast LK (does not depict a verified real-world event)",
    licenceUrl: null,
  },
  flood_ai_village: {
    badge: "AI-Generated Illustration",
    title: "Flooded Tropical Village Illustration",
    creator: "AI-generated illustrative image created using OpenAI.",
    sourceText: "FloodCast LK",
    sourceUrl: null,
    licenceText: "AI-generated illustration for FloodCast LK (does not depict a verified real-world event)",
    licenceUrl: null,
  },
  flood_people_bus_bike: {
    badge: "Flood Photograph",
    title: "People, bus and bike in rain and floodwater",
    creator: "trokilinochchi",
    sourceText: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:People,_bus_and_bike_in_rain_and_floodwater.jpg",
    licenceText: "Creative Commons Attribution 2.0 Generic (CC BY 2.0)",
    licenceUrl: "https://creativecommons.org/licenses/by/2.0",
  },
  flood_batticaloa_bridge: {
    badge: "Flood Photograph",
    title: "Flood in Batti (bridge)",
    creator: "Aravinda Rathnayaka",
    sourceText: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Flood_in_Batti_(bridge).jpg",
    licenceText: "Creative Commons Attribution 2.0 Generic (CC BY 2.0)",
    licenceUrl: "https://creativecommons.org/licenses/by/2.0",
  },
  flood_rescue_monsoon: {
    badge: "Flood Photograph",
    title: "Woman in Sri Lanka rescued during monsoon flooding",
    creator: "trokilinochchi",
    sourceText: "Wikimedia Commons",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Woman_in_Sri_Lanka_rescued_during_monsoon_flooding.jpg",
    licenceText: "Creative Commons Attribution 2.0 Generic (CC BY 2.0)",
    licenceUrl: "https://creativecommons.org/licenses/by/2.0",
  },
  flood_town_street: {
    badge: "Flood Photograph",
    title: "Flooded town street in Sri Lanka",
    creator: "Photographer not verified",
    sourceText: "User-supplied Sri Lanka flood photograph",
    sourceUrl: null,
    licenceText: "Licence not verified",
    licenceUrl: null,
  },
  flood_bicycle_commuter: {
    badge: "Flood Photograph",
    title: "Resident pushing a bicycle on a flooded road in Sri Lanka",
    creator: "Photographer not verified",
    sourceText: "User-supplied Sri Lanka flood photograph",
    sourceUrl: null,
    licenceText: "Licence not verified",
    licenceUrl: null,
  },
};

function renderModalField(ddEl, text, url) {
  ddEl.textContent = "";
  if (url) {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = text;
    ddEl.appendChild(a);
  } else {
    ddEl.textContent = text;
  }
}

function initImageInfoModal() {
  const modal = el("imageInfoModal");
  const closeBtn = el("imgModalCloseBtn");
  if (!modal || !closeBtn) return;

  let lastTrigger = null;

  function openModal(key, triggerEl) {
    const info = IMAGE_ATTRIBUTIONS[key];
    if (!info) return;
    lastTrigger = triggerEl || null;
    el("imgModalBadge").textContent = info.badge;
    el("imgModalTitle").textContent = info.title;
    el("imgModalCreator").textContent = info.creator;
    renderModalField(el("imgModalSource"), info.sourceText, info.sourceUrl);
    renderModalField(el("imgModalLicence"), info.licenceText, info.licenceUrl);
    modal.classList.remove("hidden");
    closeBtn.focus();
  }

  function closeModal() {
    if (modal.classList.contains("hidden")) return;
    modal.classList.add("hidden");
    if (lastTrigger && typeof lastTrigger.focus === "function") {
      lastTrigger.focus();
    }
  }

  document.querySelectorAll(".img-info-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openModal(btn.dataset.imgKey, btn);
    });
  });

  closeBtn.addEventListener("click", closeModal);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) {
      closeModal();
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initThemeToggle();
  initSlideshow();
  initImageInfoModal();
  initScrollReveals();
  buildHistoryRows();
  setDefaultDate();
  setupControls();
  loadMetadata();
});
