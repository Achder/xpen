- `extract-hershey.mjs` copies the Hershey fonts Wordy and Text use out of the MIT-licensed
  [hersheytext](https://www.npmjs.com/package/hersheytext) package into `src/wordy/hershey.json`. The package is not a
  dependency, because it is no longer maintained and needs old packages with known security problems. Download it
  without its dependencies, then run the script from the repo root:

  ```sh
  dir=$(mktemp -d)
  npm pack hersheytext@2.0.0 --pack-destination "$dir"
  tar -xzf "$dir/hersheytext-2.0.0.tgz" -C "$dir"
  node packages/tools/scripts/extract-hershey.mjs "$dir/package/hersheytext.json"
  ```
