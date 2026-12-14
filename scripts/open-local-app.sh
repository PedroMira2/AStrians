#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_DIR="$ROOT_DIR/apps/desktop"
UNPACKED_BIN="$APP_DIR/dist-installer/linux-unpacked/astrians-nexus"
APPIMAGE_BIN="$ROOT_DIR/Instaladores/Linux/AStrians-Nexus-0.1.0-mvp-x86_64.AppImage"

unset ELECTRON_RUN_AS_NODE

needs_no_sandbox() {
  local bin_dir="$1"
  local helper="$bin_dir/chrome-sandbox"
  if [[ ! -f "$helper" ]]; then
    return 0
  fi
  local owner mode
  owner="$(stat -c '%u' "$helper" 2>/dev/null || echo 1)"
  mode="$(stat -c '%a' "$helper" 2>/dev/null || echo 0)"
  if [[ "$owner" != "0" || "$mode" != "4755" ]]; then
    return 0
  fi
  if command -v findmnt >/dev/null 2>&1; then
    local opts
    opts="$(findmnt -no OPTIONS -T "$helper" 2>/dev/null || true)"
    if [[ ",$opts," == *",nosuid,"* ]]; then
      return 0
    fi
  fi
  return 1
}

EXTRA_ARGS=()

if [[ "${1:-}" == "--check-only" ]]; then
  if [[ -x "$UNPACKED_BIN" ]]; then
    echo "MODE=linux-unpacked BIN=$UNPACKED_BIN"
    exit 0
  elif [[ -x "$APPIMAGE_BIN" ]]; then
    echo "MODE=appimage BIN=$APPIMAGE_BIN"
    exit 0
  else
    echo "ERROR=Nenhum executavel portatil encontrado. Corra 'npm run dist:linux' primeiro." >&2
    exit 1
  fi
fi

# 1. Preferencia: binario empacotado linux-unpacked (arranque instantaneo, sem servidor Vite e sem instalacao)
if [[ -x "$UNPACKED_BIN" ]]; then
  if needs_no_sandbox "$(dirname "$UNPACKED_BIN")"; then
    EXTRA_ARGS+=(--no-sandbox)
  fi
  exec "$UNPACKED_BIN" "${EXTRA_ARGS[@]}" "$@"
fi

# 2. Fallback: AppImage portatil (sem instalar)
if [[ -x "$APPIMAGE_BIN" ]]; then
  if ! ldconfig -p 2>/dev/null | grep -q 'libfuse\.so\.2'; then
    export APPIMAGE_EXTRACT_AND_RUN=1
  fi
  exec "$APPIMAGE_BIN" --no-sandbox "$@"
fi

MSG="Visualizador local nao encontrado. Execute 'npm run dist:linux' na pasta do projeto."
if command -v zenity >/dev/null 2>&1; then
  zenity --error --title="AStrians Nexus — Visualizador Local" --text="$MSG" || true
elif command -v kdialog >/dev/null 2>&1; then
  kdialog --error "$MSG" --title "AStrians Nexus — Visualizador Local" || true
else
  echo "$MSG" >&2
fi
exit 1
