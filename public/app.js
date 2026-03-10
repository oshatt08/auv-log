// ─────────────────────────────────────────────────────────────────────────────
// UAV Flight Log Viewer – app.js
// ─────────────────────────────────────────────────────────────────────────────

const MAX_MAP_POINTS = 600;
const MAX_CHART_POINTS = 300;

const MAP_TILES = [
    { name: 'Dark', url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', attr: '© OpenStreetMap © CARTO' },
    { name: 'Satellite', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attr: '© Esri' },
    { name: 'Street', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© OpenStreetMap contributors' },
];

// ── State ─────────────────────────────────────────────────────────────────────
let map, canvasOverlay = null;
let currentColorMode = 'speed';
let flightData = null;
let flightPoints = [];
let chartInstance = null;
let currentChartType = 'speed';
let hoverRafPending = false;
let is3D = false;

// ── Gradient ──────────────────────────────────────────────────────────────────
const GRAD = [[59, 130, 246], [6, 182, 212], [16, 185, 129], [234, 179, 8], [249, 115, 22], [239, 68, 68]];
function lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0]; }
function gradColor(t) {
    t = Math.max(0, Math.min(1, t));
    const n = GRAD.length - 1, i = Math.min(t * n | 0, n - 1), f = t * n - i;
    const [r, g, b] = lerp(GRAD[i], GRAD[i + 1], f);
    return `rgb(${r},${g},${b})`;
}
function valColor(v, mn, mx) { return mn === mx ? gradColor(.5) : gradColor((v - mn) / (mx - mn)); }

// ── Map init ──────────────────────────────────────────────────────────────────
function initMap() {
    map = L.map('map', { center: [31.5, 34.75], zoom: 8, zoomControl: true });
    L.tileLayer(MAP_TILES[0].url, { attribution: MAP_TILES[0].attr, maxZoom: 19 }).addTo(map);
    addLayerSwitcher();
    showEmptyState();

    map.on('mousemove', e => {
        if (hoverRafPending || !flightPoints.length) return;
        hoverRafPending = true;
        requestAnimationFrame(() => { hoverRafPending = false; doHover(e.latlng); });
    });
    map.on('click', () => { document.getElementById('mapTooltip').style.display = 'none'; });
    // Redraw on every pan frame so the track stays locked to the tiles
    map.on('move zoom resize', redrawCanvas);
}

function doHover(latlng) {
    let best = null, bDist = Infinity;
    for (const p of flightPoints) {
        const d = (p.lat - latlng.lat) ** 2 + (p.lon - latlng.lng) ** 2;
        if (d < bDist) { bDist = d; best = p; }
    }
    if (bDist < 0.01 * 0.01) showTooltip(best);
}

// ── Canvas overlay ────────────────────────────────────────────────────────────
// Canvas lives in the Leaflet container div — NOT inside overlayPane.
// overlayPane gets CSS-transformed during panning, which would shift the drawn
// track. Placing the canvas directly in the container and using
// latLngToContainerPoint keeps it firmly locked to viewport coordinates.
function createCanvasOverlay() {
    if (canvasOverlay) canvasOverlay.remove();
    const c = document.createElement('canvas');
    c.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;z-index:400;';
    map.getContainer().appendChild(c);
    canvasOverlay = c;
}

function redrawCanvas() {
    if (!canvasOverlay || !flightPoints.length) return;
    const size = map.getSize();
    canvasOverlay.width = size.x;
    canvasOverlay.height = size.y;
    const ctx = canvasOverlay.getContext('2d');
    ctx.clearRect(0, 0, size.x, size.y);

    const pts = flightPoints;
    const values = pts.map(getColorVal);
    const mn = Math.min(...values), mx = Math.max(...values);

    ctx.lineWidth = 3.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    for (let i = 0; i < pts.length - 1; i++) {
        const p0 = latlonToPx(pts[i].lat, pts[i].lon);
        const p1 = latlonToPx(pts[i + 1].lat, pts[i + 1].lon);
        const v = (values[i] + values[i + 1]) / 2;
        ctx.beginPath();
        ctx.strokeStyle = currentColorMode === 'battery'
            ? gradColor(1 - (mn === mx ? .5 : (v - mn) / (mx - mn)))
            : valColor(v, mn, mx);
        ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    }
    drawDot(ctx, pts[0], '#10b981');
    drawDot(ctx, pts[pts.length - 1], '#ef4444');
}

function latlonToPx(lat, lon) {
    // containerPoint = stable viewport coords, correct when canvas is in the container div
    return map.latLngToContainerPoint([lat, lon]);
}
function drawDot(ctx, p, color) {
    const px = latlonToPx(p.lat, p.lon);
    ctx.beginPath(); ctx.arc(px.x, px.y, 6, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.fill(); ctx.stroke();
}
function getColorVal(p) { return { speed: p.spd, altitude: p.alt, signal: Math.abs(p.rssi), battery: p.bat }[currentColorMode] ?? p.spd; }

// ── Layer switcher ────────────────────────────────────────────────────────────
function addLayerSwitcher() {
    const ctrl = L.control({ position: 'topright' });
    ctrl.onAdd = () => {
        const div = L.DomUtil.create('div', 'layer-switcher');
        div.innerHTML = `<style>
      .layer-switcher{background:rgba(17,24,39,.92);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.08);border-radius:10px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.4);}
      .layer-switcher button{display:block;width:100%;padding:7px 14px;background:none;border:none;border-bottom:1px solid rgba(255,255,255,.06);color:#94a3b8;cursor:pointer;font:500 11px Inter,sans-serif;text-align:left;transition:all .15s;}
      .layer-switcher button:last-child{border-bottom:none;}
      .layer-switcher button:hover{background:rgba(255,255,255,.06);color:#e2e8f0;}
      .layer-switcher button.active{color:#818cf8;}
    </style>${MAP_TILES.map((t, i) => `<button data-idx="${i}" class="${i === 0 ? 'active' : ''}">${t.name}</button>`).join('')}`;
        div.querySelectorAll('button').forEach(btn => {
            L.DomEvent.on(btn, 'click', e => {
                L.DomEvent.stopPropagation(e);
                map.eachLayer(l => { if (l instanceof L.TileLayer) map.removeLayer(l); });
                const t = MAP_TILES[+btn.dataset.idx];
                L.tileLayer(t.url, { attribution: t.attr, maxZoom: 19 }).addTo(map);
                div.querySelectorAll('button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            });
        });
        return div;
    };
    ctrl.addTo(map);
}

function showEmptyState() {
    if (document.querySelector('.empty-state')) return;
    const d = document.createElement('div'); d.className = 'empty-state';
    d.innerHTML = `<div class="drone-icon">✈</div>
    <h2>Open a Flight Log</h2>
    <p>Click <strong>Open</strong> to browse a CSV file,<br>or drag one onto the map.<br><br>Then click <strong>Show on Map</strong>.</p>`;
    document.querySelector('.map-container').appendChild(d);
}
function removeEmptyState() { const e = document.querySelector('.empty-state'); if (e) e.remove(); }

// ── Open File (client-side only) ──────────────────────────────────────────────
function openLocalFile() { document.getElementById('fileInput').click(); }

function handleFileRead(text, filename) {
    showLoader(`Parsing ${filename}…`);
    setTimeout(() => {
        try {
            const data = parseCSVClient(text, filename);
            applyData(data, filename);
        } catch (err) { alert(err.message); }
        finally { hideLoader(); }
    }, 50);
}

// ── Apply parsed data ─────────────────────────────────────────────────────────
function applyData(data, filename) {
    flightData = data;
    clearCanvas();
    removeEmptyState();
    updateStats(data, filename);
    renderChart(currentChartType, data);
}

function clearCanvas() {
    flightPoints = [];
    if (canvasOverlay) {
        canvasOverlay.getContext('2d').clearRect(0, 0, canvasOverlay.width, canvasOverlay.height);
    }
    document.getElementById('mapTooltip').style.display = 'none';
}

// ── Draw track on map ─────────────────────────────────────────────────────────
function drawFlight(data) {
    const { points } = data;
    if (!points || !points.length) return;
    flightPoints = points;

    const values = points.map(getColorVal);
    const mn = Math.min(...values), mx = Math.max(...values);
    document.getElementById('gradLow').textContent = mn.toFixed(0);
    document.getElementById('gradHigh').textContent = mx.toFixed(0);
    document.getElementById('gradColors').style.background =
        currentColorMode === 'battery'
            ? 'linear-gradient(to right,#ef4444,#eab308,#10b981)'
            : 'linear-gradient(to right,#3b82f6,#06b6d4,#10b981,#eab308,#f97316,#ef4444)';

    createCanvasOverlay();
    redrawCanvas();
    map.fitBounds(L.latLngBounds(points.map(p => [p.lat, p.lon])), { padding: [50, 50] });

    document.getElementById('showMapBtn').style.display = 'none';
}

// ── Tooltip ───────────────────────────────────────────────────────────────────
function showTooltip(p) {
    const tt = document.getElementById('mapTooltip');
    tt.style.display = 'block';
    document.getElementById('ttGPS').textContent = `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
    document.getElementById('ttSpd').textContent = `${p.spd.toFixed(1)} km/h`;
    document.getElementById('ttAlt').textContent = `${p.alt.toFixed(1)} m`;
    document.getElementById('ttVSpd').textContent = `${(p.vspd || 0).toFixed(2)} m/s`;
    document.getElementById('ttHdg').textContent = `${p.hdg.toFixed(1)}°`;
    document.getElementById('ttTime').textContent = p.time;
    document.getElementById('ttBat').textContent = `${p.bat.toFixed(0)}%  ${p.rxbt.toFixed(1)}V  ${p.curr.toFixed(1)}A`;
    document.getElementById('ttLink').textContent = `${p.rqly.toFixed(0)}%  RSSI: ${p.rssi} dB`;
    document.getElementById('ttFM').textContent = p.fm || '—';
}

// ── Stats ─────────────────────────────────────────────────────────────────────
function updateStats(data, filename) {
    const { stats } = data;
    document.getElementById('statsTitle').textContent = (filename || '').replace(/\.csv$/, '').replace(/^fpv /, '');
    document.getElementById('statMaxSpeed').textContent = stats.maxSpeed;
    document.getElementById('statAvgSpeed').textContent = stats.avgSpeed;
    document.getElementById('statMaxAlt').textContent = stats.maxAlt;
    document.getElementById('statMinAlt').textContent = stats.minAlt;
    document.getElementById('statDist').textContent = stats.distance;
    document.getElementById('statDuration').textContent = stats.duration;
    document.getElementById('statPoints').textContent = stats.count.toLocaleString();
    document.getElementById('statAvgAlt').textContent = stats.avgAlt;
    document.getElementById('statsPanel').style.display = 'flex';
    document.getElementById('showMapBtn').style.display = 'block';
}

// ── Chart ─────────────────────────────────────────────────────────────────────
// NOTE: renderChart is intentionally separate from the color-mode tabs.
// Color-mode tabs only affect the MAP canvas, not the chart.
const CHART_CFG = {
    speed: { line: '#818cf8', fill: 'rgba(129,140,248,.15)', label: 'Speed (km/h)', key: 'spd' },
    altitude: { line: '#10b981', fill: 'rgba(16,185,129,.15)', label: 'Altitude (m)', key: 'alt' },
    battery: { line: '#f59e0b', fill: 'rgba(245,158,11,.15)', label: 'Battery (%)', key: 'bat' },
    signal: { line: '#ef4444', fill: 'rgba(239,68,68,.15)', label: 'RSSI (dB)', key: 'rssi' },
};

function renderChart(type, data) {
    // Destroy previous chart safely
    if (chartInstance) { try { chartInstance.destroy(); } catch (e) { } chartInstance = null; }

    const canvas = document.getElementById('flightChart');
    // Ensure canvas dimensions are set before Chart.js touches it
    canvas.width = canvas.offsetWidth || 340;
    canvas.height = 130;

    const pts = data.chartPoints || data.points || [];
    const cfg = CHART_CFG[type] || CHART_CFG.speed;
    const vals = pts.map(p => p[cfg.key] ?? 0);

    chartInstance = new Chart(canvas, {
        type: 'line',
        data: {
            labels: pts.map((_, i) => i),   // use indices, not time strings (avoids parse errors)
            datasets: [{
                label: cfg.label, data: vals,
                borderColor: cfg.line, backgroundColor: cfg.fill,
                borderWidth: 1.5, pointRadius: 0, tension: .3, fill: true
            }]
        },
        options: {
            responsive: false,            // fixed size — avoids resize loop crashes
            animation: { duration: 0 },      // no animation — avoids mid-destroy glitches
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(17,24,39,.95)', titleColor: '#94a3b8', bodyColor: '#e2e8f0',
                    borderColor: 'rgba(255,255,255,.08)', borderWidth: 1, padding: 8,
                    callbacks: { title: () => '' }
                }
            },
            scales: {
                x: { display: false },
                y: {
                    grid: { color: 'rgba(255,255,255,.05)' },
                    ticks: { color: '#64748b', font: { size: 10, family: 'JetBrains Mono' } },
                    border: { color: 'transparent' }
                }
            }
        }
    });
}

// ── Loader ────────────────────────────────────────────────────────────────────
function showLoader(msg) { document.getElementById('loadingText').textContent = msg || 'Loading…'; document.getElementById('mapLoading').style.display = 'flex'; }
function hideLoader() { document.getElementById('mapLoading').style.display = 'none'; }

// ── Client-side CSV parser ────────────────────────────────────────────────────
function parseCSVClient(text, filename) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) throw new Error('File has no data rows');
    const headers = parseCSVLine(lines[0]).map(h => h.trim().replace(/"/g, ''));
    const allPoints = [];
    for (let i = 1; i < lines.length; i++) {
        const vals = parseCSVLine(lines[i]);
        if (vals.length < 5) continue;
        const row = {}; headers.forEach((h, j) => { row[h] = vals[j] || ''; });
        const gps = (row['GPS'] || '').trim().split(/\s+/);
        if (gps.length !== 2) continue;
        const lat = parseFloat(gps[0]), lon = parseFloat(gps[1]);
        if (isNaN(lat) || isNaN(lon) || lat === 0 || lon === 0) continue;
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
        allPoints.push({
            lat, lon,
            time: `${row['Date'] || ''} ${row['Time'] || ''}`.trim(),
            spd: parseFloat(row['GSpd(kmh)']) || 0,
            alt: parseFloat(row['Alt(m)']) || 0,
            hdg: parseFloat(row['Hdg(°)']) || 0,
            vspd: parseFloat(row['VSpd(m/s)']) || 0,
            bat: parseFloat(row['Bat%(%)']) || 0,
            curr: parseFloat(row['Curr(A)']) || 0,
            rxbt: parseFloat(row['RxBt(V)']) || 0,
            rqly: parseFloat(row['RQly(%)']) || 0,
            rssi: parseFloat(row['1RSS(dB)']) || 0,
            fm: (row['FM'] || '').replace(/"/g, ''),
        });
    }
    if (!allPoints.length) throw new Error('No valid GPS data found in this file');
    const speeds = allPoints.map(p => p.spd), alts = allPoints.map(p => p.alt);
    const stats = {
        count: allPoints.length,
        maxSpeed: Math.max(...speeds).toFixed(1),
        avgSpeed: (speeds.reduce((a, b) => a + b, 0) / speeds.length).toFixed(1),
        maxAlt: Math.max(...alts).toFixed(1),
        minAlt: Math.min(...alts).toFixed(1),
        avgAlt: (alts.reduce((a, b) => a + b, 0) / alts.length).toFixed(1),
        duration: computeDuration(allPoints),
        distance: computeDistance(allPoints).toFixed(2),
    };
    const points = downsample(allPoints, MAX_MAP_POINTS);
    const chartPoints = downsample(allPoints, MAX_CHART_POINTS).map(p => ({ spd: p.spd, alt: p.alt, bat: p.bat, rssi: p.rssi }));
    return { points, chartPoints, stats, filename };
}

function parseCSVLine(line) {
    const r = []; let cur = '', q = false;
    for (const ch of line) { if (ch === '"') { q = !q; } else if (ch === ',' && !q) { r.push(cur); cur = ''; } else { cur += ch; } }
    r.push(cur); return r;
}
function downsample(pts, max) { if (pts.length <= max) return pts; const s = pts.length / max, r = []; for (let i = 0; i < max - 1; i++)r.push(pts[Math.round(i * s)]); r.push(pts[pts.length - 1]); return r; }
function computeDuration(pts) { if (pts.length < 2) return '0s'; const d = new Date(pts[pts.length - 1].time.replace(' ', 'T')) - new Date(pts[0].time.replace(' ', 'T')); if (isNaN(d) || d <= 0) return `~${pts.length}s`; const m = d / 60000 | 0, s = (d % 60000) / 1000 | 0; return m ? `${m}m ${s}s` : `${s}s`; }
function computeDistance(pts) { let t = 0; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], q = pts[i], R = 6371000, dLat = (q.lat - p.lat) * Math.PI / 180, dLon = (q.lon - p.lon) * Math.PI / 180; const a = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * Math.PI / 180) * Math.cos(q.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2; t += R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)); } return t / 1000; }

// ── Events ────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    initMap();

    document.getElementById('sidebarToggle').addEventListener('click', () => {
        document.getElementById('sidebar').classList.toggle('collapsed');
        setTimeout(() => map.invalidateSize(), 350);
    });

    document.getElementById('openFileBtn').addEventListener('click', openLocalFile);
    document.getElementById('viewToggleBtn').addEventListener('click', toggle3D);

    document.getElementById('fileInput').addEventListener('change', e => {
        const file = e.target.files[0]; if (!file) return;
        const reader = new FileReader();
        reader.onload = ev => handleFileRead(ev.target.result, file.name);
        reader.onerror = () => alert('Could not read file.');
        reader.readAsText(file, 'utf-8');
        e.target.value = '';
    });

    document.getElementById('showMapBtn').addEventListener('click', () => {
        if (flightData) drawFlight(flightData);
    });

    // Color-mode tabs — ONLY change map canvas color, never touch the chart
    document.getElementById('colorModeTabs').querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('colorModeTabs').querySelectorAll('button').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentColorMode = btn.dataset.mode;
            if (is3D && flightData && flightPoints.length) draw3D(flightData);
            else if (flightPoints.length) redrawCanvas();
        });
    });

    // Chart-type tabs — ONLY change the chart, never touch the map
    document.getElementById('chartTabs').querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('chartTabs').querySelectorAll('button').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentChartType = btn.dataset.chart;
            if (flightData) renderChart(currentChartType, flightData);
        });
    });

    document.getElementById('closeStats').addEventListener('click', () => {
        document.getElementById('statsPanel').style.display = 'none';
    });

    // Drag-and-drop
    const mc = document.getElementById('mapContainer');
    mc.addEventListener('dragover', e => { e.preventDefault(); mc.style.outline = '2px dashed #6366f1'; });
    mc.addEventListener('dragleave', () => { mc.style.outline = ''; });
    mc.addEventListener('drop', e => {
        e.preventDefault(); mc.style.outline = '';
        const file = e.dataTransfer.files[0];
        if (file && file.name.endsWith('.csv')) {
            const reader = new FileReader();
            reader.onload = ev => handleFileRead(ev.target.result, file.name);
            reader.readAsText(file, 'utf-8');
        }
    });

    // NO loadLogList() — user opens files manually
});

// ── 3D View ───────────────────────────────────────────────────────────────────
function toggle3D() {
    is3D = !is3D;
    const mapEl = document.getElementById('map');
    const view3dEl = document.getElementById('view3d');
    const btn = document.getElementById('viewToggleBtn');
    const tooltip = document.getElementById('mapTooltip');

    if (is3D) {
        mapEl.style.display = 'none';
        view3dEl.style.display = 'block';
        tooltip.style.display = 'none';
        btn.classList.add('active');
        btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="12" y1="3" x2="12" y2="21"/></svg> 2D`;
        // Defer draw until the div is visible and has a measured size
        if (flightData) setTimeout(() => draw3D(flightData), 50);
    } else {
        view3dEl.style.display = 'none';
        mapEl.style.display = 'block';
        btn.classList.remove('active');
        btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg> 3D`;
        setTimeout(() => { map.invalidateSize(); if (flightPoints.length) redrawCanvas(); }, 50);
    }
}

function draw3D(data) {
    const pts = data.points;
    if (!pts || !pts.length) return;

    const values = pts.map(getColorVal);
    const mn = Math.min(...values), mx = Math.max(...values);

    // Build per-segment colors as hex strings for Plotly
    const colors = values.map(v => {
        if (currentColorMode === 'battery') {
            return plotlyColor(1 - (mn === mx ? .5 : (v - mn) / (mx - mn)));
        }
        return plotlyColor(mn === mx ? .5 : (v - mn) / (mx - mn));
    });

    const trace = {
        type: 'scatter3d',
        mode: 'lines',
        x: pts.map(p => p.lon),
        y: pts.map(p => p.lat),
        z: pts.map(p => p.alt),
        line: {
            color: colors,
            width: 5,
            colorscale: 'Jet',
        },
        hovertemplate:
            '<b>Alt:</b> %{z:.1f} m<br>' +
            '<b>Lat:</b> %{y:.5f}<br>' +
            '<b>Lon:</b> %{x:.5f}<extra></extra>',
    };

    // Start marker
    const startPt = pts[0], endPt = pts[pts.length - 1];
    const markers = {
        type: 'scatter3d',
        mode: 'markers+text',
        x: [startPt.lon, endPt.lon],
        y: [startPt.lat, endPt.lat],
        z: [startPt.alt, endPt.alt],
        text: ['🛫', '🛬'],
        textposition: 'top center',
        marker: { size: 6, color: ['#10b981', '#ef4444'], symbol: 'circle' },
        hoverinfo: 'skip',
    };

    const layout = {
        paper_bgcolor: '#0a0e1a',
        plot_bgcolor: '#0a0e1a',
        margin: { l: 0, r: 0, t: 0, b: 0 },
        scene: {
            bgcolor: '#0a0e1a',
            xaxis: {
                title: { text: 'Longitude', font: { color: '#64748b', size: 10 } },
                gridcolor: 'rgba(255,255,255,0.06)',
                zerolinecolor: 'rgba(255,255,255,0.1)',
                tickfont: { color: '#475569', size: 9 },
                backgroundcolor: '#111827',
            },
            yaxis: {
                title: { text: 'Latitude', font: { color: '#64748b', size: 10 } },
                gridcolor: 'rgba(255,255,255,0.06)',
                zerolinecolor: 'rgba(255,255,255,0.1)',
                tickfont: { color: '#475569', size: 9 },
                backgroundcolor: '#111827',
            },
            zaxis: {
                title: { text: 'Altitude (m)', font: { color: '#64748b', size: 10 } },
                gridcolor: 'rgba(255,255,255,0.06)',
                zerolinecolor: 'rgba(255,255,255,0.1)',
                tickfont: { color: '#475569', size: 9 },
                backgroundcolor: '#0a0e1a',
            },
            camera: {
                eye: { x: 1.5, y: -1.5, z: 0.8 },
            },
        },
        showlegend: false,
        font: { family: 'Inter, sans-serif', color: '#94a3b8' },
    };

    const config = {
        responsive: true,
        displayModeBar: true,
        modeBarButtonsToRemove: ['toImage', 'sendDataToCloud'],
        displaylogo: false,
    };

    const msg = document.getElementById('view3dMsg');

    if (typeof Plotly === 'undefined') {
        if (msg) { msg.textContent = '⚠ Plotly failed to load — check your internet connection and reload.'; msg.style.color = '#ef4444'; }
        return;
    }

    try {
        Plotly.react('view3d', [trace, markers], layout, config);
        if (msg) msg.style.display = 'none';   // hide loading message once rendered
    } catch (err) {
        console.error('Plotly 3D render error:', err);
        if (msg) { msg.textContent = '⚠ 3D render failed: ' + err.message; msg.style.color = '#ef4444'; }
    }
}


// Convert 0-1 gradient value to hex color string for Plotly
function plotlyColor(t) {
    const GRAD = [[59, 130, 246], [6, 182, 212], [16, 185, 129], [234, 179, 8], [249, 115, 22], [239, 68, 68]];
    t = Math.max(0, Math.min(1, t));
    const n = GRAD.length - 1, i = Math.min(t * n | 0, n - 1), f = t * n - i;
    const a = GRAD[i], b = GRAD[i + 1];
    const r = (a[0] + (b[0] - a[0]) * f) | 0;
    const g = (a[1] + (b[1] - a[1]) * f) | 0;
    const bv = (a[2] + (b[2] - a[2]) * f) | 0;
    return `rgb(${r},${g},${bv})`;
}
