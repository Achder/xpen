# xpen

![xpen Studio with the Grid tool in line-art mode](docs/images/preview.jpg)

xpen is a desktop app for pen plotters. It makes generative line art, imports SVG and HPGL files, and sends the
result to a plotter through a small print server.

- **Studio**: generative tools (Grid, Swirly, Waves, Knot, Displace, Orb, Twist, Wordy and more) with a true-scale
  preview, presets, multi-pen layers, and SVG, PNG and HPGL export.
- **Plotter**: connect, jog the pen, and calibrate the drawing area with a ruler.
- **Jobs**: a queue with live progress and cancel.
- **Print server** (Rust): drives the plotter over a serial port. It runs inside the app, or on its own, for
  example on a Raspberry Pi next to the plotter.

## Status

xpen is a personal project, shared as is. It is tested on macOS with one plotter: the **Sekonic SPL-450+** (HP 7475A
HP-GL emulation, RS-232 through an FTDI USB adapter). Other HP-GL plotters on a serial port can work with a new
profile in `crates/plotter-core/profiles/`.

## Download

Each [GitHub release](https://github.com/Achder/xpen/releases) has prebuilt files:

- `xpen-<tag>-macos-arm64.zip`: the macOS app (Apple silicon). It is not code-signed, so macOS blocks it at first
  start. Unzip it, move `xpen.app` to `/Applications`, then run `xattr -dr com.apple.quarantine /Applications/xpen.app`.
- `xpen-<tag>-windows-x64-setup.exe`: a Windows installer. **Untested**: it is built in CI, but nobody has run xpen
  on Windows yet. It is not code-signed, so SmartScreen warns at first start (More info → Run anyway). Serial ports
  are named `COM3` and similar on Windows.
- `print-server-<tag>-linux-arm64.tar.gz`: the print server for a 64-bit Raspberry Pi (see
  [Print server on a Raspberry Pi](#print-server-on-a-raspberry-pi)).

The `Release` workflow (`.github/workflows/release.yml`) builds these files when a release is published. To rebuild
the files of an existing release, run the workflow by hand with the release tag.

## Requirements

- [mise](https://mise.jdx.dev), which installs the pinned Node, pnpm, Rust and Zig versions from `mise.toml`.
- macOS for the desktop app. The print server also runs on Linux (64-bit Raspberry Pi OS is tested).
- On Linux, the [Tauri system packages](https://v2.tauri.app/start/prerequisites/) to build the desktop crate.

## Getting started

```sh
mise install
pnpm install
pnpm test
```

## Shorthand commands (mise tasks)

| Command | Does |
|---|---|
| `mise run dev` | Desktop app in dev mode (`mise run dev:sim` for simulated plotters) |
| `mise run server` | Standalone print server (`mise run server:sim` to simulate; extra flags after `--`, e.g. `mise run server -- --bind 0.0.0.0`) |
| `mise run build:app` | Release macOS app → `target/release/bundle/macos/xpen.app` |
| `mise run install:app` | Builds the release macOS app and installs it to `/Applications/xpen.app` (quits a running xpen first) |
| `mise run build:pi` | Release print server for the Pi → `target/aarch64-unknown-linux-gnu/release/print-server` |
| `mise run install:pi` | Build the Pi server, copy it to the ssh host in `XPEN_PI` (for example `XPEN_PI=pi@raspberrypi.local`) and (re)start it as a systemd user service that starts at boot |
| `mise run build` | Both builds |
| `mise run bench:preview -- --label <name>` | Preview benchmark in the system WKWebView (macOS) → `target/bench/preview/results/<name>.json`; see [Preview benchmark](#preview-benchmark) |

`mise tasks` lists them.

## Packages

- `@xpen/vector`: geometry types and vector helpers (ellipse flattening, rendering targets).
- `@xpen/plot`: plot pipeline (`preparePlot`: clip, optimize, calibrate, encode HPGL, stats).
- `@xpen/api-client`: typed client and generated types for the print server API.
- `@xpen/ui`: design tokens and base React components for the desktop app.

Run all package tests with `mise exec -- pnpm test`. This includes the desktop end-to-end test
(`mise exec -- pnpm --filter @xpen/desktop test:e2e`), which builds `print-server` and drives the app against a
simulated plotter.

## Desktop app

```sh
mise exec -- pnpm --filter @xpen/desktop tauri dev
```

- On start the app attaches to a print server already listening on `http://127.0.0.1:7475`. If there is none, it embeds
  one in-process, using the same config file as the standalone server. Quitting the app stops an embedded server; while
  a job runs it asks first.
- Environment for the embedded server: `XPEN_SIMULATE=1` uses simulated plotters, and `XPEN_CONFIG=<path>` overrides
  the config file, e.g. `XPEN_SIMULATE=1 mise exec -- pnpm --filter @xpen/desktop tauri dev`.
- Browser dev (no Tauri): start a server, then the Vite dev server, and pass the server URL with `?server=`:

    ```sh
    mise exec -- cargo run -p print-server -- --simulate
    mise exec -- pnpm --filter @xpen/desktop dev
    # open http://localhost:1420/?server=http://127.0.0.1:7475
    ```

    Without `?server=` the browser build uses `http://127.0.0.1:7475`.

- At the plotter, run through [docs/hardware-session.md](docs/hardware-session.md).

## Studio

The Studio screen turns a tool's output into a plot. Pick a tool, adjust its parameters, check the true-scale preview, then press **Plot**.

- **Tools**: each tool's *Line art* mode draws its outlines as single-pen polylines.
    - *Grid*: generative shape grids; line art is the shape outlines.
    - *Swirly*: swirling concentric shapes; line art is the ring outlines.
    - *Squaddle*: ellipses along a wobbling path; line art is the ellipse outlines.
    - *Wordy*: text as shapes; line art is the letter outlines, or single-stroke Hershey lettering when **Line Font** is set to a Hershey font.
    - *Waves*: stacked rows of morphing waves; with **Fill** on, rows in front hide the rows behind.
    - *Knot*: a tube along a torus knot or 3D Lissajous curve; line art is its rings or lengthwise lines, with hidden lines removed.
    - *Displace*: horizontal lines pushed up (or down, negative **Amplitude**) by noise (smooth, ridged, billow or stepped; **Warp** swirls it), only inside soft noise areas (**Coverage**, **Area Scale**, **Softness**); with **Fill** on, lines in front hide the lines behind; with **Flat Lines** off, only the moved parts are drawn.
    - *Fabric*: a close-up of soft satin folds across the whole page; line art is dense rows that the deep folds hide.
    - *Orb*: a sphere drawn as vertical ellipse slices; after a threshold slice, the slices morph step by step into an amorphous form that grows, warps, leans, waves and pulls out in a set direction (negative **Spacing** folds the slices back over the sphere); see-through, or with hidden lines removed (**Fill**).
    - *Twist*: hundreds of flat copies of a clean shape (ellipse with its own width and height, polygon, star, squircle, heart) stacked up the page, each squashed as if seen at an angle (**Tilt**) and turned a bit more (**Twist**), so the stack reads as a twisted column; waves swell it (**Bulge**), swing it sideways (**Bend**) and ripple the outline (sine, zigzag, scallop). No noise. With **Fill**, the shapes in front hide the ones behind.
    - *Import*: an SVG or HPGL file you open.
- **Color mode params**: the **Color Space** select picks the space colors are mixed in. It affects only the *Color* preview, never the plotted line art.
- **Modes**: tools that support it offer *Color* (one layer per pen) or *Line art* (a single layer).
- **Color preview**: *Fabric* draws its color preview with WebGL2, so it can differ slightly from the export (edges by about half a device pixel, and where semi-transparent lines cross). Exports and plots always use the exact renderers.
- **Frame**: *Reachable* fits the artwork to the area the pen can reach on the calibrated paper; *Sheet* uses the whole sheet minus the margin. The sheet (A3–A7 or custom) and margin come from Settings, and the sheet must fit in the paper the plotter reports. For A5–A7, set the plotter to A4 and load the sheet like A4 (left edge under the holder bar, bottom edge on the marking).
- **Import formats**: SVG and HPGL (.hpgl, .plt, .hpg), each with `Fit to frame`, `Actual size` or a custom scale.
- **Layers for pen swaps**: each color or layer is plotted in turn; use the layer list to hide the ones you do not want, and change the pen between layers.
- **Plot confirm**: **Plot** prepares the job and shows pen-down distance, travel, time and size. Nothing moves until you press **Send to plotter**; progress then shows in the status bar.
- **Export**: **Save HPGL…** (after Plot, the exact HPGL that would be sent), **Save SVG…** (line art: true mm size, one Inkscape layer per pen; color: the color artwork), **Save PNG…** (whole sheet on white at 96–600 dpi; the **Resolution** select defaults to 300).
- **Presets**: save, apply and delete named parameter sets per tool; images and imported files are not part of a preset.

Needs a probed plotter with a calibration for its paper mode (see the Plotter screen).

### Preview benchmark

`mise run bench:preview -- --label <name>` builds a benchmark page (`apps/desktop/bench.html`) and runs it in the
system WKWebView, the engine of the macOS app (`scripts/bench/runner.swift`; it opens a window for about three
minutes). It measures:

- **Stages**, for every tool in a default and a dense variant: draft and full prepare, line art, clip, and the line-art
  and color draw on the 1800 x 2200 px preview canvas (main thread, fastest of 5-15 runs after a warm-up; the JSON also has the median).
- **Scenarios**, with the real Studio screen and its worker, for nine heavy cases in both modes: a 60-step slider drag
  (updates per second, latency, first frame, settle time) and a drag with a 400 ms pause (resume and settle time), each
  with the longest main-thread gap and the blocked time.

The result goes to `target/bench/preview/results/<name>.json` (with the git revision and a dirty flag) and is printed
as two tables. To compare two runs, pass the other run's name: `mise run bench:preview -- --label after --compare
before` shows the other value and the ratio next to each number (`node scripts/bench/report.mjs after --compare before`
prints it again without running). `--only <toolId>` runs one tool.

## Jobs

The Jobs screen shows the selected plotter's active job with live progress, the queue, and the last 100 finished jobs (the server's history limit). Cancelling a queued job takes effect at once; cancelling a running job asks first.

## Print server

```sh
mise exec -- cargo run -p print-server                 # real serial ports, 127.0.0.1:7475
mise exec -- cargo run -p print-server -- --simulate   # simulated plotters, no hardware
```

- Options: `--bind <ip>` (default `127.0.0.1`), `--port <u16>` (default `7475`), `--config <path>`, `--simulate`, `--log <filter>` (default `info`).
- `--bind 0.0.0.0` exposes the server on the LAN (e.g. a Raspberry Pi). There is **no authentication**, so only do this on a trusted network. Browser requests are accepted only from the xpen app and from pages on `localhost`; other web pages get `403`.
- Config lives in the platform config dir (`ProjectDirs("dev", "xpen", "xpen")`), file `print-server.toml`, seeded on first run (macOS: `~/Library/Application Support/dev.xpen.xpen/`).
- Main endpoints: `GET /api/health`, `/api/ports`, `/api/profiles`, `/api/plotters` (CRUD), `/api/plotters/{id}/status`, `/api/plotters/{id}/jobs` (GET, POST, `DELETE .../{job_id}`), `POST /api/plotters/{id}/control`.
- Live events (JSON text frames): `websocat ws://127.0.0.1:7475/api/events`. A client that falls too far behind is disconnected (the stream cannot silently skip events); reconnect and refetch state via REST (`GET /api/plotters`, `.../status`, `.../jobs`).
- **Hardware notes**
  - Close Inkscape (and anything else holding the serial port) first: the port is opened exclusively.
  - The seeded instance uses the macOS port `/dev/cu.usbserial-A22JE3ZT`. Change it with, for example:
    `curl -X PUT http://127.0.0.1:7475/api/plotters/spl450 -H 'content-type: application/json' -d '{"id":"spl450","name":"SPL-450+","profile":"sekonic-spl450","connection":{"kind":"serial","port":"/dev/cu.usbserial-XXXX","baud":null},"defaultSpeed":null,"pens":[],"calibrations":[]}'`
    (`GET /api/ports` lists the available ports).
  - `DELETE .../jobs/{job_id}` on a running job returns it still `sending`/`drawing`: the plotter is aborted asynchronously, so watch for state `cancelled` (via `GET .../jobs` or the event stream).
  - Use `--log debug` for diagnostics (adds per-request HTTP tracing); `--log info` logs port open/close and job start/drawing/finish.
- Ctrl-C shuts down gracefully: running jobs are cancelled and plotters aborted.

## Print server on a Raspberry Pi

Quick way: `mise run install:pi` builds the server, copies it to `~/.local/bin/print-server` on the ssh host in `XPEN_PI` (for example `XPEN_PI=pi@raspberrypi.local mise run install:pi`; put it in an untracked `mise.local.toml` `[env]` to keep it), writes the user unit `~/.config/systemd/user/print-server.service` (`--bind 0.0.0.0`), turns on lingering so it starts at boot without a login, and restarts it. Logs: `ssh $XPEN_PI journalctl _SYSTEMD_USER_UNIT=print-server.service -f`. The user must be in the `dialout` group. The manual steps:

1. Download `print-server-<tag>-linux-arm64.tar.gz` from a release and unpack it, or build for the Pi (64-bit, from any machine): `mise run build:pi` produces `target/aarch64-unknown-linux-gnu/release/print-server`. Alternatively run `cargo build --release -p print-server` on the Pi itself.
2. Copy it over (`scp target/aarch64-unknown-linux-gnu/release/print-server pi@raspberrypi:`) and add the user to the `dialout` group so it can open `/dev/ttyUSB*`: `sudo usermod -aG dialout pi` (log in again afterwards).
3. Run `./print-server --bind 0.0.0.0`.
4. **No authentication**: when bound to a non-loopback address the server logs a warning, because anyone on the network can use the plotter. Only do this on a trusted LAN.
5. Example systemd unit (`/etc/systemd/system/print-server.service`; packaging is out of scope). The server stops cleanly on SIGTERM:

   ```ini
   [Unit]
   Description=xpen print server
   After=network.target

   [Service]
   User=pi
   ExecStart=/home/pi/print-server --bind 0.0.0.0
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

6. In the app, open Plotter → Print server, enter the Pi's address (for example `raspberrypi.local`), and press Connect.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Bundled fonts and color profiles have their own licenses: see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
