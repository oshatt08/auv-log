const express = require('express');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const app = express();
const PORT = 3456;
const LOGS_DIR = process.env.LOGS_DIR || '/disks/t1/logs';

const MAX_MAP_POINTS = 600;   // points drawn on map (low = fast browser)
const MAX_CHART_POINTS = 300;   // points in telemetry charts

app.use(express.static('public'));

app.get('/api/logs', (req, res) => {
    try {
        const files = fs.readdirSync(LOGS_DIR)
            .filter(f => f.endsWith('.csv'))
            .map(f => {
                const stat = fs.statSync(path.join(LOGS_DIR, f));
                return { name: f, size: stat.size };
            })
            .filter(f => f.size > 1000)
            .sort((a, b) => b.name.localeCompare(a.name));

        const groups = {};
        files.forEach(f => {
            const match = f.name.match(/^(fpv [^-]+)-(\d{4}-\d{2}-\d{2})-(\d{6})\.csv$/);
            if (match) {
                const vehicle = match[1];
                const date = match[2];
                const time = match[3].replace(/(\d{2})(\d{2})(\d{2})/, '$1:$2:$3');
                if (!groups[vehicle]) groups[vehicle] = [];
                groups[vehicle].push({ filename: f.name, date, time, size: f.size, label: `${date} ${time}` });
            }
        });
        res.json(groups);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/log/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[\w\s]+-\d{4}-\d{2}-\d{2}-\d{6}\.csv$/.test(filename)) {
        return res.status(400).json({ error: 'Invalid filename' });
    }
    const filepath = path.join(LOGS_DIR, filename);
    if (!fs.existsSync(filepath)) return res.status(404).json({ error: 'File not found' });

    const rl = readline.createInterface({ input: fs.createReadStream(filepath, { encoding: 'utf8' }), crlfDelay: Infinity });
    let headers = null;
    const allPoints = [];
    let lineCount = 0;

    rl.on('line', line => {
        lineCount++;
        if (lineCount === 1) { headers = line.split(',').map(h => h.trim().replace(/"/g, '')); return; }
        const vals = parseCSVLine(line);
        if (vals.length < 5) return;
        const row = {};
        headers.forEach((h, i) => { row[h] = vals[i] || ''; });
        const gps = (row['GPS'] || '').trim().split(/\s+/);
        if (gps.length !== 2) return;
        const lat = parseFloat(gps[0]), lon = parseFloat(gps[1]);
        if (isNaN(lat) || isNaN(lon) || lat === 0 || lon === 0) return;
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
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
    });

    rl.on('close', () => {
        if (!allPoints.length) return res.status(204).json({ error: 'No GPS data' });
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
        const chartPoints = downsample(allPoints, MAX_CHART_POINTS).map(p => ({ time: p.time, spd: p.spd, alt: p.alt, bat: p.bat, rssi: p.rssi }));
        res.json({ points, chartPoints, stats, filename });
    });

    rl.on('error', err => res.status(500).json({ error: err.message }));
});

function downsample(pts, max) {
    if (pts.length <= max) return pts;
    const step = pts.length / max;
    const r = [];
    for (let i = 0; i < max - 1; i++) r.push(pts[Math.round(i * step)]);
    r.push(pts[pts.length - 1]);
    return r;
}

function parseCSVLine(line) {
    const result = []; let current = ''; let inQuotes = false;
    for (const ch of line) {
        if (ch === '"') { inQuotes = !inQuotes; }
        else if (ch === ',' && !inQuotes) { result.push(current); current = ''; }
        else { current += ch; }
    }
    result.push(current); return result;
}

function computeDuration(pts) {
    if (pts.length < 2) return '0s';
    const d = new Date(pts[pts.length - 1].time.replace(' ', 'T')) - new Date(pts[0].time.replace(' ', 'T'));
    if (isNaN(d) || d <= 0) return `~${pts.length}s`;
    const m = Math.floor(d / 60000), s = Math.floor((d % 60000) / 1000);
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function computeDistance(pts) {
    let t = 0;
    for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i];
        const R = 6371000, dLat = (q.lat - p.lat) * Math.PI / 180, dLon = (q.lon - p.lon) * Math.PI / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(p.lat * Math.PI / 180) * Math.cos(q.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
        t += R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
    return t / 1000;
}

app.listen(PORT, () => {
    console.log(`UAV Flight Log Viewer → http://localhost:${PORT}`);
    console.log(`Logs dir: ${LOGS_DIR}`);
});
