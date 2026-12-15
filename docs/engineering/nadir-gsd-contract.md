# Nadir geometric ground-sample-distance contract

**Status:** Nadir pinhole geometric GSD calculation is implemented and unit-tested. Expanded imaging geometry remains out of scope.

## Equation

`GSD = H × p / f`

where:

- `H` is spacecraft altitude above the reference surface in metres.
- `p` is detector pixel pitch in metres.
- `f` is focal length in metres.
- Output is geometric metres per pixel at nadir.

The API accepts altitude in km, focal length in mm and detector pitch in µm, validates each input, converts explicitly to SI, and returns metres per pixel.

## Domain and exclusions

This is a nadir pinhole geometric estimate only. It does not model off-nadir projection, spacecraft attitude, terrain elevation, Earth curvature across the image, optical distortion, modulation transfer function, detector sampling, image resampling, motion smear, jitter or delivered image resolution. It must not be presented as guaranteed delivered image resolution.
