#!/usr/bin/env bash
# Wrapper so the runner can call the TypeScript scorer like every other grader (Node 22.18+ runs .ts directly).
exec node "$(cd "$(dirname "$0")" && pwd)/review-score.ts" "$@"
