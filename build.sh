#!/bin/sh
# Build web/canvas.wasm. Needs Blood 0.0.19 and what tools/llvm.sh says.
set -e
cd "$(dirname "$0")"
. tools/llvm.sh
export BLOOD_WASM_LD="$PWD/tools/wasm-ld.sh"
blood pkg lock >/dev/null
exec blood build page --cdylib --target wasm32-unknown-unknown -o web/canvas.wasm "$@"
