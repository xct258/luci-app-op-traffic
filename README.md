# luci-app-op-traffic — OpenWrt 设备流量监控插件

面向 OpenWrt（25.12+，使用 ucode + nftables 的新版 LuCI）开发的设备流量监控插件。
它在路由器上按设备（以 MAC 地址聚合）统计 **下载 / 上传** 流量，提供实时速率、
今日流量、本月流量和累计流量，并持久化每日明细。

已在 OpenWrt 25.12.5 x86_64 上部署并验证。

## 功能特性

- **逐设备统计**：通过 `nftables` 在 `inet op_traffic` 独立表中为每个局域网设备
  添加独立的 upload/download 计数规则，不影响 `fw4` 防火墙。
- **IPv4 + IPv6**：同时跟踪 LAN 设备的 IPv4 与 IPv6 转发流量（自动跳过
  `fe80::/10` 链路本地地址与多播地址），按 MAC 合并统计。
- **实时速率**：每秒更新计数差分期，默认 5 秒采集一次，页面 3 秒轮询刷新。
- **今日 / 本月 / 累计**：按天保存用量明细，默认保留 90 天（可配置）。
- **设备识别**：自动从 DHCP 租约和 ARP/NDP 邻居表发现设备，记录 IP、MAC、
  主机名、在线状态、首次发现/最近活跃时间。
- **持久化与恢复**：设备、每日用量、总用量定期原子写入 `/etc/op-traffic-monitor/`；
  重启后自动恢复。重启前已识别的设备规则会预先建立，避免重启后第一批流量漏计。
- **Web UI（LuCI）**：状态 → **设备流量监控** 页面，含汇总卡片、实时速率、
  今日/本月/累计用量、排序、搜索、在线过滤、单设备重置、全部重置、CSV 导出；
  前端适配 LuCI 浅色/深色模式（使用主题 CSS 变量，自动跟随 `data-darkmode`），
  并针对手机/平板做响应式布局：窄屏下设备列表变为卡片式、指标两列排布、工具栏自动换行。
- **多节点聚合（Master / Agent）**：主路由（Master）可通过 HTTP + Token 拉取其他 OpenWrt（Agent）的统计并按 MAC 合并展示，来源标记、节点在线状态、重置联动；不依赖 SSH。
- **统一统计日界**：支持 `stats_utc_offset`（默认 UTC+8），避免不同节点时区导致跨天统计错位。
- **CLI 与 JSON API**：`op-traffic status|reset|flush`，方便脚本集成。
- **低资源占用**：后端为单个 ucode 进程，无外部依赖（使用系统自带 ucode、nft、
  uci），常驻内存约 1–2 MB。

## 目录结构

```
luci-app-op-traffic/
├── Makefile                       # OpenWrt SDK 打包定义（可选）
├── install.sh                     # 在 OpenWrt 上直接安装
├── uninstall.sh                   # 卸载（--purge 同时清空统计）
├── README.md
├── root/                          # 对应路由器根文件系统
│   ├── usr/bin/op-traffic         # 采集守护进程 + CLI 后端（ucode）
│   ├── etc/init.d/op-traffic      # procd 服务脚本
│   ├── etc/config/op_traffic      # UCI 配置
│   ├── usr/share/luci/menu.d/luci-app-op-traffic.json
│   ├── usr/share/rpcd/acl.d/luci-app-op-traffic.json
│   ├── www/cgi-bin/op-traffic-agent       # Agent HTTP 接口（Token + 来源 IP 校验）
│   └── www/luci-static/resources/view/op-traffic/overview.js
└── dist/                          # 构建好的 rootfs 压缩包
```

## 安装

### 方式一：直接安装（推荐）

把本目录整体上传到 OpenWrt（例如 `/tmp/luci-app-op-traffic`），然后在路由器上执行：

```sh
cd /tmp/luci-app-op-traffic
sh install.sh
```

安装脚本会：
1. 复制文件到 `/`，并保留已有的 `/etc/config/op_traffic`；
2. 启用并启动 `/etc/init.d/op-traffic`；
3. 重启 `rpcd` 和 `uhttpd` 使 LuCI 菜单与 ACL 生效。

### 方式二：使用 dist 压缩包

```sh
tar -xzf luci-app-op-traffic-1.0.0-rootfs.tar.gz -C /
chmod +x /usr/bin/op-traffic /etc/init.d/op-traffic
/etc/init.d/op-traffic enable
/etc/init.d/op-traffic restart
/etc/init.d/rpcd restart
/etc/init.d/uhttpd restart
```

### 方式三：OpenWrt SDK 打包（apk）

将本目录放到 SDK 的 `package/` 下（或创建软链），执行：

```sh
make package/luci-app-op-traffic/compile V=s
```

生成的包位于 `bin/packages/.../luci-app-op-traffic-1.0.0-r1.apk`。

## 使用

### LuCI 页面

登录 LuCI 后打开 **状态 → 设备流量监控**（`/cgi-bin/luci/admin/status/op-traffic`）。

页面功能：
- 顶部卡片：设备总数/在线数、当前总速率、今日、本月、累计流量；
- 表格字段：设备（名称、IP、MAC、在线状态）、当前速率、今日、本月、累计、重置；
- 工具栏：搜索（名称/IP/MAC）、在线过滤、排序（今日/速率/本月/累计/最近活跃/名称）、
  刷新、导出 CSV、重置全部统计；
- 每 3 秒自动刷新，支持深色主题变量。

> 说明：流量方向按设备角度定义，`↓` 为下发给设备的流量（下载），
> `↑` 为设备发出的流量（上传）。统计的是经过路由器的转发流量，
> 不包含路由器自身产生的本地流量。

### 命令行

```sh
op-traffic status                  # 输出 JSON 状态（设备列表、汇总、采集器信息）
op-traffic reset all               # 重置所有设备统计（保留设备列表）
op-traffic reset <mac>             # 重置单个设备统计
op-traffic flush                   # 服务停止时手动落盘（一般无需使用）

/etc/init.d/op-traffic start|stop|restart|status|enable|disable
```

`status` 返回 JSON 结构示例：

```json
{
  "time": 1798609653,
  "date": "2026-12-30",
  "lan_device": "br-lan",
  "collector": {"running": true, "last_run": 1798609653, "interval": 5, "flush_interval": 30, "retention_days": 90},
  "summary": {"devices": 2, "online": 2, "rx_today": 129816, "tx_today": 22575, "rx_month": 129816, "tx_month": 22575, "rx_total": 129816, "tx_total": 22575, "rx_rate": 0, "tx_rate": 0},
  "devices": [
    {
      "key": "4e:ff:66:b2:33:e7", "mac": "4e:ff:66:b2:33:e7",
      "ip": "192.168.88.103", "hostname": "pve", "online": true,
      "rx_today": 113583, "tx_today": 19583,
      "rx_month": 113583, "tx_month": 19583,
      "rx_total": 113583, "tx_total": 19583,
      "rx_rate": 0, "tx_rate": 0
    }
  ]
}
```

## 配置

编辑 `/etc/config/op_traffic` 后执行 `/etc/init.d/op-traffic restart`：

```uci
config op_traffic 'main'
	option enabled '1'          # 是否启用采集服务
	option role 'master'       # master = 本地采集 + 聚合 Agent；agent = 仅本地采集
	option node_name ''        # 节点名称（聚合页面来源标识）
	option interval '5'         # 采集间隔（秒），2–300
	option flush_interval '30'  # 持久化写入间隔（秒），减少闪存写入
	option retention_days '90'  # 每日明细保留天数
	option lan_device ''        # 监控的 LAN 接口，留空自动读取 network.lan.device
	option accounting_mode 'forward' # forward=传统转发链；openclash=兼容 OpenClash 透明代理
	option stats_utc_offset '28800'  # 统计日界时区偏移（秒），默认 UTC+8，各节点需一致
	option agent_token ''      # 仅 Agent：HTTP 接口令牌
	option agent_allow_ip ''   # 仅 Agent：允许访问 Agent 接口的来源 IP
```

默认自动获取 `network.lan.device`（通常为 `br-lan`）。多 LAN 接口场景可手动指定
主要 LAN 桥接口；如需跟踪多个接口可部署多份规则（当前版本单接口）。

## 多节点聚合（Master / Agent）

适用于“主路由 + 二级网关”拓扑（例如 `.2` 主路由 + `.3` 旁路由）：
二级网关上的设备流量由二级网关自己采集，主路由通过 HTTP 拉取并按 MAC 合并，只需登录主路由一个 LuCI。

### 角色分工

- **Master（主路由，如 192.168.50.2）**
  - 采集本地直连设备流量
  - 定时通过 `/bin/uclient-fetch` 拉取各 Agent 的 JSON 状态
  - 自动忽略 Agent 主机 IP/MAC，避免把 Agent 的 NAT 汇总流量当成一个设备
  - 按 MAC 合并本地 + Agent 设备，补全主机名/IP，汇总来源
  - 展示统一 LuCI 页面、节点在线状态、来源标记；重置联动下发到 Agent
- **Agent（二级网关，如 192.168.50.3）**
  - 仅负责本地采集与持久化
  - 通过已有的 `uhttpd` 暴露只读 CGI `/cgi-bin/op-traffic-agent`
  - 使用 `Authorization: Bearer <token>` + `agent_allow_ip` 来源 IP 双重校验

### 通信流程

```text
Master .2  ── HTTP GET + Bearer Token ──→  Agent .3 /cgi-bin/op-traffic-agent
           ←──────── JSON 状态快照 ────────
```

- 默认每 10 秒拉取一次（可配置 `sync_interval`）
- 无需 SSH、无需新增端口/软件包；使用现有 uhttpd 与 uclient-fetch
- Agent 离线时保留最后一次缓存的累计值，节点显示离线/缓存，速率归零
- 主路由重置设备/全部时，通过 POST 下发到 Agent；离线时排队重试

### 配置示例

Master `.2`：

```uci
config op_traffic 'main'
	option role 'master'
	option node_name 'pve-2-op-1'
	option stats_utc_offset '28800'
	option accounting_mode 'forward'

config agent 'agent1'
	option name 'pve-2-op-2'
	option enabled '1'
	option url 'http://192.168.50.3/cgi-bin/op-traffic-agent'
	option token '替换为随机令牌'
	option sync_interval '10'
	option timeout '3'
```

Agent `.3`：

```uci
config op_traffic 'main'
	option role 'agent'
	option node_name 'pve-2-op-2'
	option stats_utc_offset '28800'
	option accounting_mode 'forward'   # 启用 OpenClash 时改 openclash
	option agent_token '替换为与 Master 相同的随机令牌'
	option agent_allow_ip '192.168.50.2'
```

生成令牌示例：`openssl rand -hex 32`，并执行 `chmod 600 /etc/config/op_traffic`。

### 统计口径与注意事项

- Agent 的 IPv4 转发流量会被其 LAN 区 masquerade，源地址变成 Agent IP；Master 端需忽略 Agent 主机 IP/MAC，否则会多出一个“Agent 大设备”并与 Agent 明细重复。
- 各节点 `stats_utc_offset` 必须一致（默认 28800 即 UTC+8），否则跨天“今日流量”可能错位；页面节点状态会提示时区不一致。
- 设备跨网关切换时，按 MAC 求和仍正确；同一设备一半走 `.2`、一半走 `.3` 时来源显示 `主节点 + 节点`。
- 当前拓扑下 `.3` 关闭 DHCP/RA，客户端 IPv6 默认走 `.2`；若以后 `.3` 也承担 IPv6 网关，请在 `.3` 上开启 IPv6 masquerade 或避免双计。
- Agent CGI 暴露在现有 uhttpd 上，必须配置强 Token 与 `agent_allow_ip`（仅允许 Master IP）。

## 搭配 OpenClash 使用

### 模式说明

- `accounting_mode 'forward'`（默认）：在 `forward` 链按设备 IP 计数。
  适用于没有透明代理的普通路由场景。
- `accounting_mode 'openclash'`：在 `prerouting`（priority -300，早于 OpenClash 的
  mangle/dstnat）统计设备上传，在 `postrouting`（priority 300，晚于 NAT 反转换）
  统计设备下载；IPv4 自动排除 LAN 网段/组播，IPv6 自动排除 LAN 前缀/链路本地/组播。
  可同时统计 **直连流量** 和 **OpenClash TCP REDIRECT / UDP TPROXY 代理流量**，
  不需要修改 OpenClash 规则，也不要求把 OpenClash 改成 TUN 模式。

### op-1 上的配置

```sh
uci set op_traffic.main.accounting_mode='openclash'
uci set op_traffic.main.flush_interval='300'
uci commit op_traffic
/etc/init.d/op-traffic restart
```

### OpenClash 环境注意事项

- 不要开启防火墙的软件/硬件 flow offloading（`firewall.*.flow_offloading`、
  `flow_offloading_hw`），否则流量会绕过 netfilter 的计费钩子导致漏计。
- `openclash` 模式在 `prerouting` 计数，客户端发往路由器本机局域网地址/组播的流量
  会被排除；路由器自身发起的流量、代理核心连接代理服务器的流量不计入设备流量。
- 被防火墙/OpenClash 拒绝的上传报文在 `prerouting` 阶段仍可能计入少量上传（通常很小）。
- 切换模式时采集器会自动重建 `inet op_traffic` 表并清零计数器基线，不影响
  `fw4` 与 OpenClash 现有规则。

## 工作原理

1. `op-traffic daemon` 由 procd 常驻运行，循环执行采集：
   - 读取 `/tmp/dhcp.leases` 和 `ip neigh show dev <lan>` / `ip -6 neigh ...`，
     建立地址（IPv4/6）到 MAC 的映射；
   - 维护 nftables 表 `inet op_traffic`（与 `fw4` 独立）：
     ```
     chain upload   { type filter hook forward priority -150; policy accept;
                      ip saddr <ip> counter; ip6 saddr <addr> counter; ... }
     chain download { type filter hook forward priority -150; policy accept;
                      ip daddr <ip> counter; ip6 daddr <addr> counter; ... }
     ```
   - 每次采集读取各规则累计字节数，与上次基线做差，得到本周期增量与速率；
   - 将增量按 MAC 聚合到当日明细和累计值；IP 被重新分配给其他 MAC 时自动重置该 IP 的计数器。
2. 数据持久化在 `/etc/op-traffic-monitor/`：
   - `devices.tsv`：设备元数据（MAC/IP/主机名/首次发现/最近活跃）
   - `usage.tsv`：每日用量明细（key, 日期, 下载字节, 上传字节）
   - `totals.tsv`：累计用量
   - `meta.json`：最近落盘信息
3. 运行期快照在 `/tmp/op-traffic-monitor/status.json`（tmpfs，避免频繁擦写闪存）；
   采集器停止时通过 SIGTERM 处理函数落盘。
4. LuCI 前端通过 `fs.exec('/usr/bin/op-traffic', ['status'])` 读取状态，通过
   `rpcd` ACL 精确授权；重置通过 `op-traffic reset` 写入请求文件，由守护进程在
   下一周期应用到内存并立即落盘。

## 验证情况

在独立 OpenWrt 25.12.5 x86_64 虚拟机上完成以下验证：

- 通过 DHCP 和静态 IPv4 设备识别（主机名 `pve` 来自 DHCP）；
- 持续下载时实时速率、今日/累计增量正确；
- IPv6 转发流量（ULA 地址）按 MAC 合并计数正确；
- 设备重置（单设备）与重置全部功能；
- 重启后服务自动启动，设备与累计数据保留，重启后第一批流量不漏计；
- 正常停止/重启时 SIGTERM 落盘；
- LuCI 菜单、页面路由、`/ubus` `file.exec` ACL 调用均通过。
- Master/Agent 联动：`.2` 主节点 + `.3` Agent 通过 HTTP Bearer Token 同步；直连设备与 `.3` 网关设备流量分别统计并合并，无 `.3` 假设备、无重复计数；来源标记、节点在线/离线缓存、单设备重置联动均验证通过。
- `openclash` 模式通过 nftables `redirect` 模拟透明代理验证：被重定向到本机端口的 TCP 流量上传与下载均被正确计入；已在 op-1（OpenClash fake-ip + TCP REDIRECT + UDP TPROXY 环境）启用并验证运行。

## 卸载

```sh
sh uninstall.sh            # 保留统计数据和 /etc/config/op_traffic
sh uninstall.sh --purge    # 同时删除统计、配置与 nftables 表
```

## 已知限制

- 统计对象为经过路由器 `forward` 链的转发流量；路由器本机进程流量、LAN 内
  二层交换流量不计入。
- 仅跟踪当前 LAN 接口（`network.lan.device`）；每个设备按 MAC 聚合，若设备随机化
  MAC（手机“私有 Wi-Fi 地址”）会被视为多个设备。
- 仅监控 IPv4/IPv6 单播转发；组播、链路本地 IPv6 不计入。
- 每日明细细粒度到“天”，不保存每 5 秒历史曲线；页面实时速率来自最近一个采集周期。
