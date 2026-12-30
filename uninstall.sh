#!/bin/sh
# Uninstall luci-app-op-traffic. Pass --purge to also delete collected statistics.
set -e
[ "$1" = "--purge" ] && PURGE=1 || PURGE=0

/etc/init.d/op-traffic stop 2>/dev/null || true
/etc/init.d/op-traffic disable 2>/dev/null || true

rm -f /usr/bin/op-traffic \
      /etc/init.d/op-traffic \
      /etc/rc.d/S95op-traffic /etc/rc.d/K10op-traffic \
      /usr/share/luci/menu.d/luci-app-op-traffic.json \
      /usr/share/rpcd/acl.d/luci-app-op-traffic.json \
      /www/luci-static/resources/view/op-traffic/overview.js
rmdir /www/luci-static/resources/view/op-traffic 2>/dev/null || true
rm -f /etc/config/op_traffic

if [ "$PURGE" = "1" ]; then
	rm -rf /etc/op-traffic-monitor /tmp/op-traffic-monitor
	nft delete table inet op_traffic 2>/dev/null || true
fi

/etc/init.d/rpcd restart 2>/dev/null || true
/etc/init.d/uhttpd restart 2>/dev/null || true
echo "luci-app-op-traffic uninstalled."
