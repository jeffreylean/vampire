#!/bin/sh
# Build the bench to WebAssembly in a workspace of its own and time it in Node. Needs what
# ../../../build.sh does; the work goes to $BENCH_DIR or a temporary folder.
set -e
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../../../tools/llvm.sh"
export BLOOD_WASM_LD="$WASM_LD_REAL"
dir=${BENCH_DIR:-$(mktemp -d)}
mkdir -p "$dir/pixel" "$dir/bench"
echo 'Workspace { members: ["pixel", "bench"] }' >"$dir/workspace.blood"
cp -R "$here/../package.blood" "$here/../src" "$dir/pixel/"
cp -R "$here/package.blood" "$here/src" "$dir/bench/"
cd "$dir"
blood pkg lock >/dev/null
blood build bench --cdylib --target wasm32-unknown-unknown -o bench.wasm "$@" >/dev/null
node "$here/time.mjs" "$dir/bench.wasm" "$here/../../../web"
