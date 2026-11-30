#!/bin/sh
set -eu

# Arch's public code script is a CLI shim. The embedder needs the desktop process's PID.
exec "${T3_CODE_OSS_ELECTRON:-/usr/lib/electron42/electron}" \
  "${T3_CODE_OSS_ENTRY:-/usr/lib/code/code.mjs}" "$@"
