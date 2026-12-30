include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-op-traffic
PKG_VERSION:=1.0.0
PKG_RELEASE:=1

PKG_LICENSE:=MIT
PKG_MAINTAINER:=op-traffic

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-op-traffic
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Per-device traffic monitor for OpenWrt
  DEPENDS:=+luci-base +ucode +ucode-mod-fs +ucode-mod-uci +nftables-json +uclient-fetch
  PKGARCH:=all
endef

define Package/luci-app-op-traffic/description
  LuCI application that monitors download/upload traffic of every LAN device
  behind an OpenWrt router using nftables per-device counters. Shows live
  rates and today's, monthly and cumulative usage with persistent daily
  history (IPv4 and IPv6 forwarded traffic, grouped by MAC address).
endef

define Build/Compile
endef

define Package/luci-app-op-traffic/conffiles
/etc/config/op_traffic
endef

define Package/luci-app-op-traffic/install
	$(CP) ./root/* $(1)/
	chmod 0755 $(1)/usr/bin/op-traffic $(1)/etc/init.d/op-traffic
endef

$(eval $(call BuildPackage,luci-app-op-traffic))
