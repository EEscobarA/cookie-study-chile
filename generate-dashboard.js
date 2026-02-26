#!/usr/bin/env node
// generate-dashboard.js
// Reads results/results.csv and writes results/dashboard.html

const fs = require("fs");
const path = require("path");

// ---------------------------------------------------------------------------
// 1. Parse CSV
// ---------------------------------------------------------------------------
const csvPath = path.join(__dirname, "results", "results.csv");
const raw = fs.readFileSync(csvPath, "utf8");

function parseCSV(text) {
  const lines = text.trim().split("\n");
  const headers = lines[0].split(",");
  return lines.slice(1).map((line) => {
    // simple split — values in this CSV don't have commas inside quotes
    const cols = line.split(",");
    const row = {};
    headers.forEach((h, i) => {
      row[h.trim()] = (cols[i] || "").trim();
    });
    return row;
  });
}

const data = parseCSV(raw);

// ---------------------------------------------------------------------------
// 2. Derived stats
// ---------------------------------------------------------------------------
const total = data.length;
const reachable = data.filter((r) => r.status === "ok").length;
const hasBanner = data.filter((r) => r.has_banner === "true").length;
const hasReject = data.filter((r) => r.has_reject === "true").length;
const usesCMP = data.filter((r) => r.cmp_detected === "true").length;

// Donut — site status breakdown
const statusCounts = {
  "Banner detectado": data.filter((r) => r.status === "ok" && r.has_banner === "true").length,
  "Sin banner": data.filter((r) => r.status === "ok" && r.has_banner === "false").length,
  "No alcanzable": data.filter((r) => r.status === "unreachable").length,
  Timeout: data.filter((r) => r.status === "timeout").length,
  Bloqueado: data.filter((r) => r.status === "blocked").length,
};

// Bar — button types (among sites with banners)
const bannered = data.filter((r) => r.has_banner === "true");
const buttonCounts = {
  Aceptar: bannered.filter((r) => r.has_accept === "true").length,
  Rechazar: bannered.filter((r) => r.has_reject === "true").length,
  Configuración: bannered.filter((r) => r.has_settings === "true").length,
  Guardar: bannered.filter((r) => r.has_save === "true").length,
};

// Horizontal bar — CMP usage
const cmpMap = {};
data.forEach((r) => {
  if (r.cmp_detected === "true" && r.cmp_name) {
    cmpMap[r.cmp_name] = (cmpMap[r.cmp_name] || 0) + 1;
  }
});
const cmpLabels = Object.keys(cmpMap).sort((a, b) => cmpMap[b] - cmpMap[a]);
const cmpValues = cmpLabels.map((k) => cmpMap[k]);

// Scatter — prominence (sites with both accept AND reject)
const scatterPoints = data
  .filter((r) => r.has_accept === "true" && r.has_reject === "true")
  .map((r) => ({
    x: parseFloat(r.accept_prominence) || 0,
    y: parseFloat(r.reject_prominence) || 0,
    label: r.company,
  }));

// ---------------------------------------------------------------------------
// 3. Compliance color per row
// ---------------------------------------------------------------------------
function complianceClass(r) {
  if (r.status !== "ok") return "red";
  if (r.has_banner !== "true") return "gray";
  if (r.has_accept === "true" && r.has_reject === "true" && r.visual_equal === "true") return "green";
  if (r.has_banner === "true" && r.has_reject !== "true") return "orange";
  return "yellow";
}

// ---------------------------------------------------------------------------
// 4. Table rows HTML
// ---------------------------------------------------------------------------
const colorMap = {
  green:  { row: "bg-green-50",  badge: "bg-green-100 text-green-800",  label: "Cumple" },
  yellow: { row: "bg-yellow-50", badge: "bg-yellow-100 text-yellow-800", label: "Parcial" },
  orange: { row: "bg-orange-50", badge: "bg-orange-100 text-orange-800", label: "Solo acepta" },
  gray:   { row: "bg-gray-50",   badge: "bg-gray-100 text-gray-700",    label: "Sin banner" },
  red:    { row: "bg-red-50",    badge: "bg-red-100 text-red-800",      label: "No alcanzable" },
};

function bool(val, trueLabel = "Sí", falseLabel = "No") {
  if (val === "true") return `<span class="text-green-600 font-medium">${trueLabel}</span>`;
  if (val === "false") return `<span class="text-gray-400">${falseLabel}</span>`;
  return `<span class="text-gray-300">—</span>`;
}

const tableRows = data
  .map((r) => {
    const cc = complianceClass(r);
    const c = colorMap[cc];
    const urlHost = (() => { try { return new URL(r.url).hostname; } catch { return r.url; } })();
    return `<tr class="${c.row} hover:brightness-95 transition-all text-sm" data-company="${r.company.toLowerCase()}" data-cc="${cc}">
      <td class="px-3 py-2 text-center font-mono text-gray-500">${r.rank}</td>
      <td class="px-3 py-2 font-medium">
        <a href="${r.url}" target="_blank" rel="noopener" class="text-blue-600 hover:underline">${r.company}</a>
        <div class="text-xs text-gray-400 truncate max-w-[180px]">${urlHost}</div>
      </td>
      <td class="px-3 py-2 text-center">
        <span class="inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${c.badge}">${c.label}</span>
      </td>
      <td class="px-3 py-2 text-center">${bool(r.has_banner)}</td>
      <td class="px-3 py-2 text-center text-xs">${r.cmp_name || "—"}</td>
      <td class="px-3 py-2 text-center">${bool(r.has_accept)}<br><span class="text-xs text-gray-400">${r.accept_text || ""}</span></td>
      <td class="px-3 py-2 text-center">${bool(r.has_reject)}<br><span class="text-xs text-gray-400">${r.reject_text || ""}</span></td>
      <td class="px-3 py-2 text-center">${bool(r.has_settings)}</td>
      <td class="px-3 py-2 text-center">${r.visual_equal === "true" ? '<span class="text-green-600">✓</span>' : r.visual_equal === "false" ? '<span class="text-red-400">✗</span>' : '<span class="text-gray-300">—</span>'}</td>
      <td class="px-3 py-2 text-xs text-gray-500 max-w-[160px] truncate">${r.notes || ""}</td>
    </tr>`;
  })
  .join("\n");

// ---------------------------------------------------------------------------
// 5. Embed all data as JSON constant for client-side sort
// ---------------------------------------------------------------------------
const jsonData = JSON.stringify(
  data.map((r) => ({ ...r, _cc: complianceClass(r) }))
);

const scatterJSON = JSON.stringify(scatterPoints);
const statusJSON  = JSON.stringify(statusCounts);
const buttonJSON  = JSON.stringify(buttonCounts);
const cmpJSON     = JSON.stringify({ labels: cmpLabels, values: cmpValues });

// ---------------------------------------------------------------------------
// 6. Assemble HTML
// ---------------------------------------------------------------------------
const pct = (n) => ((n / total) * 100).toFixed(0) + "%";

const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Estudio Banners de Cookies — Chile 2026</title>
<script src="https://cdn.tailwindcss.com"></script>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.min.js"></script>
<style>
  body { font-family: system-ui, sans-serif; }
  th { cursor: pointer; user-select: none; }
  th:hover { background-color: #e2e8f0; }
  .sort-asc::after  { content: " ▲"; font-size: 0.7em; }
  .sort-desc::after { content: " ▼"; font-size: 0.7em; }
</style>
</head>
<body class="bg-gray-100 min-h-screen">

<!-- Header -->
<header class="bg-gradient-to-r from-slate-800 to-slate-700 text-white px-6 py-5 shadow-lg">
  <h1 class="text-2xl font-bold tracking-tight">Estudio de Banners de Cookies — Chile 2026</h1>
  <p class="text-slate-300 text-sm mt-1">Análisis de ${total} empresas del ranking Alexa Chile · Datos recopilados el 26 feb 2026</p>
</header>

<main class="max-w-7xl mx-auto px-4 py-8 space-y-8">

  <!-- Summary cards -->
  <section class="grid grid-cols-2 md:grid-cols-4 gap-4">
    <div class="bg-white rounded-xl shadow p-5 text-center">
      <div class="text-4xl font-bold text-slate-700">${pct(reachable)}</div>
      <div class="text-sm text-gray-500 mt-1">Sitios alcanzados</div>
      <div class="text-xs text-gray-400">${reachable} de ${total}</div>
    </div>
    <div class="bg-white rounded-xl shadow p-5 text-center">
      <div class="text-4xl font-bold text-blue-600">${pct(hasBanner)}</div>
      <div class="text-sm text-gray-500 mt-1">Tienen banner de cookies</div>
      <div class="text-xs text-gray-400">${hasBanner} de ${total}</div>
    </div>
    <div class="bg-white rounded-xl shadow p-5 text-center">
      <div class="text-4xl font-bold text-orange-500">${pct(hasReject)}</div>
      <div class="text-sm text-gray-500 mt-1">Ofrecen botón rechazar</div>
      <div class="text-xs text-gray-400">${hasReject} de ${total}</div>
    </div>
    <div class="bg-white rounded-xl shadow p-5 text-center">
      <div class="text-4xl font-bold text-purple-600">${pct(usesCMP)}</div>
      <div class="text-sm text-gray-500 mt-1">Usan un CMP</div>
      <div class="text-xs text-gray-400">${usesCMP} de ${total}</div>
    </div>
  </section>

  <!-- Charts row 1 -->
  <section class="grid grid-cols-1 md:grid-cols-3 gap-6">
    <!-- Donut -->
    <div class="bg-white rounded-xl shadow p-5">
      <h2 class="font-semibold text-gray-700 mb-3">Estado de los sitios</h2>
      <div class="relative h-56"><canvas id="donutChart"></canvas></div>
    </div>

    <!-- Bar — button types -->
    <div class="bg-white rounded-xl shadow p-5">
      <h2 class="font-semibold text-gray-700 mb-3">Tipos de botones (sitios con banner)</h2>
      <div class="relative h-56"><canvas id="buttonChart"></canvas></div>
    </div>

    <!-- Horizontal bar — CMP -->
    <div class="bg-white rounded-xl shadow p-5">
      <h2 class="font-semibold text-gray-700 mb-3">CMPs detectados</h2>
      <div class="relative h-56"><canvas id="cmpChart"></canvas></div>
    </div>
  </section>

  <!-- Scatter -->
  <section class="bg-white rounded-xl shadow p-5">
    <h2 class="font-semibold text-gray-700 mb-1">Prominencia visual: Aceptar vs Rechazar</h2>
    <p class="text-xs text-gray-400 mb-3">Solo sitios con ambos botones (${scatterPoints.length} sitios). La línea diagonal representa igual prominencia.</p>
    <div class="relative h-72"><canvas id="scatterChart"></canvas></div>
  </section>

  <!-- Table -->
  <section class="bg-white rounded-xl shadow overflow-hidden">
    <div class="px-5 py-4 border-b border-gray-200 flex flex-wrap items-center gap-3">
      <h2 class="font-semibold text-gray-700 flex-1">Tabla de cumplimiento — ${total} empresas</h2>

      <!-- Filter input -->
      <input id="filterInput" type="text" placeholder="Filtrar por empresa…"
        class="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 w-52" />

      <!-- Compliance filter -->
      <select id="ccFilter" class="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400">
        <option value="">Todos los estados</option>
        <option value="green">Cumple</option>
        <option value="yellow">Parcial</option>
        <option value="orange">Solo acepta</option>
        <option value="gray">Sin banner</option>
        <option value="red">No alcanzable</option>
      </select>
    </div>

    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse" id="mainTable">
        <thead class="bg-gray-100 text-gray-600 text-xs uppercase tracking-wide">
          <tr>
            <th class="px-3 py-3 text-center" data-col="rank">#</th>
            <th class="px-3 py-3" data-col="company">Empresa</th>
            <th class="px-3 py-3 text-center" data-col="_cc">Estado</th>
            <th class="px-3 py-3 text-center" data-col="has_banner">Banner</th>
            <th class="px-3 py-3 text-center" data-col="cmp_name">CMP</th>
            <th class="px-3 py-3 text-center" data-col="has_accept">Aceptar</th>
            <th class="px-3 py-3 text-center" data-col="has_reject">Rechazar</th>
            <th class="px-3 py-3 text-center" data-col="has_settings">Config.</th>
            <th class="px-3 py-3 text-center" data-col="visual_equal">Visual =</th>
            <th class="px-3 py-3" data-col="notes">Notas</th>
          </tr>
        </thead>
        <tbody id="tableBody">
${tableRows}
        </tbody>
      </table>
    </div>
    <div id="noResults" class="hidden text-center py-8 text-gray-400 text-sm">Sin resultados para esa búsqueda.</div>
  </section>

  <!-- Legend -->
  <section class="flex flex-wrap gap-4 text-sm">
    <div class="flex items-center gap-2"><span class="w-4 h-4 rounded bg-green-200 inline-block"></span> Cumple (banner + aceptar + rechazar + igual prominencia)</div>
    <div class="flex items-center gap-2"><span class="w-4 h-4 rounded bg-yellow-200 inline-block"></span> Parcial (banner pero sin igualdad visual)</div>
    <div class="flex items-center gap-2"><span class="w-4 h-4 rounded bg-orange-200 inline-block"></span> Solo acepta (sin rechazar)</div>
    <div class="flex items-center gap-2"><span class="w-4 h-4 rounded bg-gray-200 inline-block"></span> Sin banner (sitio ok)</div>
    <div class="flex items-center gap-2"><span class="w-4 h-4 rounded bg-red-200 inline-block"></span> No alcanzable / timeout / bloqueado</div>
  </section>
</main>

<footer class="text-center text-xs text-gray-400 py-6">
  Generado automáticamente · Estudio Cookie Banners Chile 2026
</footer>

<script>
// ---- Embedded data ----
const DATA    = ${jsonData};
const SCATTER = ${scatterJSON};
const STATUS  = ${statusJSON};
const BUTTONS = ${buttonJSON};
const CMP     = ${cmpJSON};

// ---- Chart.js defaults ----
Chart.defaults.font.family = "system-ui, sans-serif";
Chart.defaults.plugins.legend.labels.boxWidth = 14;

// 1. Donut — site status
new Chart(document.getElementById("donutChart"), {
  type: "doughnut",
  data: {
    labels: Object.keys(STATUS),
    datasets: [{
      data: Object.values(STATUS),
      backgroundColor: ["#3b82f6","#94a3b8","#f87171","#fbbf24","#f97316"],
      hoverOffset: 6,
    }],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: "bottom" } },
  },
});

// 2. Bar — button types
new Chart(document.getElementById("buttonChart"), {
  type: "bar",
  data: {
    labels: Object.keys(BUTTONS),
    datasets: [{
      label: "Sitios",
      data: Object.values(BUTTONS),
      backgroundColor: ["#3b82f6","#f97316","#8b5cf6","#10b981"],
      borderRadius: 4,
    }],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      y: { beginAtZero: true, ticks: { stepSize: 1 } },
    },
  },
});

// 3. Horizontal bar — CMP
new Chart(document.getElementById("cmpChart"), {
  type: "bar",
  data: {
    labels: CMP.labels.length ? CMP.labels : ["Sin CMP detectado"],
    datasets: [{
      label: "Sitios",
      data: CMP.labels.length ? CMP.values : [0],
      backgroundColor: "#8b5cf6",
      borderRadius: 4,
    }],
  },
  options: {
    indexAxis: "y",
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { beginAtZero: true, ticks: { stepSize: 1 } },
    },
  },
});

// 4. Scatter — prominence
const maxProm = Math.max(
  ...SCATTER.map((p) => Math.max(p.x, p.y)), 5
);
new Chart(document.getElementById("scatterChart"), {
  type: "scatter",
  data: {
    datasets: [
      {
        label: "Empresa",
        data: SCATTER.map((p) => ({ x: p.x, y: p.y, label: p.label })),
        backgroundColor: "rgba(59,130,246,0.6)",
        pointRadius: 6,
        pointHoverRadius: 8,
      },
      {
        label: "Igual prominencia",
        data: [{ x: 0, y: 0 }, { x: maxProm, y: maxProm }],
        type: "line",
        borderColor: "#f97316",
        borderDash: [5, 5],
        borderWidth: 2,
        pointRadius: 0,
        fill: false,
      },
    ],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const raw = ctx.raw;
            return raw.label
              ? \`\${raw.label}: Acepta=\${raw.x}, Rechaza=\${raw.y}\`
              : "Igual prominencia";
          },
        },
      },
      legend: { position: "bottom" },
    },
    scales: {
      x: {
        title: { display: true, text: "Prominencia Aceptar" },
        min: 0,
      },
      y: {
        title: { display: true, text: "Prominencia Rechazar" },
        min: 0,
      },
    },
  },
});

// ---- Table sort & filter ----
let sortCol = "rank";
let sortDir = 1; // 1=asc, -1=desc

const tbody   = document.getElementById("tableBody");
const noRes   = document.getElementById("noResults");
const filterI = document.getElementById("filterInput");
const ccSel   = document.getElementById("ccFilter");

function renderTable() {
  const q   = filterI.value.toLowerCase();
  const cc  = ccSel.value;

  let rows = [...DATA];

  if (q)  rows = rows.filter((r) => r.company.toLowerCase().includes(q));
  if (cc) rows = rows.filter((r) => r._cc === cc);

  rows.sort((a, b) => {
    let va = a[sortCol] ?? "";
    let vb = b[sortCol] ?? "";
    // numeric for rank / prominence
    const numA = parseFloat(va);
    const numB = parseFloat(vb);
    if (!isNaN(numA) && !isNaN(numB)) return (numA - numB) * sortDir;
    return String(va).localeCompare(String(vb)) * sortDir;
  });

  const colorMap = {
    green:  { row: "bg-green-50",  badge: "bg-green-100 text-green-800",  label: "Cumple" },
    yellow: { row: "bg-yellow-50", badge: "bg-yellow-100 text-yellow-800", label: "Parcial" },
    orange: { row: "bg-orange-50", badge: "bg-orange-100 text-orange-800", label: "Solo acepta" },
    gray:   { row: "bg-gray-50",   badge: "bg-gray-100 text-gray-700",    label: "Sin banner" },
    red:    { row: "bg-red-50",    badge: "bg-red-100 text-red-800",      label: "No alcanzable" },
  };

  function b(val, t="Sí", f="No") {
    if (val === "true")  return \`<span class="text-green-600 font-medium">\${t}</span>\`;
    if (val === "false") return \`<span class="text-gray-400">\${f}</span>\`;
    return \`<span class="text-gray-300">—</span>\`;
  }

  tbody.innerHTML = rows.map((r) => {
    const c = colorMap[r._cc];
    let urlHost = r.url;
    try { urlHost = new URL(r.url).hostname; } catch {}
    return \`<tr class="\${c.row} hover:brightness-95 transition-all text-sm">
      <td class="px-3 py-2 text-center font-mono text-gray-500">\${r.rank}</td>
      <td class="px-3 py-2 font-medium">
        <a href="\${r.url}" target="_blank" rel="noopener" class="text-blue-600 hover:underline">\${r.company}</a>
        <div class="text-xs text-gray-400 truncate max-w-[180px]">\${urlHost}</div>
      </td>
      <td class="px-3 py-2 text-center">
        <span class="inline-block px-2 py-0.5 rounded-full text-xs font-semibold \${c.badge}">\${c.label}</span>
      </td>
      <td class="px-3 py-2 text-center">\${b(r.has_banner)}</td>
      <td class="px-3 py-2 text-center text-xs">\${r.cmp_name || "—"}</td>
      <td class="px-3 py-2 text-center">\${b(r.has_accept)}<br><span class="text-xs text-gray-400">\${r.accept_text || ""}</span></td>
      <td class="px-3 py-2 text-center">\${b(r.has_reject)}<br><span class="text-xs text-gray-400">\${r.reject_text || ""}</span></td>
      <td class="px-3 py-2 text-center">\${b(r.has_settings)}</td>
      <td class="px-3 py-2 text-center">\${r.visual_equal === "true" ? '<span class="text-green-600">✓</span>' : r.visual_equal === "false" ? '<span class="text-red-400">✗</span>' : '<span class="text-gray-300">—</span>'}</td>
      <td class="px-3 py-2 text-xs text-gray-500 max-w-[160px] truncate">\${r.notes || ""}</td>
    </tr>\`;
  }).join("\\n");

  noRes.classList.toggle("hidden", rows.length > 0);
}

// Column header click — sort
document.querySelectorAll("#mainTable thead th[data-col]").forEach((th) => {
  th.addEventListener("click", () => {
    const col = th.dataset.col;
    if (sortCol === col) {
      sortDir *= -1;
    } else {
      sortCol = col;
      sortDir = 1;
    }
    // Update header arrows
    document.querySelectorAll("#mainTable thead th").forEach((t) => {
      t.classList.remove("sort-asc", "sort-desc");
    });
    th.classList.add(sortDir === 1 ? "sort-asc" : "sort-desc");
    renderTable();
  });
});

filterI.addEventListener("input", renderTable);
ccSel.addEventListener("change", renderTable);

// Mark initial sort column
document.querySelector('#mainTable thead th[data-col="rank"]').classList.add("sort-asc");
</script>
</body>
</html>`;

const outPath = path.join(__dirname, "results", "dashboard.html");
fs.writeFileSync(outPath, html, "utf8");
console.log(`✓ Dashboard written to ${outPath}`);
console.log(`  Total: ${total} companies`);
console.log(`  Reachable: ${reachable} | With banner: ${hasBanner} | With reject: ${hasReject} | Using CMP: ${usesCMP}`);
console.log(`  Scatter data points: ${scatterPoints.length}`);
