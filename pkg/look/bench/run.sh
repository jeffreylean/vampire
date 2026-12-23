#!/bin/sh
# Build the bench to WebAssembly in a workspace of its own and time it in Node. Needs what
# ../../../build.sh does; the work goes to $BENCH_DIR or a temporary folder.
set -e
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../../../tools/llvm.sh"
export BLOOD_WASM_LD="$WASM_LD_REAL"
dir=${BENCH_DIR:-$(mktemp -d)}
for p in pixel board look; do
  rm -rf "$dir/$p"
  mkdir -p "$dir/$p"
  cp -R "$here/../../$p/package.blood" "$here/../../$p/src" "$dir/$p/"
done
rm -rf "$dir/bench"
mkdir -p "$dir/bench"
cp -R "$here/package.blood" "$here/src" "$dir/bench/"
echo 'Workspace { members: ["pixel", "board", "look", "bench"] }' >"$dir/workspace.blood"
cd "$dir"
blood pkg lock </dev/null >/dev/null
blood build bench --cdylib --target wasm32-unknown-unknown -o bench.wasm "$@" </dev/null >/dev/null
node "$here/time.mjs" "$dir/bench.wasm" "$here/../../../web"
