#!/bin/sh
# Builds the galaxy for the browser: crates/cosmos -> kit/galaxy.wasm
set -eu
cd "$(dirname "$0")/.."
cargo build --locked --release --target wasm32v1-none -p browser
cp target/wasm32v1-none/release/browser.wasm kit/galaxy.wasm
wc -c kit/galaxy.wasm
