# FrugalCast: data and scripts of the SoftwareX paper

This folder holds what is needed to check and redraw the figures of the paper describing
FrugalCast 1.6.0 (all versions: https://doi.org/10.5281/zenodo.24197717, page: https://frugalcast.cyrilvoyant.com/).
The software itself is in the parent folder of this repository.

## Contents (`paper-softwarex/`)

| Folder | What | Paper |
|---|---|---|
| `jobs/` | `ghi-h1.json`, `edf-h1.json`: the two job files, to open in the FrugalCast page (Open file) | Section 3.1 |
| `validation/ghi-browser.json`, `edf-browser.json` | results exported by the page (engine 1.6.0) for these jobs: forecasts, interval bounds, scores and fitted parameters of every model | Figs. 1 and 4 |
| `validation/example-metrics.json` | scores read from these exports | Fig. 4, text |
| `validation/parity-v2-*.json`, `c4-paper-family-map.json` | comparison of the JavaScript engine with an independent Python reference | Figs. 2 and 3 |
| `validation/figruns/` | outputs of `run-bench.cjs`: 511 runs, 31 models, 7 series | Fig. 5 |
| `figures-src/` | `run-bench.cjs` (runs `engine.js` in Node.js) and the Python scripts that draw the figures | all |

## Running

From the root of the repository (Node.js 22 or later; Python 3 with NumPy and Matplotlib, Pillow for Fig. 1):

1. Benchmark: `node paper-softwarex/figures-src/run-bench.cjs all 1` then `node paper-softwarex/figures-src/run-bench.cjs ghi,edf 2,3,6,12,24`.
   The outputs are written to `paper-softwarex/validation/figruns/` and equal the files given here field by field, except the run times.
2. Figures: `python paper-softwarex/figures-src/<script>.py`.

## Data sources

The series come from the built-in examples of FrugalCast. Their sources and licences are listed in
`LICENSE.md` at the root of the repository (GHI: Copernicus Atmosphere Monitoring Service; electricity: EDF open data, Corsica).

## Licence and citation

Same terms as FrugalCast (PolyForm Noncommercial 1.0.0), see `LICENSE.md`. Please cite the paper and FrugalCast 1.6.0.
