# Hardware session checklist

Run this at the Sekonic SPL-450+ with a Mac, a USB-serial cable, A4 paper (A3 if available), a steel ruler and a pen
in slot 1. Work through the sections in order, and fill in the **Result** line under each one. The results decide the
default margin (R4, `DEFAULT_MARGIN_MM` in `apps/desktop/src/state/settings.ts`) and any calibration fixes, which come
back as a follow-up.

All commands run from the repo root through mise (`mise exec -- …`).

**Before every session:** power on with the pen gripper empty (anything in it, even the empty pen adapter,
triggers the start-up ALARM) and insert the pen after start-up. Keep test moves at least 10 mm from the paper
clip. Don't push the carriage while the plotter is on; if it moves, power-cycle before plotting.

## 1. Smoke test (plan 1, Task 12)

- [ ] Close Inkscape, and anything else that might hold the serial port.
- [ ] Start the server against the real port: `mise exec -- cargo run -p print-server`.
- [ ] Probe the plotter:

    ```sh
    curl -X POST http://127.0.0.1:7475/api/plotters/spl450/control \
      -H 'content-type: application/json' -d '{"type":"probe"}'
    ```

    Expected: identity `7475A`, A4 limits (`0,0 – 11080,7720`), paper mode `a4`.

- [ ] Submit a small HPGL square and watch it plot:

    ```sh
    curl -X POST http://127.0.0.1:7475/api/plotters/spl450/jobs \
      -H 'content-type: application/json' \
      -d '{"name":"square","language":"hpgl","payload":"IN;SP1;PU2000,2000;PD4000,2000,4000,4000,2000,4000,2000,2000;PU;SP0;","stats":null}'
    ```

**Result:** pass, 2026-11-20 (all five plan-1 Task 12 steps;).

## 2. Desktop app

- [ ] Leave the server from section 1 running and start the app: `mise exec -- pnpm --filter @xpen/desktop tauri dev`.
      It attaches to the running server; the status bar shows `127.0.0.1:7475`.
- [ ] Press **Probe** in the Connection panel. The status bar shows `7475A · A4`.

**Result:** pass, 2026-11-20. The release build (`/Applications/xpen.app`) attached to the standalone server on
`127.0.0.1:7475`; **Probe** showed `7475A · A4`.

## 3. The 29 mm strip ("Step 0" in the spec)

- [ ] In the Jog panel, go to each hard-clip corner (**Corner 1**–**Corner 4**). The corners at `y = 7720` sit
      next to the paper clip: approach them in 1 mm jog steps rather than jumping there. For each, note where the pen sits
      relative to the paper.
- [ ] Under **Go to**, enter `x = -200`, `y = 0` and press **Go to**. Under **Advanced**, send `OA;` and record the
      reply. Can the mechanism travel left of 0?
- [ ] Measure the unreachable strip in mm.
- [ ] Record a recommended default margin. If it differs from 15 mm, it replaces `DEFAULT_MARGIN_MM` (R4).

| Corner | Device position | Pen relative to the paper                         |
| ------ | --------------- | ------------------------------------------------- |
| 1      | 0, 0            | 10 mm above bottom, 8 mm inside right edge (home) |
| 2      | 11080, 0        | top-right, as expected (~10 mm from top)          |
| 3      | 11080, 7720     | top-left, as expected (~9–10 mm from left edge)   |
| 4      | 0, 7720         | bottom-left, as expected (start-up park position) |

- `OA` reply after `x=-200, y=0`: `0,0,0`. The pen did not move past home: the controller clamps negative
  coordinates at 0, as in October.
- Unreachable strip (mm): about 8–10 mm along every edge (bottom 10, right 8, top ~10, left ~9–10). October's
  29 mm strip did not reproduce with a clean start-up (gripper empty at power-on).
- Recommended default margin (mm): 15. Keep `DEFAULT_MARGIN_MM`.

**Result:** pass, 2026-11-20. All four corners landed where predicted from the home measurement. Before
calibration, the Plotter preview and jog arrows use raw device axes (landscape, +X right). In A4 mode that is
90° off the portrait sheet; see the plan-3 follow-ups.

## 4. Calibration wizard on A4

- [ ] Load A4 paper: left edge under the holder bar, bottom edge on the marking.
- [ ] Press **Calibrate** and run the wizard: Probe plotter → Plot crosses → measure the six values → Solve.
- [ ] Record the six measurements and the diagnostics, then Save.

| Cross | From left (mm) | From bottom (mm) |
| ----- | -------------- | ---------------- |
| 1     | 179            | 35               |
| 2     | 179            | 261              |
| 3     | 37             | 36               |

- Scale X / Scale Y: 40.18 / 40.28 units/mm (nominal 40; within whole-mm measuring precision)
- Skew / Rotation / Mirrored: ~0.4° (cross 3 is 1 mm higher than cross 1) / A4 axes as expected / not mirrored

- [ ] Plot the verification sheet. Measure the rulers and the rectangle's edge distances and compare them with the
      wizard's checklist. The target error is ≤ 0.5 mm.

| Check                 | Expected (mm) | Measured (mm) | Error (mm) |
| --------------------- | ------------- | ------------- | ---------- |
| Rectangle left edge   |               |               |            |
| Rectangle bottom edge |               |               |            |
| Horizontal ruler      | 100           |               |            |
| Vertical ruler        | 100           |               |            |

**Result:** pass, 2026-11-20. Saved matrix `[0.2829, -40.2817, 40.1770, 0, -456.84, 8210.42]` (the six values
above were measured to the nearest mm and recovered from it). The verification sheet was checked against the wizard's
checklist: all within tolerance (user-confirmed; individual values not recorded). Before calibrating, a pen-up
`IN;SP1;PU2000,2000;PU;SP0;` test confirmed the gripper fetches the pen adapter from holder 1 and returns it cleanly.
From now on the pen lives in holder 1.

## 5. A3 (if available)

- [ ] Switch the plotter to A3, load A3 paper and probe. The status bar shows `A3`, and the Calibration panel says
      "Not calibrated for A3".
- [ ] Repeat sections 3 and 4 in A3 mode, recording the same values.

**Result:**

## 6. Large job

- [x] Plot a ≥ 400 KB HPGL file (the one that failed under Inkscape) to completion:

    ```sh
    jq -Rs '{name:"large",language:"hpgl",payload:.,stats:null}' large.hpgl |
      curl -X POST http://127.0.0.1:7475/api/plotters/spl450/jobs -H 'content-type: application/json' -d @-
    ```

    The status bar shows the job's progress until it finishes.

- [x] Submit it again and cancel it mid-job
      (`curl -X DELETE http://127.0.0.1:7475/api/plotters/spl450/jobs/<job id>`). The plotter stops and the job ends
      `cancelled`.
- [ ] Quitting the app mid-job shows the quit warning: see section 7.

**Result:** pass.

- **Full run, 2026-11-23.** `grid-failure.hpgl` overdraws the same area at the bottom of the sheet until the paper
  soaks through, so a new test file was generated: 127 wavy lines 2 mm apart that never cross (closest approach
  1.4 mm). It is placed with the saved A4 calibration inside 15–20 mm margins: 444 921 bytes, 44 577 points,
  23.4 m pen-down, `SP1`…`SP0` with the pen in holder 1. 15:00:11 start → 15:26:17 all bytes sent → 15:26:32 `done`
  (26 min 21 s, about 281 bytes/s). 5 600 progress events, buffer free 513–5120, no errors. Port closed 5 s after
  the job ended. Physically: an even, gradually changing wave pattern; no wet or torn paper.
- **Mid-job cancel, 2026-11-20.** The first attempt used `grid-failure.hpgl`, with Y scaled by 0.70 to fit the
  7720 limit (448 995 bytes). It ran at about 162 bytes/s, with no errors and buffer free 513–5120, and was
  cancelled while drawing at 222 510 bytes (50 %). The job ended `cancelled` about 1 s later; `OE` 0, pen up at
  `1291,0`.

## 7. Desktop app checks: quitting mid-job

The quit warning guards the server the app embeds, so it only appears when the app runs its own server.

- [x] Stop the standalone server from section 1 (Ctrl-C), quit the app, and start it again with
      `mise exec -- pnpm --filter @xpen/desktop tauri dev`. With nothing on port 7475 it embeds the server; the status
      bar shows `embedded`.
- [x] Start a long job (the large file from section 6, submitted with the same `curl`).
- [x] Press **Cmd+Q**. A dialog "A plot is still running" appears.
    - [x] **Keep running**: the app stays open and the job keeps plotting.
- [x] Close the window (red close button). The same dialog appears.
    - [x] **Quit and cancel**: the app quits, the plotter stops, and port 7475 is free
          (`lsof -nP -iTCP:7475 -sTCP:LISTEN` prints nothing).
- [x] Known limitation (Tauri on macOS): **Quit** from the Dock menu and logging out bypass the dialog. Check that the
      server still stops cleanly: start a long job, quit from the Dock menu, and confirm the plotter stops and port 7475
      is free.

**Result:** pass, 2026-11-23. Used the installed release app (`/Applications/xpen.app`) instead of `tauri dev`;
with the standalone server stopped it embedded its own server on port 7475. The long job was `waves-large.hpgl` with
every `PD` turned into `PU` and `SP1`/`SP0` removed (444 913 bytes), so the carriage ran the full path without a pen.
Cmd+Q and the close button both showed the dialog; **Keep running** kept the job plotting; **Quit and cancel** quit
the app and the carriage stopped. Quit from the Dock menu skipped the dialog as expected, and the carriage still
stopped. After each quit, no process was listening on port 7475 and no `xpen-desktop` process was left.

## 8. Studio plots

Needs the plotter probed and calibrated for A4 (sections 2 and 3), the sheet setting on A4, and A4 paper loaded. Run
these checks in a release build, which serves the UI the way the packaged app does: build it with
`mise exec -- pnpm --filter @xpen/desktop tauri build` and start `target/release/xpen-desktop` (bundling is off, so
there is no `.app`).

- [x] Open **Studio**, tool **Grid**. The preview renders (no endless "Computing…"): the preview worker loads in the
      release build.
- [x] Move a Grid slider, then press **Cmd+Z**: the slider goes back. Press **Cmd+Shift+Z**: the change comes back.
      The native Edit menu must not swallow either shortcut inside the Tauri window.
- [x] Mode **Line art**, default parameters. Press **Plot**, check the summary, then **Send to plotter**. The plot
      completes and matches the preview.
- [x] While that plot runs, the status bar shows the job name (`Grid HH:MM`), a progress bar that advances from the
      start of sending, and a Cancel button. Start a second Grid plot and press **Cancel** in the status bar: the
      plotter stops and the job leaves the status bar.
- [x] Choose tool **Import**, open `apps/desktop/e2e/fixtures/square-100mm.svg`, set **Fit** to **Actual size**, then
      **Plot** and **Send to plotter**.
- [x] Measure the square with the ruler: **100 ± 0.5 mm** on both sides.

**Result:** pass, 2026-11-23, in the installed release app (`/Applications/xpen.app`, embedded server).
- The Grid preview renders; Cmd+Z and Cmd+Shift+Z work inside the window.
- Grid in line-art mode with default parameters (`Grid 15:35`): 142 528 bytes, 10.81 m pen-down, 70 segments. It ran
  from 15:35:30 to 15:45:33 (10 min 3 s) and ended `done` with no errors. The plot matches the preview.
- The status bar showed the job name, a progress bar that advanced from the start of sending, the elapsed time and
  the stop button.
- Second Grid plot (`Grid 15:47`), cancelled from the status bar: the plotter stopped immediately and the job left
  the status bar. It ended `cancelled` 21 s after it started, with 9 485 of 142 528 bytes sent.
- Import of `square-100mm.svg` at actual size: the measured square matches 100 mm on both sides within ruler
  accuracy.
- Found a bug: the Plot summary estimated **~35 s** for the Grid plot, which took 10 min. See the 03 follow-ups.

## 9. Studio tools (plan 5)

Same setup as section 8: a release build, the plotter probed and calibrated for A4, A4 paper loaded.

- [x] Tool **Swirly**, mode **Line art**, default parameters. **Plot** and **Send to plotter**. The plot completes and
      matches the preview.
- [x] Tool **Wordy**, mode **Line art**, **Line Font** set to **Hershey Sans**. **Plot** and **Send to plotter**. The
      letters are single strokes and match the preview.
- [x] Tool **Dither**, choose a photo, **Pixel Pitch (mm)** 3, mode **Line art**. **Plot** and **Send to plotter**. The
      dots are legible and match the preview.
- [x] Packaged app, tool **Wordy**: the fonts render in the preview.
- [x] Packaged app, tool **Metaballs**: drag a handle, then press **Cmd+Z** once. The whole drag undoes in one step.

**Result:** pass, 2026-11-23, installed release app.

- Wordy fonts and the Metaballs one-step drag undo: pass.
- Wordy in line art with Hershey Sans: the letters are single strokes and look flawless.
- **Swirly, first run (`Swirly 15:58`, 22 885 bytes, 10.93 m pen-down, 4 min 28 s):** every ellipse had a 2–3 mm
  gap at the bottom right, where its ring starts. The geometry is closed: `flattenEllipse` repeats the first point,
  and the optimizer and encoder keep it. The cause was physical. The pen bounced as it landed while the carriage
  was already moving, so the first 2–3 mm of every stroke were drawn in the air. The pen had been raised in the
  adapter earlier that day to clear the clip, which made the drop longer.
  - Ring test (`make_ring_test.py`, circles of r = 20 and 8 mm). Three variants: as encoded today; `PD;` in place
    before the first move; 5 mm of overlap past the start. Only the overlap closed. `PD;` in place did not help,
    and neither did `VS10`: the plotter doesn't wait for the pen to settle, and HPGL has no dwell command.
  - Pen lowered in the adapter, in two steps: all rings close, with every variant. The USB adapter had to be
    replugged after the first adjustment. The FTDI driver failed `tcsetattr` with EINVAL until it was replugged.
- Signed off by the operator after the ring test. The server's job log has no second Swirly run and no Dither plot after
  the pen was lowered, so the Dither item rests on that sign-off, not on a recorded job.

## 10. Plan 6 checks

- [x] In the packaged app, each Save button (**Save HPGL…**, **Save SVG…**, **Save PNG…**) writes a file through the dialog (fs scope).
- [x] The line-art SVG opens in Inkscape at 210 × 297 mm with a "Pen 1" layer.
- [x] A 300 dpi A4 PNG is 2480 × 3508 px.
- [ ] A saved HPGL file plots identically when sent with the old Inkscape sender.
- [ ] The Jobs screen follows a real plot, and **Cancel** mid-plot lifts the pen.
- [ ] **Pi:** the `build:pi` binary runs on the Pi with `--bind 0.0.0.0`, logs the LAN warning, and lists `/dev/ttyUSB0` with its USB description. In the packaged app, connect via Plotter → Print server both by `raspberrypi.local` and by the Pi's IP address, and plot.

**Result:** partial, 2026-11-23, installed release app.

- Save HPGL, SVG and PNG each wrote a file through the dialog (`~/Downloads/swirly-2026-11-23-1647.{png,svg}`,
  `swirly-2026-11-23-1648.hpgl`).
- The SVG is `width="210mm" height="297mm"`, with one Inkscape layer `Pen 1` (`id="pen-1"`).
- The 300 dpi PNG is 2480 × 3508 px. Its stored resolution reads 72 dpi, so image editors show it at the wrong
  physical size (see the 06 follow-ups).
- The HPGL file is 22 885 bytes, the same size as the `Swirly 15:58` job.
- The operator reported everything working. The server's job log has no plot after 15:44, so the Jobs-screen cancel
  item is still open. The Inkscape-sender comparison and the Pi check were not run.
