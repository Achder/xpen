# Hardware test generators

HPGL test files for checks at the real plotter (see `docs/hardware-session.md`). Both scripts place their geometry
with the A4 calibration saved on 2026-11-20. Update `M` in each script after recalibrating.

| Script              | Output                                                                                                                                                                | Used for                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `make_waves.py`     | `waves-large.hpgl`: 127 wavy lines 2 mm apart that never cross; 445 KB, about 26 min. Also writes `waves-large.svg` as a preview                                      | Large-job check (§6). Unlike `grid-failure.hpgl`, it doesn't soak the paper |
| `make_ring_test.py` | Circles drawn three ways: as the app encodes them, with `PD;` in place first, and with 5 mm overlap. On a used sheet, place free rows with `--rows 80:20 40:8`        | Pen bounce: gaps where strokes start (§9). Rerun after adjusting the pen    |

```sh
python3 scripts/hardware/make_ring_test.py /tmp/ring.hpgl
jq -Rs '{name:"ring test",language:"hpgl",payload:.,stats:null}' /tmp/ring.hpgl |
  curl -X POST http://127.0.0.1:7475/api/plotters/spl450/jobs -H 'content-type: application/json' -d @-
```

Both start with `SP1` and end with `SP0`, so the pen must be in holder 1.
