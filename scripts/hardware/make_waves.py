"""Large non-overlapping test plot: wavy lines across an A4 sheet, 2 mm apart, never crossing.

Geometry is built in registration mm (from the paper's left edge, from its bottom edge), mapped to device
units with the saved A4 calibration, and encoded like packages/plot/src/encoders/hpgl.ts.
M is the A4 calibration saved on 2026-11-20; update it after recalibrating. Writes waves-large.hpgl and a full-page
waves-large.svg preview. Used for the large-job check (docs/hardware-session.md section 6): 445 KB, about 26 min.
Usage: python3 make_waves.py OUT_DIR
"""

import math
import sys

M = [0.28293655739748225, -40.28169014084507, 40.176991150442475, 0.0, -456.8403340396361, 8210.422535211268]
LIMITS = (0, 0, 11080, 7720)
SHEET_W, SHEET_H = 210.0, 297.0

L0, L1 = 20.0, 195.0  # from left: 20 mm on the clip side, 15 mm on the right
SPACING = 2.0  # mm between neighbouring lines
STEP = 0.5  # mm between points along a line
MAX_PAIRS_PER_PD = 32


def amplitude(b0: float) -> float:
    """Wave height in mm: 2 mm at the bottom and top, 6 mm mid-sheet."""
    return 2.0 + 4.0 * math.sin(math.pi * (b0 - 20.0) / 257.0)


def offset(l: float, b0: float) -> float:
    """Vertical displacement of line b0 at l. |d offset / d b0| <= ~0.3, so neighbours stay >= 1.4 mm apart."""
    env = math.sin(math.pi * (l - L0) / (L1 - L0))  # flat at both ends
    return amplitude(b0) * env * math.sin(2 * math.pi * l / 45.0 + b0 / 20.0)


def device(l: float, b: float) -> tuple[int, int]:
    return round(M[0] * l + M[2] * b + M[4]), round(M[1] * l + M[3] * b + M[5])


def main() -> None:
    out_dir = sys.argv[1]
    bases = [20.0 + 2 + SPACING * i for i in range(int((277.0 - 2 - 22.0) / SPACING) + 1)]
    n = int(round((L1 - L0) / STEP))
    lines = []
    for k, b0 in enumerate(bases):
        ls = [L0 + i * STEP for i in range(n + 1)]
        if k % 2:
            ls.reverse()  # serpentine: short pen-up hops
        lines.append([(l, b0 + offset(l, b0)) for l in ls])

    # Checks: inside the 15/20 mm margins, inside the device limits, neighbours never closer than 1.2 mm.
    for line in lines:
        for l, b in line:
            assert 15 <= l <= 195 and 15 <= b <= 282, (l, b)
            x, y = device(l, b)
            assert LIMITS[0] <= x <= LIMITS[2] and LIMITS[1] <= y <= LIMITS[3], (x, y)
    gaps = []
    for a, b in zip(bases, bases[1:]):
        gaps.append(min((b + offset(l, b)) - (a + offset(l, a)) for l in [L0 + i * STEP for i in range(n + 1)]))
    min_gap = min(gaps)
    assert min_gap >= 1.2, min_gap

    out = ["IN;SP1;"]
    pen_down_mm = 0.0
    for line in lines:
        pts = []
        for l, b in line:
            p = device(l, b)
            if not pts or pts[-1] != p:
                pts.append(p)
        pen_down_mm += sum(math.dist(line[i], line[i + 1]) for i in range(len(line) - 1))
        out.append(f"PU{pts[0][0]},{pts[0][1]};")
        rest = pts[1:]
        for i in range(0, len(rest), MAX_PAIRS_PER_PD):
            out.append("PD" + ",".join(f"{x},{y}" for x, y in rest[i : i + MAX_PAIRS_PER_PD]) + ";")
    out.append("PU;SP0;")
    hpgl = "".join(out)
    open(f"{out_dir}/waves-large.hpgl", "w").write(hpgl)

    # Preview in sheet mm (y down), for a visual check.
    paths = []
    for line in lines:
        d = "M" + " L".join(f"{l:.2f},{SHEET_H - b:.2f}" for l, b in line)
        paths.append(f'<path d="{d}"/>')
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{SHEET_W}mm" height="{SHEET_H}mm" '
        f'viewBox="0 0 {SHEET_W} {SHEET_H}"><rect width="{SHEET_W}" height="{SHEET_H}" fill="#fff" stroke="#999" '
        f'stroke-width="0.3"/><g fill="none" stroke="#000" stroke-width="0.35">{"".join(paths)}</g></svg>'
    )
    open(f"{out_dir}/waves-large.svg", "w").write(svg)

    pts_total = sum(len(l) for l in lines)
    print(f"lines {len(lines)}  points {pts_total}  bytes {len(hpgl)}  pen-down {pen_down_mm / 1000:.1f} m  min gap {min_gap:.2f} mm")


main()
