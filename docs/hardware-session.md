# Hardware session checklist

Run this at the Sekonic SPL-450+ with a Mac, a USB-serial cable, A4 paper (A3 if available), a steel ruler and a pen
in slot 1. Work through the sections in order, and fill in the **Result** line under each one. The results decide the
default margin (`DEFAULT_MARGIN_MM` in `apps/desktop/src/state/settings.ts`) and any calibration fixes.

All commands run from the repo root through mise (`mise exec -- …`).

**Before every session:** power on with the pen gripper empty (anything in it, even the empty pen adapter,
triggers the start-up ALARM) and insert the pen after start-up. Keep test moves at least 10 mm from the paper
clip. Don't push the carriage while the plotter is on; if it moves, power-cycle before plotting.

## 1. Smoke test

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

**Result:**

## 2. Desktop app

- [ ] Leave the server from section 1 running and start the app: `mise exec -- pnpm --filter @xpen/desktop tauri dev`.
      It attaches to the running server; the status bar shows `127.0.0.1:7475`.
- [ ] Press **Probe** in the Connection panel. The status bar shows `7475A · A4`.

**Result:**

## 3. Unreachable strip at the paper edges

- [ ] In the Jog panel, go to each hard-clip corner (**Corner 1**–**Corner 4**). The corners at `y = 7720` sit
      next to the paper clip: approach them in 1 mm jog steps rather than jumping there. For each, note where the pen sits
      relative to the paper.
- [ ] Under **Go to**, enter `x = -200`, `y = 0` and press **Go to**. Under **Advanced**, send `OA;` and record the
      reply. Can the mechanism travel left of 0?
- [ ] Measure the unreachable strip in mm.
- [ ] Record a recommended default margin. If it differs from 15 mm, it replaces `DEFAULT_MARGIN_MM`.

| Corner | Device position | Pen relative to the paper |
| ------ | --------------- | ------------------------- |
| 1      | 0, 0            |                           |
| 2      | 11080, 0        |                           |
| 3      | 11080, 7720     |                           |
| 4      | 0, 7720         |                           |

- `OA` reply after `x=-200, y=0`:
- Unreachable strip (mm):
- Recommended default margin (mm):

**Result:**

## 4. Calibration wizard on A4

- [ ] Load A4 paper: left edge under the holder bar, bottom edge on the marking.
- [ ] Press **Calibrate** and run the wizard: Probe plotter → Plot crosses → measure the six values → Solve.
- [ ] Record the six measurements and the diagnostics, then Save.

| Cross | From left (mm) | From bottom (mm) |
| ----- | -------------- | ---------------- |
| 1     |                |                  |
| 2     |                |                  |
| 3     |                |                  |

- Scale X / Scale Y (nominal 40 units/mm):
- Skew / Rotation / Mirrored:

- [ ] Plot the verification sheet. Measure the rulers and the rectangle's edge distances and compare them with the
      wizard's checklist. The target error is ≤ 0.5 mm.

| Check                 | Expected (mm) | Measured (mm) | Error (mm) |
| --------------------- | ------------- | ------------- | ---------- |
| Rectangle left edge   |               |               |            |
| Rectangle bottom edge |               |               |            |
| Horizontal ruler      | 100           |               |            |
| Vertical ruler        | 100           |               |            |

**Result:**

## 5. A3 (if available)

- [ ] Switch the plotter to A3, load A3 paper and probe. The status bar shows `A3`, and the Calibration panel says
      "Not calibrated for A3".
- [ ] Repeat sections 3 and 4 in A3 mode, recording the same values.

**Result:**

## 6. Large job

- [ ] Plot a ≥ 400 KB HPGL file (for example from `scripts/hardware/make_waves.py`) to completion:

    ```sh
    jq -Rs '{name:"large",language:"hpgl",payload:.,stats:null}' large.hpgl |
      curl -X POST http://127.0.0.1:7475/api/plotters/spl450/jobs -H 'content-type: application/json' -d @-
    ```

    The status bar shows the job's progress until it finishes.

- [ ] Submit it again and cancel it mid-job
      (`curl -X DELETE http://127.0.0.1:7475/api/plotters/spl450/jobs/<job id>`). The plotter stops and the job ends
      `cancelled`.
- [ ] Quitting the app mid-job shows the quit warning: see section 7.

**Result:**

## 7. Desktop app checks: quitting mid-job

The quit warning guards the server the app embeds, so it only appears when the app runs its own server.

- [ ] Stop the standalone server from section 1 (Ctrl-C), quit the app, and start it again with
      `mise exec -- pnpm --filter @xpen/desktop tauri dev`. With nothing on port 7475 it embeds the server; the status
      bar shows `embedded`.
- [ ] Start a long job (the large file from section 6, submitted with the same `curl`).
- [ ] Press **Cmd+Q**. A dialog "A plot is still running" appears.
    - [ ] **Keep running**: the app stays open and the job keeps plotting.
- [ ] Close the window (red close button). The same dialog appears.
    - [ ] **Quit and cancel**: the app quits, the plotter stops, and port 7475 is free
          (`lsof -nP -iTCP:7475 -sTCP:LISTEN` prints nothing).
- [ ] Known limitation (Tauri on macOS): **Quit** from the Dock menu and logging out bypass the dialog. Check that the
      server still stops cleanly: start a long job, quit from the Dock menu, and confirm the plotter stops and port 7475
      is free.

**Result:**

## 8. Studio plots

Needs the plotter probed and calibrated for A4 (sections 2 and 3), the sheet setting on A4, and A4 paper loaded. Run
these checks in a release build, which serves the UI the way the packaged app does: build it with
`mise exec -- pnpm --filter @xpen/desktop tauri build` and start `target/release/xpen-desktop` (bundling is off, so
there is no `.app`).

- [ ] Open **Studio**, tool **Grid**. The preview renders (no endless "Computing…"): the preview worker loads in the
      release build.
- [ ] Move a Grid slider, then press **Cmd+Z**: the slider goes back. Press **Cmd+Shift+Z**: the change comes back.
      The native Edit menu must not swallow either shortcut inside the Tauri window.
- [ ] Mode **Line art**, default parameters. Press **Plot**, check the summary, then **Send to plotter**. The plot
      completes and matches the preview.
- [ ] While that plot runs, the status bar shows the job name (`Grid HH:MM`), a progress bar that advances from the
      start of sending, and a Cancel button. Start a second Grid plot and press **Cancel** in the status bar: the
      plotter stops and the job leaves the status bar.
- [ ] Choose tool **Import**, open `apps/desktop/e2e/fixtures/square-100mm.svg`, set **Fit** to **Actual size**, then
      **Plot** and **Send to plotter**.
- [ ] Measure the square with the ruler: **100 ± 0.5 mm** on both sides.

**Result:**

## 9. Studio tools

Same setup as section 8: a release build, the plotter probed and calibrated for A4, A4 paper loaded.

- [ ] Tool **Swirly**, mode **Line art**, default parameters. **Plot** and **Send to plotter**. The plot completes and
      matches the preview.
- [ ] Tool **Wordy**, mode **Line art**, **Line Font** set to **Hershey Sans**. **Plot** and **Send to plotter**. The
      letters are single strokes and match the preview.
- [ ] Tool **Dither**, choose a photo, **Pixel Pitch (mm)** 3, mode **Line art**. **Plot** and **Send to plotter**. The
      dots are legible and match the preview.
- [ ] Packaged app, tool **Wordy**: the fonts render in the preview.
- [ ] Packaged app, tool **Metaballs**: drag a handle, then press **Cmd+Z** once. The whole drag undoes in one step.

If strokes have a gap of 2-3 mm where they start, the pen bounces as it lands. Lower the pen in the adapter and check
with `scripts/hardware/make_ring_test.py`.

**Result:**

## 10. Export, jobs and Raspberry Pi

- [ ] In the packaged app, each Save button (**Save HPGL…**, **Save SVG…**, **Save PNG…**) writes a file through the dialog (fs scope).
- [ ] The line-art SVG opens in Inkscape at 210 × 297 mm with a "Pen 1" layer.
- [ ] A 300 dpi A4 PNG is 2480 × 3508 px.
- [ ] A saved HPGL file plots identically when sent with the old Inkscape sender.
- [ ] The Jobs screen follows a real plot, and **Cancel** mid-plot lifts the pen.
- [ ] **Pi:** the `build:pi` binary runs on the Pi with `--bind 0.0.0.0`, logs the LAN warning, and lists `/dev/ttyUSB0` with its USB description. In the packaged app, connect via Plotter → Print server both by `raspberrypi.local` and by the Pi's IP address, and plot.

**Result:**
