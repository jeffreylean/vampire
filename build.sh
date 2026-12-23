#!/bin/sh
# Build web/canvas.wasm. Needs Blood 0.0.19 and LLVM 19 or newer (clang and wasm-ld):
#   apt-get install clang-20 lld-20
set -e
cd "$(dirname "$0")"
v=${LLVM_VERSION:-20}
export BLOOD_CC="${BLOOD_CC:-$(command -v clang-$v)}"
export WASM_LD_REAL="${WASM_LD_REAL:-$(command -v wasm-ld-$v)}"
export BLOOD_WASM_LD="$PWD/tools/wasm-ld.sh"
blood pkg lock >/dev/null
exec blood build vampire --cdylib --target wasm32-unknown-unknown -o web/canvas.wasm "$@"
