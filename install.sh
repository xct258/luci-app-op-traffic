#!/bin/sh
# Install luci-app-op-traffic from this source directory onto an OpenWrt system.
# Usage: sh install.sh   (run as root on the OpenWrt device)
set -e
DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT="$DIR/root"

[ -d "$ROOT" ] || { echo "root/ directory not found next to install.sh" >&2; exit 1; }
[ -d /etc/config ] && [ -d /usr/share ] || { echo "This script must be run on OpenWrt" >&2; exit 1; }

BACKUP=/tmp/op_traffic.config.bak
[ -f /etc/config/op_traffic ] && cp /etc/config/op_traffic "$BACKUP"

cp -a "$ROOT/." /
chmod +x /usr/bin/op-traffic /etc/init.d/op-traffic
[ -f "$BACKUP" ] && cp "$BACKUP" /etc/config/op_traffic
mkdir -p /etc/op-traffic-monitor /tmp/op-traffic-monitor

/etc/init.d/op-traffic enable
/etc/init.d/op-traffic restart
/etc/init.d/rpcd restart
/etc/init.d/uhttpd restart
echo "luci-app-op-traffic installed and started."
