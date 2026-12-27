# Earth imagery provenance

## Surface albedo — NASA Blue Marble: Next Generation

- Product: Base Map with Topography and Bathymetry, January 2004 global composite.
- Resolution used as the source: 5,400 × 2,700 pixels (8 km/pixel); the browser decodes it asynchronously and downsamples the GPU texture to 3,072 × 1,536.
- Source page: https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/
- Source image: https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/january/world.topo.bathy.200401.3x5400x2700.jpg
- Requested credit: **NASA Earth Observatory**. NASA's Blue Marble page asks users to credit NASA Earth Observatory.

## Mountain relief — USGS GMTED2010 and NOAA ETOPO1

- File: `public/earth/relief.webp` (2,048 × 1,024, about 200 KB), served by the app itself. It holds land slopes, not heights.
- Source: Terrain Tiles on the AWS Open Data registry (https://registry.opendata.aws/terrain-tiles/), zoom 4. According to the tile documentation (https://github.com/tilezen/joerd/blob/master/docs/data-sources.md), land at that zoom is GMTED2010 and sea is ETOPO1.
- Credit: **GMTED2010 courtesy of the U.S. Geological Survey; ETOPO1, U.S. National Oceanic and Atmospheric Administration.** Both are public domain.
- Rebuild with `python3 tools/earth-relief/build.py <folder>`. It is free and needs no account.
- The slopes only change the shading, 10 times stronger than real, and the ground stays a sphere. They fade out between 80° and 84° latitude, where the source ends.
- Ridges finer than the data (about 20 km) come from ridged noise and appear only where the data shows rugged ground. They are illustrative and are left out on computers without a graphics card.
- If the file cannot load, the globe stays smooth.

## Night lights — NASA Black Marble

- Product: 2016 Color global night-lights map, 0.1° grid (3,600 × 1,800 pixels); the browser downsamples the GPU texture to 2,048 × 1,024.
- The NASA Earth Observatory page describes the 2016 product as a cloud-free monthly composite of observed night lights.
- Source page: https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/
- Source image: https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_01deg.jpg
- Credit: **NASA Earth Observatory**; Suomi NPP VIIRS observations, processed by NASA GSFC.

## Reuse and attribution

NASA's Earth Science FAQ says most material published under science.nasa.gov/earth, including imagery, is available for reuse (including commercial reuse) unless a copyright notice identifies a third-party rights holder. NASA should be acknowledged as the source. This implementation links the original NASA product pages, carries the dataset credits, does not include NASA insignia/logotypes, and must not imply NASA endorsement. Check the individual source page for any later copyright or credit changes before redistribution.

## Runtime and fallback behavior

- Requests use browser fetch with CORS mode, omit credentials, and use the browser cache. A response that fails CORS, HTTP validation, image decoding, or the 2:1 equirectangular dimension check is rejected for that layer.
- Image decoding is asynchronous. Where supported, createImageBitmap resizes the decoded image before GPU upload; the bitmap is closed when its Three.js texture is disposed. The HTML image fallback releases its decoded source when its texture is disposed.
- Pending requests are aborted when the Earth scene unmounts. Replaced fallback textures are disposed after the NASA texture is attached.
- If Blue Marble cannot load, the scene retains the deterministic illustrative cartographic fallback and reports that state in the UI.
- If Black Marble cannot load, the scene uses a black 1 × 1 texture. No synthetic city lights are generated or presented as observed data.
- The imagery dates are historical (January 2004 surface composite and 2016 night lights). These textures are visual context, not live Earth observation, a synchronized epoch, or an operational geospatial data product.


## Content Security Policy

The browser fetches Blue Marble and Black Marble from the CORS-enabled https://assets.science.nasa.gov origin. Cloud, lunar-color and LOLA requests use same-origin `/api/imagery/<fixed-id>` endpoints; the Express service fetches the three hard-coded NASA SVS URLs server-side. The browser does not contact `svs.gsfc.nasa.gov`, so no wildcard CORS or CSP origin is required. The proxy accepts no caller-supplied URL, follows redirects only within `*.nasa.gov`, validates JPEG content type, byte limits and 2:1 dimensions, and caches successful assets for 24 hours. The CSP retains only the external origins actually used by browser requests.


## Cloud opacity — NASA/NOAA Climate Prediction Center composite

- Product: NASA Scientific Visualization Studio 4439, "High Resolution Layers from Monsoons: Wet, Dry, Repeat..."; the cloud layer is a global NOAA Climate Prediction Center (CPC) composite.
- Frame used: flat_cpc_clouds_8192x4096.01000_print.jpg (1024 × 512 JPEG). Frame 01000 corresponds to **2014-06-02 00:00 UTC**. The full 4096 × 2048 frame sequence is TIFF with alpha, but browser-native TIFF decoding is not assumed.
- Source page: https://svs.gsfc.nasa.gov/4439/
- Source image: https://svs.gsfc.nasa.gov/vis/a000000/a004400/a004439/flat_cpc_clouds_8192x4096.01000_print.jpg
- Credit: **NASA's Scientific Visualization Studio** and **NOAA Climate Prediction Center**.
- This is a historical cloud snapshot, not current weather or a live satellite feed. The print JPEG has a white background; runtime converts inverse grayscale luminance to alpha so the white background is transparent and darker cloud detail becomes opacity.

## Lunar surface color — NASA CGI Moon Kit 2025

- Product: 2025 lroc_color_2k.jpg (2048 × 1024), centered at 0° longitude.
- Source page: https://svs.gsfc.nasa.gov/4720/
- Source image: https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_2k.jpg
- Derived from the LRO Lunar Reconnaissance Orbiter Camera (LROC) Wide Angle Camera natural-color Hapke-normalized mosaic, with missing high-latitude regions filled using a lower-resolution LOLA albedo map.
- Credit: **NASA's Scientific Visualization Studio**; visualizer Ernie Wright (USRA); scientist Noah Petro (NASA/GSFC).
- NASA describes this map as optimized for visualization, not scientific analysis.

## Lunar elevation — NASA LOLA displacement map

- Product: ldem_3_8bit.jpg (1024 × 512), a low-resolution 8-bit visualization derivative of the Lunar Orbiter Laser Altimeter (LOLA) displacement map.
- Source page: https://svs.gsfc.nasa.gov/4720/
- Source image: https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/ldem_3_8bit.jpg
- Credit: **NASA's Scientific Visualization Studio** and the LRO LOLA instrument team.
- This map is used only as a restrained visual bump map. The LROC color/albedo image is not reused as a height map.

## Planetary texture runtime, fallbacks and orientation

- Cloud, lunar color and lunar elevation requests are asynchronous same-origin fetches to the fixed Express imagery proxy. The server validates upstream HTTP status, NASA-domain redirects, JPEG content type, maximum response size and 2:1 equirectangular dimensions; the browser then validates image decoding and dimensions before GPU upload.
- The browser's `fetch` requests use `mode: same-origin`, same-origin credentials and the browser cache. If the server proxy or upstream NASA source is unavailable, each layer independently retains its deterministic fallback and reports that it is not NASA imagery.
- Cloud alpha is derived from inverse grayscale luminance because the selected NASA/NOAA CPC print JPEG has a white background. Texture metadata retains the original NASA source page, source URL, credit, historical date and same-origin asset path.
- The Moon retains deterministic procedural color fallback. If a NASA layer fails CORS, HTTP validation or decoding, that layer remains on its safe fallback; synthetic content is never labelled as NASA data.
- Moon color and LOLA elevation are separate textures. ImageBitmaps are closed on texture disposal; cloud canvases are cleared; pending requests are aborted on scene unmount; replaced fallback textures are disposed immediately.
- Three.js SphereGeometry maps the 0° texture meridian to local +X. The lunar geometry rotates -90° around Y so the map centre aligns with local +Z, the synchronous Earth-facing axis. Tests verify this direction across orbital phases.
- The cloud layer retains the tested -1.5% local drift relative to the rotating Earth parent; its world-space rate remains 98.5% of Earth rotation.



## Same-origin NASA SVS delivery — 2026-11-07

- Browser requests for the cloud, LROC color and LOLA layers use fixed same-origin paths: `/api/imagery/nasa-noaa-cpc-clouds-2014-06-02`, `/api/imagery/nasa-lroc-color-2025` and `/api/imagery/nasa-lola-elevation-2019`.
- The Express proxy maps those identifiers to the exact NASA SVS source URLs above. It accepts no caller-provided URL, validates the final HTTPS host remains under `*.nasa.gov`, requires JPEG content, enforces per-asset byte limits and checks the 2:1 equirectangular dimensions before caching.
- This avoids direct browser requests to the SVS host, which failed in the PR #92 Playwright browser with `net::ERR_FAILED` and no response headers. Blue Marble and Black Marble requests to `assets.science.nasa.gov` succeeded in the same browser run.
- The proxy is same-origin and cacheable. If the proxy or NASA origin is unavailable, each texture independently retains its deterministic local fallback; the UI never labels fallback content as NASA imagery.


## Air, sea, stars and light

All of this is drawing only. None of it feeds the orbit, power, thermal or mission calculations.

- **Air** (`single-scattering-rayleigh-mie-v2`): the shader follows each line of sight through the air and adds the sunlight scattered once by clean air (Rayleigh) and haze (Mie). It uses published sea-level scattering coefficients and scale heights of 8 km and 1.2 km. The air is drawn 3 times deeper than it is so that it covers more than a pixel; its total optical depth is unchanged. Repeated scattering is not traced and is allowed for with a factor of 1.4 chosen by eye. This is not a calibrated radiative-transfer model, a weather observation or the air density used for drag.
- **Sunlight on the ground and clouds** is reddened by the same air near the edge of night. The Sun direction is the vector used by the day and night calculation, so polar day and night follow the date.
- **Sea**: roughness follows the wave slopes measured by Cox and Munk (1954) for a wind of 7 m/s everywhere. This wind is a typical value, not weather data. Slow patches of rougher and calmer water are decorative.
- **Stars**: 2,887 stars down to magnitude 5.5 from the Yale Bright Star Catalogue, 5th edition, at their J2000 positions. Proper motion and precession are ignored. The brightness range is compressed so faint stars show.
- **Sun**: drawn at its mean apparent diameter of 0.533°. The glow round it is decorative.
- **Spacecraft light**: direct sunlight stops in Earth's shadow (a cylinder), and light reflected from Earth is an approximation based on whether it is day below. Spacecraft are drawn 1,000,000 times larger than they are, and the space station 25,000 times.
- **Trail**: marks the last 10 minutes of the propagated path. It is not exhaust.


## Optional planetary overview — schematic reference layer

The optional Solar System scene displays the Sun and eight planets, including a Saturn ring model. Its circular orbit radii, phase offsets and body sizes are intentionally schematic and exaggerated for legibility. They are not physical scale, not an ephemeris, and must not be used for navigation, conjunction analysis or mission planning. The Earth–Moon scene retains its separate physical radius and mean centre-separation references.

The overview bodies are simulated reference geometry, not tracked spacecraft. They do not alter satellite.js/SGP4 propagation, Kepler state, mission telemetry, orbit design or mission-analysis calculations. The interface discloses the schematic scale and provenance whenever the planetary view is active.
