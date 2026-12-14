# Security

## Reporting a problem

Please report security problems privately through GitHub: on the repository's **Security** tab, click
**Report a vulnerability**. Do not open a public issue for them.

## Design limits

- The print server has **no authentication**. By default it listens only on `127.0.0.1`. With `--bind 0.0.0.0` (for
  example on a Raspberry Pi) anyone on the network can send jobs and move the pen, so only do this on a trusted
  network.
- Browser requests are accepted only from the xpen app (`tauri://localhost`, `http(s)://tauri.localhost`) and from
  pages on `localhost`, `127.0.0.1` or `[::1]`. Requests from other web pages are refused with `403`, so a website
  cannot drive your plotter. Clients that send no `Origin` header (for example `curl`) are accepted.
