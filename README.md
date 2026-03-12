# (Eyes on Earth)[https://i-618.github.io/eyes-on-earth/]

A lightweight world monitoring web app.

## What it does
- Shows a global interactive map first.
- Clicking any region opens a region explorer.
- Region explorer includes:
  - Satellite imagery layer
  - OpenStreetMap street layer
  - Quick links to EO Browser, NASA Worldview, and OSM Overpass data
- Loads open region-specific datasets:
  - Current weather (Open-Meteo)
  - Recent earthquakes (USGS)
  - Active natural events (NASA EONET)

## Run locally
Because the app loads external APIs, run it through a local web server (not `file://`).

```bash
cd /home/o1hw2585043/RLabs/Siva/eyes-on-earth
python3 -m http.server 8080
```

Then open `http://localhost:8080`.
