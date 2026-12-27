#!/bin/sh
# Afterglow Linux 启动器。
# 真正的 Electron 程序是同目录下的 afterglow-bin。
# Ubuntu 24.04 起默认用 AppArmor 限制非特权用户命名空间；如果 chrome-sandbox 不是 root 的 setuid，
# 且当前环境又不能创建用户命名空间（例如部分容器、AppImage 解压运行），Chromium 沙箱会直接启动失败。
# 这时自动补上 --no-sandbox，保证能打开。也可以手动设置 AFTERGLOW_NO_SANDBOX=1 强制关闭沙箱。

HERE=$(dirname "$(readlink -f "$0")")
BIN="$HERE/afterglow-bin"

if [ ! -x "$BIN" ]; then
  echo "Afterglow: 找不到主程序 $BIN" >&2
  exit 1
fi

use_no_sandbox=0
skip_check=0

if [ "${AFTERGLOW_NO_SANDBOX:-0}" = "1" ]; then
  use_no_sandbox=1
fi

for arg in "$@"; do
  if [ "$arg" = "--no-sandbox" ]; then
    skip_check=1
  fi
done

if [ "$use_no_sandbox" = "0" ] && [ "$skip_check" = "0" ]; then
  sandbox_ok=0
  SB="$HERE/chrome-sandbox"
  if [ -u "$SB" ] && [ "$(stat -c %u "$SB" 2>/dev/null)" = "0" ]; then
    sandbox_ok=1
  fi
  if [ "$sandbox_ok" = "0" ]; then
    # 内核允许非特权用户命名空间，且 AppArmor 没有限制它们时，Chromium 可以用命名空间沙箱。
    max_userns=$(cat /proc/sys/user/max_user_namespaces 2>/dev/null || echo 1)
    restrict=$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)
    clone_restrict=$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null || echo 1)
    if [ "$max_userns" != "0" ] && [ "$restrict" != "1" ] && [ "$clone_restrict" != "0" ]; then
      if unshare --user true >/dev/null 2>&1; then
        sandbox_ok=1
      fi
    fi
  fi
  if [ "$sandbox_ok" = "0" ]; then
    use_no_sandbox=1
  fi
fi

# 固定 WM_CLASS，保证窗口与 afterglow.desktop 的 StartupWMClass=Afterglow 对应（显示正确图标、不重复出现在任务栏）。
if [ "$use_no_sandbox" = "1" ]; then
  exec "$BIN" --class=Afterglow --no-sandbox "$@"
fi
exec "$BIN" --class=Afterglow "$@"
