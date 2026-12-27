# Communications link-budget and ground-station contract

**Status:** Explicit WGS84 station geometry, elevation-mask contact windows and a preliminary RF link budget are implemented. Hardware and station-network validation remain open.

## Ground-station record

The mission must supply a station name (label), WGS84 latitude/longitude in degrees and an elevation mask in degrees. The label is never geocoded and no station-name fallback is used. Invalid or missing coordinates are rejected.

## Contact geometry

- The orbit is sampled for a 24-hour analysis interval at 30-second cadence.
- Contact is geometrically available when station elevation meets or exceeds the station elevation mask.
- Rise/set transitions are bracketed and refined with bisection to 0.1-second interval tolerance.
- Boundary-touching contacts are marked as censored.
- Contact count, total contact minutes and average contact duration are reported.

These are geometric opportunities only. The model does not check station operating hours, maintenance, antenna scheduling, weather, network availability, regulatory coordination or competing spacecraft demand.

## RF link budget

The model uses free-space path loss at the slant range corresponding to the station elevation mask, transmit power, antenna gains, bandwidth, receiver noise figure, additional link losses and required C/N. Default conceptual assumptions are 3 dB receiver noise figure, 2 dB additional link losses and 10 dB required C/N; each is exposed as an editable spacecraft input.

Data capacity assumes the configured downlink rate is sustained for all computed geometric contact windows. It is not a modem throughput guarantee.

## Exclusions

No antenna pattern, polarization mismatch, atmospheric/rain loss, pointing loss, cable-specific loss, implementation margin beyond the editable aggregate loss, station schedule, real station capacity or independent RF reference case is included. Results are preliminary educational estimates only.
