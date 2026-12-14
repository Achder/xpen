"""Ring-closure test: why do Swirly's ellipses leave a 2-3 mm gap where each ring starts?

Draws circles that start at their rightmost point and run clockwise on the sheet, like flattenEllipse
(packages/vector/src/geometry.ts) with the app's 0.05 mm tolerance. Columns (left -> right on the sheet):
  A  as the app encodes it today:     PU start; PD p1..pn;
  B  explicit pen-down in place first: PU start; PD; PD p1..pn;
  C  as A, then 5 mm of overlap past the start point
Default rows (top -> bottom): r = 20 mm, r = 8 mm, r = 20 mm at VS10 (slow). On a used sheet, pass free rows as
CENTER_FROM_BOTTOM:RADIUS, e.g. `--rows 80:20 40:8` (lower third) or `--rows 265:8` (top strip).
M is the A4 calibration saved on 2026-11-20 (device = M . (mm from left, mm from bottom)); update it after recalibrating.
See docs/hardware-session.md section 9.
Usage: python3 make_ring_test.py OUT_FILE [--rows B:R ...]
"""

import argparse

import math

M = [0.28293655739748225, -40.28169014084507, 40.176991150442475, 0.0, -456.8403340396361, 8210.422535211268]
TOL = 0.05


def device(l: float, b: float) -> tuple[int, int]:
    return round(M[0] * l + M[2] * b + M[4]), round(M[1] * l + M[3] * b + M[5])


def ring(cl: float, cb: float, r: float, overlap_mm: float = 0.0) -> list[tuple[float, float]]:
    n = max(8, math.ceil(math.pi / math.acos(1 - TOL / r)))
    extra = math.ceil(overlap_mm / (2 * math.pi * r / n)) if overlap_mm else 0
    # Sheet y runs down, so "clockwise on the sheet" means fromBottom = cb - r*sin(t).
    return [(cl + r * math.cos(2 * math.pi * i / n), cb - r * math.sin(2 * math.pi * i / n)) for i in range(n + 1 + extra)]


def encode(points: list[tuple[float, float]], pd_first: bool) -> str:
    pts = [device(l, b) for l, b in points]
    out = f"PU{pts[0][0]},{pts[0][1]};" + ("PD;" if pd_first else "")
    rest = pts[1:]
    for i in range(0, len(rest), 32):
        out += "PD" + ",".join(f"{x},{y}" for x, y in rest[i : i + 32]) + ";"
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--rows", nargs="+", metavar="B:R")
    args = ap.parse_args()
    cols = {"A": 50.0, "B": 105.0, "C": 160.0}
    rows = [(230.0, 20.0, ""), (180.0, 8.0, ""), (130.0, 20.0, "VS10;")]
    if args.rows:
        rows = [(float(b), float(r), "") for b, r in (spec.split(":") for spec in args.rows)]
    for cb, r, _ in rows:
        assert 15 <= cb - r and cb + r <= 282, f"row {cb}:{r} leaves the 15 mm margins"
    out = "IN;SP1;"
    for cb, r, vs in rows:
        out += vs
        out += encode(ring(cols["A"], cb, r), pd_first=False)
        out += encode(ring(cols["B"], cb, r), pd_first=True)
        out += encode(ring(cols["C"], cb, r, overlap_mm=5.0), pd_first=False)
    out += "PU;SP0;"
    open(args.out, "w").write(out)
    print(f"{len(out)} bytes")


main()
