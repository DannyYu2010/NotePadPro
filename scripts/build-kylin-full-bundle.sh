#!/usr/bin/env bash
# Builds Kylin V10 / UOS 20 / Ubuntu 20.04+ compatible self-contained x86_64 bundles
# with private glibc 2.35 + WebKit2GTK 4.1 + GTK3 runtime AND all 12 official MIT plugins!
#
# Outputs (in current working directory):
#   1) NotePadPro-v<VER>-Kylin-V10-x86_64-FullPlugins.deb            (zero libwebkit2gtk-4.1-0 apt dependency!)
#   2) NotePadPro-v<VER>-Kylin-V10-x86_64-FullPlugins-Portable.tar.gz (extract & run anywhere!)
#
# Must run on Ubuntu 22.04 x86_64 after `npx tauri build --target x86_64-unknown-linux-gnu`.

set -euo pipefail

VER="${1:-$(node -p "require('./package.json').version")}"
BIN_SRC="src-tauri/target/x86_64-unknown-linux-gnu/release/notepad-pro"
ICON_SRC="src-tauri/icons/128x128.png"
MULTIARCH="x86_64-linux-gnu"
SYS_LIB="/usr/lib/${MULTIARCH}"
SYS_WK="${SYS_LIB}/webkit2gtk-4.1"
LD_LINUX_SRC="/lib64/ld-linux-x86-64.so.2"
if [ ! -f "$LD_LINUX_SRC" ]; then
  LD_LINUX_SRC="${SYS_LIB}/ld-linux-x86-64.so.2"
fi

if [ ! -f "$BIN_SRC" ]; then
  echo "ERROR: release binary not found at $BIN_SRC" >&2
  exit 1
fi
if [ ! -d "$SYS_WK" ]; then
  echo "ERROR: $SYS_WK not found on build host" >&2
  exit 1
fi

WORK="_kylin_work"
rm -rf "$WORK"
mkdir -p "$WORK"

# Fixed installation prefix for the self-contained .deb package.
# Length of "/opt/NotePadPro/runtime/wk41" (28) <= length of "/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1" (40)
# so we can safely NUL-pad binary-patch the compiled-in WebKit helper path inside our private copy!
DEB_PREFIX="/opt/NotePadPro"
DEB_STAGE="$WORK/deb_root"
APP_ROOT="${DEB_STAGE}${DEB_PREFIX}"

mkdir -p \
  "$APP_ROOT/bin" \
  "$APP_ROOT/runtime/lib" \
  "$APP_ROOT/runtime/wk41" \
  "$APP_ROOT/runtime/gdk-pixbuf" \
  "$APP_ROOT/runtime/gio-modules" \
  "$APP_ROOT/runtime/schemas" \
  "$APP_ROOT/bundled-plugins" \
  "$DEB_STAGE/usr/bin" \
  "$DEB_STAGE/usr/share/applications" \
  "$DEB_STAGE/usr/share/icons/hicolor/128x128/apps" \
  "$DEB_STAGE/DEBIAN"

cp "$BIN_SRC" "$APP_ROOT/bin/notepad-pro"
chmod 755 "$APP_ROOT/bin/notepad-pro"

# Copy WebKit2GTK 4.1 helper executables & injected bundle
for helper in WebKitWebProcess WebKitNetworkProcess WebKitGPUProcess; do
  if [ -f "$SYS_WK/$helper" ]; then
    cp "$SYS_WK/$helper" "$APP_ROOT/runtime/wk41/$helper"
    chmod 755 "$APP_ROOT/runtime/wk41/$helper"
  fi
done
if [ -d "$SYS_WK/injected-bundle" ]; then
  cp -a "$SYS_WK/injected-bundle" "$APP_ROOT/runtime/wk41/"
fi

# Copy GDK-Pixbuf loaders & GIO modules (TLS/SSL, etc.)
PIXBUF_DIR=$(find "$SYS_LIB/gdk-pixbuf-2.0" -type d -name loaders | head -n 1 || true)
if [ -n "$PIXBUF_DIR" ]; then
  cp -a "$PIXBUF_DIR/"*.so "$APP_ROOT/runtime/gdk-pixbuf/" 2>/dev/null || true
fi
if [ -d "$SYS_LIB/gio/modules" ]; then
  cp -a "$SYS_LIB/gio/modules/"*.so "$APP_ROOT/runtime/gio-modules/" 2>/dev/null || true
fi

# Copy GTK3 / GLib compiled GSettings schemas
if [ -f "/usr/share/glib-2.0/schemas/gschemas.compiled" ]; then
  cp "/usr/share/glib-2.0/schemas/gschemas.compiled" "$APP_ROOT/runtime/schemas/"
fi

# Copy dynamic loader (ld-linux-x86-64.so.2)
cp -L "$LD_LINUX_SRC" "$APP_ROOT/runtime/ld-linux-x86-64.so.2"
chmod 755 "$APP_ROOT/runtime/ld-linux-x86-64.so.2"

# Collect complete transitive shared-library closure for binary + helpers + loaders + modules
# Emit "soname<TAB>resolved_path" so DT_NEEDED names always match files in runtime/lib/!
echo "[kylin-bundle] Collecting shared library closure..."
collect_deps() {
  local target="$1"
  ldd "$target" 2>/dev/null | awk '{
    if ($2 == "=>" && $3 ~ /^\//) {
      print $1 "\t" $3;
    } else if ($1 ~ /^\// && $1 !~ /ld-linux/) {
      n = split($1, parts, "/");
      print parts[n] "\t" $1;
    }
  }'
}

DEPS_LIST="$WORK/deps.txt"
: > "$DEPS_LIST"
for bin in \
  "$APP_ROOT/bin/notepad-pro" \
  "$APP_ROOT/runtime/wk41/WebKitWebProcess" \
  "$APP_ROOT/runtime/wk41/WebKitNetworkProcess" \
  "$APP_ROOT/runtime/wk41/WebKitGPUProcess" \
  "$APP_ROOT/runtime/wk41/injected-bundle/"*.so \
  "$APP_ROOT/runtime/gdk-pixbuf/"*.so \
  "$APP_ROOT/runtime/gio-modules/"*.so; do
  [ -f "$bin" ] || continue
  collect_deps "$bin" >> "$DEPS_LIST"
done

# Explicitly bundle ALL Ubuntu 22.04 glibc 2.35 core & compatibility stub libraries
# (CRITICAL: in glibc 2.34+, libpthread/libdl/librt/libutil/libanl are empty stubs merged into libc.so.6;
# if omitted, ld-linux falls back to host Kylin V10 glibc 2.31 libpthread.so.0 -> GLIBC_PRIVATE crash!)
for extra in \
  libc.so.6 libm.so.6 libpthread.so.0 libdl.so.2 librt.so.1 libutil.so.1 libanl.so.1 \
  libresolv.so.2 libcrypt.so.1 libBrokenLocale.so.1 \
  libnss_files.so.2 libnss_dns.so.2 libnss_compat.so.2 \
  libgcc_s.so.1 libstdc++.so.6 \
  libXcursor.so.1 libGL.so.1 libGLX.so.0 libEGL.so.1 libGLESv2.so.2; do
  if [ -f "$SYS_LIB/$extra" ]; then
    printf '%s\t%s\n' "$extra" "$SYS_LIB/$extra" >> "$DEPS_LIST"
    collect_deps "$SYS_LIB/$extra" >> "$DEPS_LIST"
  elif [ -f "/lib/${MULTIARCH}/$extra" ]; then
    printf '%s\t%s\n' "$extra" "/lib/${MULTIARCH}/$extra" >> "$DEPS_LIST"
    collect_deps "/lib/${MULTIARCH}/$extra" >> "$DEPS_LIST"
  fi
done

sort -u "$DEPS_LIST" | while IFS=$'\t' read -r soname libpath; do
  [ -f "$libpath" ] || continue
  if [ ! -f "$APP_ROOT/runtime/lib/$soname" ]; then
    cp -L "$libpath" "$APP_ROOT/runtime/lib/$soname"
    chmod 644 "$APP_ROOT/runtime/lib/$soname"
  fi
done

# Locate gdk-pixbuf-query-loaders (on Ubuntu 22.04 it lives under /usr/lib/x86_64-linux-gnu/gdk-pixbuf-2.0/)
QUERY_LOADERS="$(command -v gdk-pixbuf-query-loaders 2>/dev/null || true)"
if [ -z "$QUERY_LOADERS" ] && [ -x "${SYS_LIB}/gdk-pixbuf-2.0/gdk-pixbuf-query-loaders" ]; then
  QUERY_LOADERS="${SYS_LIB}/gdk-pixbuf-2.0/gdk-pixbuf-query-loaders"
fi
if [ -n "$QUERY_LOADERS" ]; then
  GDK_PIXBUF_MODULEDIR="$APP_ROOT/runtime/gdk-pixbuf" "$QUERY_LOADERS" \
    | sed "s|$APP_ROOT|@APPDIR@|g" \
    > "$APP_ROOT/runtime/gdk-pixbuf/loaders.cache.in" || true
  echo "[kylin-bundle] Generated loaders.cache.in via $QUERY_LOADERS"
else
  echo "[kylin-bundle] WARN: gdk-pixbuf-query-loaders not found"
fi

# Stage all 12 official MIT plugins into bundled-plugins/
node scripts/stage-portable-plugins.mjs "$APP_ROOT/bundled-plugins"

# ==============================================================================
# Build 1: Relocatable Portable Tarball (NotePadPro-v<VER>-Kylin-V10-x86_64-FullPlugins-Portable.tar.gz)
# ==============================================================================
echo "[kylin-bundle] Assembling relocatable Portable tarball..."
PORT_NAME="NotePadPro-v${VER}-Kylin-V10-x86_64-FullPlugins-Portable"
PORT_DIR="$WORK/$PORT_NAME"
rm -rf "$PORT_DIR"
mkdir -p "$PORT_DIR/bin" "$PORT_DIR/runtime" "$PORT_DIR/plugins"

cp "$APP_ROOT/bin/notepad-pro" "$PORT_DIR/bin/notepad-pro"
cp -a "$APP_ROOT/runtime/"* "$PORT_DIR/runtime/"
cp -a "$APP_ROOT/bundled-plugins/"* "$PORT_DIR/plugins/"

# Patch non-glibc shared libraries inside Portable runtime/lib to use $ORIGIN so private
# subdirs (e.g. libpulse.so.0 -> libpulsecommon-15.99.so) resolve inside runtime/lib!
for lib in "$PORT_DIR/runtime/lib/"*.so*; do
  [ -f "$lib" ] || continue
  base=$(basename "$lib")
  case "$base" in
    libc.so*|libm.so*|libdl.so*|libpthread.so*|librt.so*|libutil.so*|libanl.so*|libresolv.so*|libnss_*.so*|libBrokenLocale.so*|ld-linux*)
      continue
      ;;
  esac
  patchelf --force-rpath --set-rpath '$ORIGIN' "$lib" 2>/dev/null || true
done

# In the relocatable Portable tarball, wrap WebKit helper executables so they always invoke
# the bundled ld-linux-x86-64.so.2 + runtime/lib regardless of where the user extracted the tarball!
for helper in WebKitWebProcess WebKitNetworkProcess WebKitGPUProcess; do
  if [ -f "$PORT_DIR/runtime/wk41/$helper" ]; then
    mv "$PORT_DIR/runtime/wk41/$helper" "$PORT_DIR/runtime/wk41/${helper}.real"
    cat > "$PORT_DIR/runtime/wk41/$helper" << 'WRAPEOF'
#!/usr/bin/env bash
SELF_DIR="$(cd "$(dirname "$0")" && pwd)"
RT_DIR="$(cd "$SELF_DIR/.." && pwd)"
NAME="$(basename "$0")"
exec "$RT_DIR/ld-linux-x86-64.so.2" --inhibit-cache --library-path "$RT_DIR/lib" "$SELF_DIR/${NAME}.real" "$@"
WRAPEOF
    chmod 755 "$PORT_DIR/runtime/wk41/$helper"
  fi
done

# Write main Portable launcher script
cat > "$PORT_DIR/NotePadPro" << 'LAUNCEOF'
#!/usr/bin/env bash
set -e
APPDIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
RT="$APPDIR/runtime"

# Materialize gdk-pixbuf loaders.cache with the actual extracted APPDIR (no host query tool needed!)
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/notepadpro-kylin"
mkdir -p "$CACHE_DIR"
PIXBUF_CACHE="$CACHE_DIR/loaders.cache"
if [ -s "$RT/gdk-pixbuf/loaders.cache.in" ]; then
  sed "s|@APPDIR@|$APPDIR|g" "$RT/gdk-pixbuf/loaders.cache.in" > "$PIXBUF_CACHE"
  export GDK_PIXBUF_MODULE_FILE="$PIXBUF_CACHE"
fi

export GDK_PIXBUF_MODULEDIR="$RT/gdk-pixbuf"
export GSETTINGS_SCHEMA_DIR="$RT/schemas"
export GIO_MODULE_DIR="$RT/gio-modules"
export GDK_BACKEND="${GDK_BACKEND:-x11}"
export WEBKIT_EXEC_PATH="$RT/wk41"
export WEBKIT_INJECTED_BUNDLE_PATH="$RT/wk41/injected-bundle"
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export WEBKIT_DISABLE_DMABUF_RENDERER="${WEBKIT_DISABLE_DMABUF_RENDERER:-1}"
export WEBKIT_DISABLE_COMPOSITING_MODE="${WEBKIT_DISABLE_COMPOSITING_MODE:-1}"
export NOTEPADPRO_PORTABLE_PLUGINS="$APPDIR/plugins"

exec "$RT/ld-linux-x86-64.so.2" --inhibit-cache --library-path "$RT/lib" "$APPDIR/bin/notepad-pro" "$@"
LAUNCEOF
chmod 755 "$PORT_DIR/NotePadPro"

cp "$ICON_SRC" "$PORT_DIR/NotePadPro.png"

# Optional 1-click user desktop shortcut installer (no root required)
cat > "$PORT_DIR/install-desktop-shortcut.sh" << 'DESKEOF'
#!/usr/bin/env bash
set -e
APPDIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/128x128/apps"
cp "$APPDIR/NotePadPro.png" "$HOME/.local/share/icons/hicolor/128x128/apps/notepadpro.png"
cat > "$HOME/.local/share/applications/NotePadPro.desktop" << EOF
[Desktop Entry]
Name=NotePadPro
Comment=Lightweight text, code, Markdown, Office, PDF, whiteboard & packet analyzer
Exec="$APPDIR/NotePadPro" %F
Icon=notepadpro
Terminal=false
Type=Application
Categories=Development;Utility;TextEditor;
MimeType=text/plain;text/markdown;application/pdf;application/vnd.openxmlformats-officedocument.wordprocessingml.document;application/vnd.openxmlformats-officedocument.presentationml.presentation;application/vnd.tcpdump.pcap;
EOF
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "已创建开始菜单快捷方式：NotePadPro"
DESKEOF
chmod 755 "$PORT_DIR/install-desktop-shortcut.sh"

OUT_TAR="NotePadPro-v${VER}-Kylin-V10-x86_64-FullPlugins-Portable.tar.gz"
tar -C "$WORK" -czf "$OUT_TAR" "$PORT_NAME"
echo "[kylin-bundle] Built $OUT_TAR ($(du -sh "$OUT_TAR" | awk '{print $1}'))"

# ==============================================================================
# Build 2: Zero-Dependency Kylin V10 .deb (NotePadPro-v<VER>-Kylin-V10-x86_64-FullPlugins.deb)
# ==============================================================================
echo "[kylin-bundle] Patching ELF binaries & WebKit2GTK 4.1 paths for /opt/NotePadPro .deb..."

# Patch main binary and WebKit helper binaries with --force-rpath (DT_RPATH propagates transitively
# to dlopen()'d loaders & gio modules WITHOUT polluting LD_LIBRARY_PATH for host child tools like git!)
for elf in \
  "$APP_ROOT/bin/notepad-pro" \
  "$APP_ROOT/runtime/wk41/WebKitWebProcess" \
  "$APP_ROOT/runtime/wk41/WebKitNetworkProcess" \
  "$APP_ROOT/runtime/wk41/WebKitGPUProcess"; do
  if [ -f "$elf" ]; then
    patchelf \
      --force-rpath \
      --set-interpreter "${DEB_PREFIX}/runtime/ld-linux-x86-64.so.2" \
      --set-rpath "${DEB_PREFIX}/runtime/lib" \
      "$elf"
  fi
done
for mod in \
  "$APP_ROOT/runtime/wk41/injected-bundle/"*.so \
  "$APP_ROOT/runtime/gdk-pixbuf/"*.so \
  "$APP_ROOT/runtime/gio-modules/"*.so; do
  [ -f "$mod" ] || continue
  patchelf --force-rpath --set-rpath "${DEB_PREFIX}/runtime/lib" "$mod" 2>/dev/null || true
done
# Also rewrite DT_RUNPATH/DT_RPATH on non-glibc bundled shared libraries (e.g. libpulse.so.0 ->
# libpulsecommon-15.99.so) so NO library ever searches host Ubuntu 20.04 / Kylin V10 system paths!
for lib in "$APP_ROOT/runtime/lib/"*.so*; do
  [ -f "$lib" ] || continue
  base=$(basename "$lib")
  case "$base" in
    libc.so*|libm.so*|libdl.so*|libpthread.so*|librt.so*|libutil.so*|libanl.so*|libresolv.so*|libnss_*.so*|libBrokenLocale.so*|ld-linux*)
      continue
      ;;
  esac
  patchelf --force-rpath --set-rpath "${DEB_PREFIX}/runtime/lib" "$lib" 2>/dev/null || true
done

# Patch hardcoded `/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1` (including any subpaths like `/injected-bundle`)
# inside our private copy of libwebkit2gtk-4.1.so* to `/opt/NotePadPro/runtime/wk41`, preserving exact C-string
# suffixes and NUL-padding to identical byte length!
python3 - "$APP_ROOT/runtime/lib" "${SYS_WK}" "${DEB_PREFIX}/runtime/wk41" << 'PYEOF'
import glob, os, sys

lib_dir, old_s, new_s = sys.argv[1], sys.argv[2].encode("ascii"), sys.argv[3].encode("ascii")
assert len(new_s) <= len(old_s), f"replacement {new_s!r} longer than {old_s!r}"

patched_files = 0
for p in glob.glob(os.path.join(lib_dir, "libwebkit2gtk-4.1.so*")):
    with open(p, "rb") as f:
        data = bytearray(f.read())
    idx = 0
    count = 0
    while True:
        pos = data.find(old_s, idx)
        if pos == -1:
            break
        end = data.find(b"\x00", pos)
        if end == -1:
            idx = pos + len(old_s)
            continue
        orig_full = bytes(data[pos:end])
        suffix = orig_full[len(old_s):]
        repl = new_s + suffix
        assert len(repl) <= len(orig_full)
        padded = repl + b"\x00" * (len(orig_full) - len(repl))
        data[pos:end] = padded
        count += 1
        print(f"  [patch] {orig_full.decode('ascii', 'replace')} -> {repl.decode('ascii', 'replace')}")
        idx = end + 1
    if count > 0:
        with open(p, "wb") as f:
            f.write(data)
        patched_files += 1
        print(f"[kylin-bundle] Patched {count} helper path(s) in {os.path.basename(p)}")
print(f"[kylin-bundle] Total patched WebKit libs: {patched_files}")
PYEOF

# Materialize exact `/opt/NotePadPro/runtime/gdk-pixbuf` loaders.cache for the .deb
if [ -s "$APP_ROOT/runtime/gdk-pixbuf/loaders.cache.in" ]; then
  sed "s|@APPDIR@|${DEB_PREFIX}|g" "$APP_ROOT/runtime/gdk-pixbuf/loaders.cache.in" \
    > "$APP_ROOT/runtime/gdk-pixbuf/loaders.cache"
  rm -f "$APP_ROOT/runtime/gdk-pixbuf/loaders.cache.in"
fi

# Launcher script at /usr/bin/notepad-pro
cat > "$DEB_STAGE/usr/bin/notepad-pro" << 'DEBLAUNCH'
#!/usr/bin/env bash
set -e
APPDIR="/opt/NotePadPro"
RT="$APPDIR/runtime"

export GDK_PIXBUF_MODULEDIR="$RT/gdk-pixbuf"
[ -s "$RT/gdk-pixbuf/loaders.cache" ] && export GDK_PIXBUF_MODULE_FILE="$RT/gdk-pixbuf/loaders.cache"
export GSETTINGS_SCHEMA_DIR="$RT/schemas"
export GIO_MODULE_DIR="$RT/gio-modules"
export GDK_BACKEND="${GDK_BACKEND:-x11}"
export WEBKIT_EXEC_PATH="$RT/wk41"
export WEBKIT_INJECTED_BUNDLE_PATH="$RT/wk41/injected-bundle"
export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1
export WEBKIT_DISABLE_DMABUF_RENDERER="${WEBKIT_DISABLE_DMABUF_RENDERER:-1}"
export WEBKIT_DISABLE_COMPOSITING_MODE="${WEBKIT_DISABLE_COMPOSITING_MODE:-1}"
export NOTEPADPRO_BUNDLED_PLUGINS="$APPDIR/bundled-plugins"

exec "$APPDIR/bin/notepad-pro" "$@"
DEBLAUNCH
chmod 755 "$DEB_STAGE/usr/bin/notepad-pro"

cp "$ICON_SRC" "$DEB_STAGE/usr/share/icons/hicolor/128x128/apps/notepad-pro.png"

cat > "$DEB_STAGE/usr/share/applications/NotePadPro.desktop" << 'DEBDESK'
[Desktop Entry]
Name=NotePadPro
Comment=Lightweight text, code, Markdown, Office, PDF, whiteboard & packet analyzer (Full Plugins)
Exec=/usr/bin/notepad-pro %F
Icon=notepad-pro
Terminal=false
Type=Application
Categories=Development;Utility;TextEditor;
MimeType=text/plain;text/markdown;application/pdf;application/vnd.openxmlformats-officedocument.wordprocessingml.document;application/vnd.openxmlformats-officedocument.presentationml.presentation;application/vnd.tcpdump.pcap;
DEBDESK

INSTALLED_KB=$(du -sk "$DEB_STAGE" | awk '{print $1}')
cat > "$DEB_STAGE/DEBIAN/control" << CTRL
Package: note-pad-pro
Version: ${VER}
Architecture: amd64
Maintainer: NotePadPro Contributors <https://github.com/DannyYu2010/NotePadPro>
Installed-Size: ${INSTALLED_KB}
Section: editors
Priority: optional
Depends: libx11-6
Description: NotePadPro Full-Plugins Edition for Kylin V10 / UOS 20 / Linux x86_64
 Self-contained package with bundled WebKit2GTK 4.1 runtime and all 12 official MIT plugins.
 Installs cleanly on Kylin V10 (glibc 2.31) without requiring libwebkit2gtk-4.1-0 from system apt repos.
CTRL

cat > "$DEB_STAGE/DEBIAN/postinst" << 'POSTINST'
#!/bin/sh
set -e
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t /usr/share/icons/hicolor || true
fi
exit 0
POSTINST
chmod 755 "$DEB_STAGE/DEBIAN/postinst"

OUT_DEB="NotePadPro-v${VER}-Kylin-V10-x86_64-FullPlugins.deb"
dpkg-deb --build --root-owner-group "$DEB_STAGE" "$OUT_DEB"
echo "[kylin-bundle] Built $OUT_DEB ($(du -sh "$OUT_DEB" | awk '{print $1}'))"

rm -rf "$WORK"
