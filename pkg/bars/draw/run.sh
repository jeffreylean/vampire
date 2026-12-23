#!/bin/sh
# Build the drawing tool in a workspace of its own and leave it at $1.
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
dir=${DRAW_DIR:-$(mktemp -d)}
mkdir -p "$dir"
echo 'Workspace { members: ["pixel", "board", "look", "desk", "bars", "draw"] }' >"$dir/workspace.blood"
for p in pixel board look desk bars; do
  mkdir -p "$dir/$p"
  rsync -a --delete --include=/package.blood --include=/src/*** --exclude='*' "$here/../../$p/" "$dir/$p/"
done
mkdir -p "$dir/draw"
rsync -a --delete "$here/package.blood" "$here/src" "$dir/draw/"
cd "$dir"
blood pkg lock </dev/null >/dev/null
blood build draw.main -o "$out" </dev/null
