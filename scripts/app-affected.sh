#!/bin/sh
# Reads changed file paths on stdin, one per line, and prints whether the browser and Backend tests are needed
# (#879): "false" only when every path is documentation or a unit test, which neither the app, its builds nor those
# tests read. Anything else, or an empty list, is "true". CI uses it for pull requests; main always runs everything.
n=0
while IFS= read -r f || [ -n "$f" ]; do
  [ -n "$f" ] || continue
  n=$((n + 1))
  case "$f" in
    docs/*.md | tests/logic/*.ts) ;;
    */*) echo true; exit 0 ;;
    *.md) ;;
    *) echo true; exit 0 ;;
  esac
done
[ "$n" -gt 0 ] && echo false || echo true
