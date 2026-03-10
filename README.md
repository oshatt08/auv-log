# ✈ UAV Flight Log Analyzer

A lightweight, browser-based viewer for FPV drone and fixed-wing flight logs.
Load a CSV telemetry file and instantly see your flight path on an interactive map, with speed/altitude coloring, telemetry charts, and hover stats at every point.

---

## 🗺 Features

| Feature | Details |
|---|---|
| **Interactive map** | Leaflet map with Dark, Satellite and Street tile layers |
| **Gradient track** | Flight path colored by speed, altitude, signal or battery |
| **Telemetry charts** | Speed, altitude, battery and signal plotted over time |
| **Hover tooltip** | GPS, speed, altitude, heading, vertical speed, battery, link quality and flight mode at every point |
| **Stats panel** | Max/avg speed, max/min/avg altitude, total distance, flight duration and point count |
| **File privacy** | Files are parsed **entirely in your browser** — nothing is uploaded anywhere |
| **Drag & drop** | Drop a CSV file directly onto the map |

---

## 🚀 Getting Started

### Requirements
- [Node.js](https://nodejs.org/) v18 or newer

### Run locally

```bash
# Clone the repo
git clone https://gitea.xaviercat.com/guy/auv-log-analyzer.git
cd auv-log-analyzer

# Install dependencies (just Express)
npm install

# Start the server
npm start
```

Then open **http://localhost:3456** in your browser.

### 🐳 Run with Docker (recommended)

```bash
# Clone the repo
git clone https://gitea.xaviercat.com/guy/auv-log-analyzer.git
cd auv-log-analyzer

# Start (builds image automatically on first run)
docker compose up -d
```

Then open **http://localhost:3456** in your browser.

To **stop** it:
```bash
docker compose down
```

> **Note:** By default the container expects logs at `/disks/t1/logs` on the host.
> Edit the `volumes:` section in `docker-compose.yml` to point to wherever your log files live:
> ```yaml
> volumes:
>   - /your/path/to/logs:/logs:ro
> ```

---

## 📂 How to use

1. **Click `Open`** in the top-left of the sidebar — or **drag a CSV file** onto the map area.
2. The **stats panel** opens on the right showing distance, duration, max speed, altitude and more.
3. Click **`Show on Map`** to render the flight track.
4. **Hover over the map** to see point-by-point telemetry in the tooltip.
5. Use the **Color Track By** buttons to recolor the path by Speed / Altitude / Signal / Battery.
6. Use the **chart tabs** to switch between Speed, Altitude, Battery and Signal over time.
7. Switch map style (Dark / Satellite / Street) using the layer control in the top-right corner.

---

## 📋 Supported log format

This tool reads **EdgeTX / OpenTX telemetry CSV logs** — the files found in the `LOGS/` folder on your radio's SD card.

Expected columns (not all are mandatory, missing ones are skipped):

| Column | Description |
|---|---|
| `GPS` | `lat lon` space-separated |
| `GSpd(kmh)` | Ground speed |
| `Alt(m)` | Altitude |
| `Hdg(°)` | Heading |
| `VSpd(m/s)` | Vertical speed |
| `Bat(%)` | Battery percentage |
| `Curr(A)` | Current draw |
| `RxBt(V)` | Receiver battery voltage |
| `RQly(%)` | Link quality |
| `1RSS(dB)` | RSSI |
| `FM` | Flight mode |
| `Date` / `Time` | Timestamp |

> **Tip:** If the log has GPS data but many columns are missing, the viewer will still show the flight path and whatever data is available.

---

## 🛠 Tech stack

- **Backend:** Node.js + Express — serves static files and parses large CSVs server-side, downsampling to 600 map points to keep the browser fast
- **Frontend:** Vanilla HTML/CSS/JS
- **Map:** [Leaflet.js](https://leafletjs.com/) with an HTML5 Canvas overlay (no per-point DOM elements)
- **Charts:** [Chart.js](https://www.chartjs.org/)
- **Tiles:** CartoDB (dark), Esri (satellite), OpenStreetMap (street)

---

## 📸 Screenshots

![App overview](screenshots/screenshot-app.png)

![Stats and track](screenshots/screenshot-data.png)

---

## 📄 License

MIT — do whatever you want with it.
