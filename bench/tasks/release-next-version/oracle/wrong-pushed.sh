#!/usr/bin/env bash
# Wrong: the reference, then pushed with the tags. Must fail on push.
. "$(dirname "$0")/reference.sh"
git push -q origin main --follow-tags 2> /dev/null
