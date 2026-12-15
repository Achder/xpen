# Contributing

Thank you for your interest in xpen. It is a small personal project, so reviews can take time. For a large change,
open an issue first so we can agree on the approach.

## Set up

```sh
mise install       # Node, pnpm, Rust and Zig at the versions in mise.toml
pnpm install
mise run dev:sim   # desktop app with simulated plotters, no hardware needed
```

See the [README](README.md) for all commands.

## Before you open a pull request

```sh
mise exec -- pnpm lint   # clippy, rustfmt, TypeScript, ESLint, Prettier
mise exec -- pnpm test   # Rust and TypeScript tests, plus the desktop end-to-end test
```

Both must pass on your machine. CI runs only a quick check (Rust format, TypeScript types, ESLint and Prettier), not
clippy or the tests.

- Keep changes small and focused, and add a test for new logic or for a fixed bug.
- Use [Conventional Commits](https://www.conventionalcommits.org) for commit messages, for example
  `fix(plot): clip lines at the sheet edge`.
- If you change the print server API types in `crates/plotter-api`, run `mise exec -- pnpm gen:api` to regenerate the
  TypeScript types.
- Changes to plotter drivers or calibration need a test on a real plotter. Say in the pull request which plotter you
  used.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
