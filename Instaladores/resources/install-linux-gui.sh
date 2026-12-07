#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALLERS_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_VERSION="0.1.0-mvp"
APP_NAME="AStrians Nexus"
APPIMAGE_SRC="$INSTALLERS_ROOT/Linux/AStrians-Nexus-${APP_VERSION}-x86_64.AppImage"
ICON_SRC="$SCRIPT_DIR/icon.png"

CHECK_ONLY=0
if [[ "${1:-}" == "--check-only" ]]; then
  CHECK_ONLY=1
fi

# --- 1. Deteção automática de sistema e compatibilidade ---
DISTRO_NAME="Linux Desconhecido"
DISTRO_ID="linux"
DISTRO_VERSION=""
if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  source /etc/os-release
  DISTRO_NAME="${PRETTY_NAME:-${NAME:-Linux}}"
  DISTRO_ID="${ID:-linux}"
  DISTRO_VERSION="${VERSION_ID:-}"
fi

ARCH="$(uname -m)"
KERNEL="$(uname -r)"
DISPLAY_SERVER="${XDG_SESSION_TYPE:-}"
if [[ -z "$DISPLAY_SERVER" ]]; then
  if [[ -n "${WAYLAND_DISPLAY:-}" ]]; then
    DISPLAY_SERVER="wayland"
  elif [[ -n "${DISPLAY:-}" ]]; then
    DISPLAY_SERVER="x11"
  else
    DISPLAY_SERVER="desconhecido"
  fi
fi

RAM_KB=$(awk '/MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || echo "0")
RAM_GB=$(awk -v kb="$RAM_KB" 'BEGIN { printf "%.1f", kb / 1048576 }')
FREE_MB=$(df -Pm "$HOME" 2>/dev/null | awk 'NR==2 {print $4}' || echo "0")

HAS_FUSE2=0
if ldconfig -p 2>/dev/null | grep -q 'libfuse\.so\.2' || [[ -e /lib/x86_64-linux-gnu/libfuse.so.2 ]] || [[ -e /usr/lib64/libfuse.so.2 ]]; then
  HAS_FUSE2=1
fi

EXEC_MODE="AppImage Nativo (FUSE2 detetado)"
ENV_PREFIX=""
if [[ "$HAS_FUSE2" -eq 0 ]]; then
  EXEC_MODE="Modo Universal Automático (--appimage-extract-and-run, compatível sem FUSE2)"
  ENV_PREFIX="env APPIMAGE_EXTRACT_AND_RUN=1 "
fi

COMPAT_OK=1
COMPAT_ISSUES=""
if [[ "$ARCH" != "x86_64" && "$ARCH" != "amd64" ]]; then
  COMPAT_OK=0
  COMPAT_ISSUES="${COMPAT_ISSUES}• Arquitetura $ARCH não suportada (requer x86_64 / 64 bits).\n"
fi
if [[ "${FREE_MB:-0}" -lt 300 ]]; then
  COMPAT_OK=0
  COMPAT_ISSUES="${COMPAT_ISSUES}• Espaço livre insuficiente em $HOME (${FREE_MB} MB disponíveis; mínimo recomendado: 300 MB).\n"
fi
if [[ ! -f "$APPIMAGE_SRC" ]]; then
  COMPAT_OK=0
  COMPAT_ISSUES="${COMPAT_ISSUES}• Pacote não encontrado em: $APPIMAGE_SRC\n"
fi

REPORT_TEXT="Sistema Operativo: $DISTRO_NAME
Arquitetura: $ARCH  |  Kernel: $KERNEL
Servidor Gráfico: $DISPLAY_SERVER
Memória RAM: ${RAM_GB} GB  |  Espaço Livre: ${FREE_MB} MB
Execução AppImage: $EXEC_MODE"

if [[ "$CHECK_ONLY" -eq 1 ]]; then
  echo "=== Verificação Automática de Compatibilidade (Linux) ==="
  echo "$REPORT_TEXT"
  echo "DISTRO_ID=$DISTRO_ID DISTRO_VERSION=$DISTRO_VERSION HAS_FUSE2=$HAS_FUSE2 COMPAT_OK=$COMPAT_OK"
  if [[ "$COMPAT_OK" -eq 0 ]]; then
    printf "%b" "$COMPAT_ISSUES"
    exit 1
  fi
  exit 0
fi

# --- 2. Helpers de GUI (zenity preferencial, kdialog fallback) ---
UI_TOOL=""
if command -v zenity >/dev/null 2>&1; then
  UI_TOOL="zenity"
elif command -v kdialog >/dev/null 2>&1; then
  UI_TOOL="kdialog"
fi

if [[ -z "$UI_TOOL" ]]; then
  # Último recurso: tenta notificar ou sair com erro amigável
  echo "Erro: Nenhuma interface gráfica GTK/Qt (zenity/kdialog) disponível." >&2
  exit 1
fi

gui_error() {
  local title="$1"
  local msg="$2"
  if [[ "$UI_TOOL" == "zenity" ]]; then
    zenity --error --width=480 --title="$title" --text="$msg" || true
  else
    kdialog --error "$msg" --title "$title" || true
  fi
}

if [[ "$COMPAT_OK" -eq 0 ]]; then
  gui_error "Incompatibilidade Detetada — $APP_NAME" "Não foi possível continuar a instalação:\n\n$(printf '%b' "$COMPAT_ISSUES")"
  exit 1
fi

# --- 3. Ecrã de Boas-Vindas & Relatório de Compatibilidade ---
if [[ "$UI_TOOL" == "zenity" ]]; then
  zenity --question \
    --width=540 \
    --title="Instalador AStrians Nexus ($APP_VERSION)" \
    --ok-label="Continuar Instalação" \
    --cancel-label="Cancelar" \
    --text="<b>Bem-vindo ao Instalador do $APP_NAME</b>\n\nO sistema foi analisado automaticamente e está <b>100% compatível</b>:\n\n<tt>$REPORT_TEXT</tt>\n\nDeseja instalar o $APP_NAME neste computador?" || exit 0

  CHOICES=$(zenity --list --checklist \
    --width=520 --height=260 \
    --title="Opções de Instalação — $APP_NAME" \
    --text="Selecione onde pretende criar os atalhos da aplicação:" \
    --column="Ativo" --column="Opção" \
    TRUE "Criar atalho no Menu de Aplicações" \
    TRUE "Criar atalho no Ambiente de Trabalho" \
    TRUE "Instalar desinstalador gráfico na pasta da aplicação" || exit 0)
else
  kdialog --yesno "Sistema compatível:\n\n$REPORT_TEXT\n\nInstalar $APP_NAME?" --title "Instalador $APP_NAME" || exit 0
  CHOICES="Criar atalho no Menu de Aplicações|Criar atalho no Ambiente de Trabalho|Instalar desinstalador gráfico na pasta da aplicação"
fi

# --- 4. Instalação ---
INSTALL_DIR="$HOME/.local/share/AStriansNexus"
APPS_DIR="$HOME/.local/share/applications"
ICONS_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
TARGET_APPIMAGE="$INSTALL_DIR/AStrians-Nexus.AppImage"
TARGET_ICON="$ICONS_DIR/astrians-nexus.png"
LOCAL_ICON="$INSTALL_DIR/icon.png"
DESKTOP_TARGET="$APPS_DIR/astrians-nexus.desktop"

do_install() {
  echo "10"
  echo "# A preparar diretórios de instalação..."
  mkdir -p "$INSTALL_DIR" "$APPS_DIR" "$ICONS_DIR"

  echo "35"
  echo "# A copiar AStrians Nexus ($APP_VERSION)..."
  cp -f "$APPIMAGE_SRC" "$TARGET_APPIMAGE"
  chmod +x "$TARGET_APPIMAGE"

  echo "65"
  echo "# A instalar ícone oficial e configurar arranque..."
  if [[ -f "$ICON_SRC" ]]; then
    cp -f "$ICON_SRC" "$TARGET_ICON"
    cp -f "$ICON_SRC" "$LOCAL_ICON"
  fi

  local exec_cmd="${ENV_PREFIX}\"$TARGET_APPIMAGE\" %U"
  if [[ "$CHOICES" == *"Menu de Aplicações"* ]] || [[ -z "$CHOICES" ]]; then
    cat > "$DESKTOP_TARGET" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=AStrians Nexus
GenericName=Plataforma Desktop Modular
Comment=Segurança, Manutenção, Cloud Host, RE Studio, Voz e IA
Exec=$exec_cmd
Icon=$TARGET_ICON
Terminal=false
StartupWMClass=AStrians Nexus
Categories=Utility;Development;Security;
EOF
    chmod +x "$DESKTOP_TARGET"
  fi

  echo "80"
  echo "# A criar atalhos selecionados..."
  if [[ "$CHOICES" == *"Ambiente de Trabalho"* ]]; then
    local desktop_dir=""
    desktop_dir="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
    if [[ -d "$desktop_dir" ]]; then
      cp -f "$DESKTOP_TARGET" "$desktop_dir/AStrians-Nexus.desktop" 2>/dev/null || true
      chmod +x "$desktop_dir/AStrians-Nexus.desktop" 2>/dev/null || true
      gio set "$desktop_dir/AStrians-Nexus.desktop" metadata::trusted true 2>/dev/null || true
    fi
  fi

  if [[ "$CHOICES" == *"desinstalador"* ]]; then
    cat > "$INSTALL_DIR/uninstall-gui.sh" <<'UEOF'
#!/usr/bin/env bash
set -euo pipefail
if command -v zenity >/dev/null 2>&1; then
  zenity --question --width=440 --title="Desinstalar AStrians Nexus" --text="Pretende remover o AStrians Nexus e os seus atalhos deste computador?" || exit 0
fi
rm -f "$HOME/.local/share/applications/astrians-nexus.desktop"
rm -f "$HOME/.local/share/icons/hicolor/256x256/apps/astrians-nexus.png"
DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
rm -f "$DESKTOP_DIR/AStrians-Nexus.desktop"
rm -rf "$HOME/.local/share/AStriansNexus"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
if command -v zenity >/dev/null 2>&1; then
  zenity --info --width=380 --title="AStrians Nexus" --text="AStrians Nexus foi desinstalado com sucesso." || true
fi
UEOF
    chmod +x "$INSTALL_DIR/uninstall-gui.sh"
    cat > "$INSTALL_DIR/Desinstalar-AStrians-Nexus.desktop" <<DEOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Desinstalar AStrians Nexus
Exec="$INSTALL_DIR/uninstall-gui.sh"
Icon=user-trash
Terminal=false
Categories=Utility;
DEOF
    chmod +x "$INSTALL_DIR/Desinstalar-AStrians-Nexus.desktop"
  fi

  echo "95"
  echo "# A atualizar base de aplicações do sistema..."
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" 2>/dev/null || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true

  echo "100"
  echo "# Instalação concluída!"
}

if [[ "$UI_TOOL" == "zenity" ]]; then
  do_install | zenity --progress \
    --width=480 \
    --title="A instalar $APP_NAME..." \
    --text="A iniciar instalação..." \
    --percentage=0 \
    --auto-close \
    --no-cancel || exit 1

  if zenity --question \
    --width=480 \
    --title="Instalação Concluída — $APP_NAME" \
    --ok-label="Abrir AStrians Nexus Agora" \
    --cancel-label="Concluir" \
    --text="<b>$APP_NAME ($APP_VERSION) instalado com sucesso!</b>\n\nPasta da aplicação:\n<tt>$INSTALL_DIR</tt>\n\nJá pode encontrá-lo no Menu de Aplicações." ; then
    if [[ "$HAS_FUSE2" -eq 0 ]]; then
      APPIMAGE_EXTRACT_AND_RUN=1 nohup "$TARGET_APPIMAGE" >/dev/null 2>&1 &
    else
      nohup "$TARGET_APPIMAGE" >/dev/null 2>&1 &
    fi
  fi
else
  do_install >/dev/null
  kdialog --msgbox "$APP_NAME instalado com sucesso em $INSTALL_DIR!" --title "Instalação Concluída" || true
fi
