# UAV Log Analyzer

Web viewer for FPV UAV flight logs (EdgeTX/OpenTX CSV format).

## Features

- Open any CSV log file via file picker or drag & drop
- Interactive map with gradient-colored flight track (speed / altitude / signal / battery)
- Stats panel: max speed, altitude, distance, duration, data point count
- Telemetry charts: speed, altitude, battery, signal
- Hover tooltip showing GPS, speed, altitude, heading, battery and link quality at each point
- Dark mode, satellite and street map layers

## Run

```bash
npm install
npm start
# → http://localhost:3456
```

## Log format

Expects CSV files from EdgeTX/OpenTX telemetry logs with columns:
`GPS`, `GSpd(kmh)`, `Alt(m)`, `Hdg(°)`, `VSpd(m/s)`, `Bat(%)`, `Curr(A)`, `RxBt(V)`, `RQly(%)`, `1RSS(dB)`, `FM`, `Date`, `Time`
