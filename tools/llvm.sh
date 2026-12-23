# To be read in by the scripts that build WebAssembly: finds LLVM's clang and wasm-ld and exports them
# as BLOOD_CC and WASM_LD_REAL, unless they are set. Needs version 19 or newer:
#   apt-get install clang-20 lld-20   or   brew install llvm@20 lld@20
v=${LLVM_VERSION:-20}
# Apple's own clang can't make WebAssembly, so on a Mac use Homebrew's.
brew=$(brew --prefix 2>/dev/null || true)
export BLOOD_CC="${BLOOD_CC:-$(command -v clang-$v || echo "$brew/opt/llvm@$v/bin/clang")}"
export WASM_LD_REAL="${WASM_LD_REAL:-$(command -v wasm-ld-$v || echo "$brew/opt/lld@$v/bin/wasm-ld")}"
