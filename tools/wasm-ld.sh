#!/bin/sh
# `ui` stores colours as half floats, which WebAssembly can't convert by itself. Blood ships the
# two conversions, but link-time optimisation drops them before it needs them: keep them. What is
# still undefined is `host_*`, which the page's JavaScript gives.
exec "$WASM_LD_REAL" "$@" -u __truncsfhf2 -u __extendhfsf2 --allow-undefined
