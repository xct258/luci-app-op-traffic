'use strict';
'require view';
'require fs';
'require poll';
'require ui';

var MONITOR = '/usr/bin/op-traffic';

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function formatBytes(n) {
	n = Number(n) || 0;
	var units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
	var i = 0;
	while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
	if (i == 0) return Math.round(n) + ' B';
	return (n >= 100 ? n.toFixed(0) : (n >= 10 ? n.toFixed(1) : n.toFixed(2))) + ' ' + units[i];
}

function formatRate(n) { return formatBytes(n) + '/s'; }

function formatTime(ts) {
	if (!ts) return '-';
	var d = new Date(ts * 1000);
	return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' +
		pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function fetchStatus() {
	return fs.exec(MONITOR, ['status']).then(function(res) {
		var txt = '';
		if (typeof(res) === 'string')
			txt = res;
		else if (res && typeof(res.stdout) === 'string')
			txt = res.stdout;
		if (!txt)
			throw new Error('采集器返回为空');
		return JSON.parse(txt);
	});
}

function csvCell(v) {
	v = (v == null) ? '' : String(v);
	return '"' + v.replace(/"/g, '""') + '"';
}

return view.extend({
	status: null,
	error: null,
	lastUpdate: 0,

	load: function() {
		return fetchStatus().then(L.bind(function(data) {
			this.status = data;
			this.error = null;
			return data;
		}, this)).catch(L.bind(function(e) {
			this.error = (e && e.message) ? e.message : String(e);
			return null;
		}, this));
	},

	sortValue: function(d) {
		var sort = this.sortBy || 'today';
		if (sort == 'rate') return (d.rx_rate || 0) + (d.tx_rate || 0);
		if (sort == 'month') return (d.rx_month || 0) + (d.tx_month || 0);
		if (sort == 'total') return (d.rx_total || 0) + (d.tx_total || 0);
		if (sort == 'name') return (d.hostname || d.ip || d.mac || '').toLowerCase();
		if (sort == 'last') return d.last_active || d.last_seen || 0;
		return (d.rx_today || 0) + (d.tx_today || 0);
	},

	getFilteredDevices: function() {
		var list = (this.status && this.status.devices) ? this.status.devices.slice() : [];
		var filter = this.filterMode || 'all';
		var q = (this.searchText || '').trim().toLowerCase();
		list = list.filter(function(d) {
			if (filter == 'online' && !d.online) return false;
			if (filter == 'offline' && d.online) return false;
			if (q) {
				var hay = ((d.hostname || '') + ' ' + (d.ip || '') + ' ' + (d.mac || '') + ' ' + ((d.sources || []).join(' '))).toLowerCase();
				if (hay.indexOf(q) < 0) return false;
			}
			return true;
		});
		var self = this;
		var sort = this.sortBy || 'today';
		list.sort(function(a, b) {
			var av = self.sortValue(a), bv = self.sortValue(b);
			if (sort == 'name')
				return av < bv ? -1 : (av > bv ? 1 : 0);
			return bv - av;
		});
		return list;
	},

	updateSummary: function(st) {
		var set = function(id, text) {
			var el = document.getElementById(id);
			if (el) el.textContent = text;
		};
		var s = (st && st.summary) ? st.summary : {};
		set('ot-devices', String(s.devices || 0));
		set('ot-online', String(s.online || 0));
		set('ot-rx-today', formatBytes(s.rx_today || 0));
		set('ot-tx-today', formatBytes(s.tx_today || 0));
		set('ot-rx-month', formatBytes(s.rx_month || 0));
		set('ot-tx-month', formatBytes(s.tx_month || 0));
		set('ot-rx-total', formatBytes(s.rx_total || 0));
		set('ot-tx-total', formatBytes(s.tx_total || 0));
		set('ot-rx-rate', formatRate(s.rx_rate || 0));
		set('ot-tx-rate', formatRate(s.tx_rate || 0));
		var running = st && st.collector && st.collector.running;
		var stEl = document.getElementById('ot-state');
		if (stEl) {
			var mode = (st && st.collector && st.collector.accounting_mode == 'openclash') ? 'OpenClash兼容' : '转发链';
			stEl.textContent = (running ? '采集中' : '采集器未运行') +
				' · 接口 ' + ((st && st.lan_device) || 'br-lan') +
				' · 模式 ' + mode +
				' · 更新于 ' + formatTime(st && st.collector ? st.collector.last_run : 0);
		}
		var nodeEl = document.getElementById('ot-nodes');
		if (nodeEl) {
			while (nodeEl.firstChild) nodeEl.removeChild(nodeEl.firstChild);
			var nodes = (st && Array.isArray(st.nodes)) ? st.nodes : [];
			var showNodes = !!(st && (st.has_agents || nodes.length > 1));
			nodeEl.style.display = showNodes ? 'flex' : 'none';
			if (showNodes) {
				for (var ni = 0; ni < nodes.length; ni++) {
					var n = nodes[ni];
					var cls = 'ot-node ' + (n.online ? 'online' : 'offline');
					var label = (n.local ? '主节点 ' : '节点 ') + (n.name || n.host || '') +
						' · ' + (n.online ? '在线' : (n.stale ? '离线/缓存' : '离线'));
					if (n.tz_mismatch) label += ' · 时区不一致';
					var title = n.error ? ('错误：' + n.error) :
						(n.local ? '本机采集节点' : (n.last_ok ? ('最近同步 ' + formatTime(n.last_ok)) : '尚未同步'));
					nodeEl.appendChild(E('span', { 'class': cls, 'title': title }, [label]));
				}
			}
		}
	},

	makeDeviceRow: function(d, maxToday, showSources) {
		var self = this;
		var name = d.hostname ? d.hostname : (d.ip || '未知设备');
		var today = (d.rx_today || 0) + (d.tx_today || 0);
		var pct = maxToday > 0 ? Math.max(1, Math.round(today * 100 / maxToday)) : 0;

		var nameParts = [
			E('span', { 'class': 'ot-dot ' + (d.online ? 'online' : 'offline'), title: d.online ? '在线' : '离线' }),
			E('strong', {}, [name]),
			d.online ? E('span', { 'class': 'ot-badge online' }, ['在线']) : E('span', { 'class': 'ot-badge offline' }, ['离线'])
		];
		if (showSources && Array.isArray(d.sources)) {
			for (var si = 0; si < d.sources.length; si++)
				nameParts.push(E('span', { 'class': 'ot-src', title: '流量来源节点' }, [d.sources[si]]));
		}
		var devCell = E('td', { 'class': 'td ot-col-device' }, [
			E('div', { 'class': 'ot-dev-name' }, nameParts),
			E('div', { 'class': 'ot-dev-sub' }, [
				E('span', {}, [d.ip || '-']),
				' · ',
				E('span', { 'class': 'ot-mono' }, [d.mac || '-'])
			])
		]);

		var rateCell = E('td', { 'class': 'td right ot-col-rate', 'data-label': '当前速率' }, [
			E('div', { 'class': 'ot-rx' }, ['↓ ' + formatRate(d.rx_rate || 0)]),
			E('div', { 'class': 'ot-tx' }, ['↑ ' + formatRate(d.tx_rate || 0)])
		]);

		var todayCell = E('td', { 'class': 'td right ot-col-today', 'data-label': '今日' }, [
			E('div', { 'class': 'ot-rx' }, ['↓ ' + formatBytes(d.rx_today || 0)]),
			E('div', { 'class': 'ot-tx' }, ['↑ ' + formatBytes(d.tx_today || 0)]),
			E('div', { 'class': 'ot-bar' }, [
				E('div', { 'class': 'ot-bar-fill', style: 'width:' + pct + '%' })
			])
		]);

		var monthCell = E('td', { 'class': 'td right ot-col-month', 'data-label': '本月' }, [
			E('div', { 'class': 'ot-rx' }, ['↓ ' + formatBytes(d.rx_month || 0)]),
			E('div', { 'class': 'ot-tx' }, ['↑ ' + formatBytes(d.tx_month || 0)])
		]);

		var totalCell = E('td', { 'class': 'td right ot-col-total', 'data-label': '累计' }, [
			E('div', { 'class': 'ot-rx' }, ['↓ ' + formatBytes(d.rx_total || 0)]),
			E('div', { 'class': 'ot-tx' }, ['↑ ' + formatBytes(d.tx_total || 0)])
		]);

		var actCell = E('td', { 'class': 'td right ot-col-action' }, [
			E('button', {
				'class': 'btn cbi-button cbi-button-neutral',
				'title': '只重置该设备的流量统计（保留设备列表）',
				'click': function(ev) { self.handleReset(d.key, name, ev); }
			}, ['重置'])
		]);

		return E('tr', { 'class': 'tr' + (d.online ? '' : ' ot-offline') }, [
			devCell, rateCell, todayCell, monthCell, totalCell, actCell
		]);
	},

	updateTable: function() {
		var tbody = document.getElementById('ot-device-rows');
		if (!tbody) return;
		var list = this.getFilteredDevices();
		while (tbody.firstChild) tbody.removeChild(tbody.firstChild);
		if (!list.length) {
			tbody.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'colspan': 6 }, [
					E('div', { 'class': 'ot-empty' }, [
						this.status && this.status.devices && this.status.devices.length ?
							'没有符合筛选条件的设备' :
							'暂无设备数据。请让局域网设备通过本路由器访问网络，采集器会自动发现并统计流量。'
					])
				])
			]));
			return;
		}
		var maxToday = 0;
		for (var i = 0; i < list.length; i++)
			maxToday = Math.max(maxToday, (list[i].rx_today || 0) + (list[i].tx_today || 0));
		for (var j = 0; j < list.length; j++)
			tbody.appendChild(this.makeDeviceRow(list[j], maxToday, this.showSources));
	},

	refresh: function() {
		return fetchStatus().then(L.bind(function(st) {
			this.status = st;
			this.error = null;
			this.lastUpdate = Date.now();
			this.showSources = !!(st && (st.has_agents || (Array.isArray(st.nodes) && st.nodes.length > 1)));
			this.updateSummary(st);
			this.updateTable();
		}, this)).catch(L.bind(function(e) {
			this.error = (e && e.message) ? e.message : String(e);
			var stEl = document.getElementById('ot-state');
			if (stEl) stEl.textContent = '获取数据失败: ' + this.error;
		}, this));
	},

	handleReset: function(key, name, ev) {
		var label = (key === 'all') ? '全部设备' : (name || key);
		if (!window.confirm('确定要重置“' + label + '”的流量统计吗？\n当天的统计和设备列表会保留，累计/今日/本月流量将清零。'))
			return;
		fs.exec(MONITOR, ['reset', key]).then(L.bind(function() {
			ui.addNotification(null, E('p', {}, ['已提交重置请求：' + label + '，稍后自动刷新。']), 'info');
			window.setTimeout(L.bind(function() { this.refresh(); }, this), 6500);
		}, this)).catch(function(e) {
			ui.addNotification(null, E('p', {}, ['重置失败：' + ((e && e.message) || e)]), 'error');
		});
		ev.target.blur();
	},

	handleResetAll: function(ev) {
		this.handleReset('all', '全部设备', ev);
	},

	handleExportCsv: function() {
		var list = this.getFilteredDevices();
		var lines = [];
		lines.push(['设备名称', 'IP 地址', 'MAC 地址', '状态', '来源节点', '当前下载(B/s)', '当前上传(B/s)',
			'今日下载(字节)', '今日上传(字节)', '本月下载(字节)', '本月上传(字节)',
			'累计下载(字节)', '累计上传(字节)', '首次发现', '最近活跃'].map(csvCell).join(','));
		for (var i = 0; i < list.length; i++) {
			var d = list[i];
			lines.push([
				d.hostname || '', d.ip || '', d.mac || '', d.online ? '在线' : '离线',
				(d.sources || []).join(' / '),
				Math.round(d.rx_rate || 0), Math.round(d.tx_rate || 0),
				d.rx_today || 0, d.tx_today || 0,
				d.rx_month || 0, d.tx_month || 0,
				d.rx_total || 0, d.tx_total || 0,
				formatTime(d.first_seen), formatTime(d.last_active || d.last_seen)
			].map(csvCell).join(','));
		}
		var blob = new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
		var url = URL.createObjectURL(blob);
		var a = document.createElement('a');
		var d = new Date();
		a.href = url;
		a.download = 'op-traffic-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) +
			'-' + pad2(d.getHours()) + pad2(d.getMinutes()) + '.csv';
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		window.setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
	},

	render: function() {
		var self = this;
		var css = [
			'.ot-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:14px 0 18px}',
			'.ot-card{background:var(--background-color-high,#fff);border:1px solid var(--border-color-medium,#d9d9d9);border-radius:6px;padding:12px 14px;box-shadow:0 1px 2px rgba(0,0,0,.05)}',
			'.ot-card-title{font-size:12px;color:var(--text-color-medium,#666);margin-bottom:6px}',
			'.ot-card-val{font-size:20px;font-weight:600;line-height:1.25;color:var(--text-color-high,#222)}',
			'.ot-card-sub{font-size:12px;color:var(--text-color-low,#777);margin-top:4px;line-height:1.5}',
			'.ot-rx{color:var(--primary-color-high,#0969da);font-variant-numeric:tabular-nums}',
			'.ot-tx{color:var(--success-color-low,#1a7f37);font-variant-numeric:tabular-nums}',
			'.ot-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}',
			'.ot-toolbar input.cbi-input-text{width:220px;max-width:100%}',
			'.ot-toolbar input.cbi-input-text,.ot-toolbar select.cbi-input-select{background-color:var(--background-color-high,#fff);color:var(--text-color-high,#222);border-color:var(--border-color-high,#ccc)}',
			'.ot-toolbar input.cbi-input-text::placeholder{color:var(--text-color-medium,#777)}',
			'.ot-state{font-size:12px;color:var(--text-color-medium,#666);margin-left:auto}',
			'.ot-table-wrap{overflow-x:auto}',
			'.ot-table{width:100%;min-width:720px}',
			'.ot-table tbody tr:hover{background-color:var(--background-color-low,#f5f5f5)}',
			'.ot-dev-name{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
			'.ot-dev-sub{font-size:12px;color:var(--text-color-medium,#777);margin-top:3px}',
			'.ot-mono{font-family:var(--font-mono,monospace);font-size:11px}',
			'.ot-dot{display:inline-block;width:9px;height:9px;border-radius:50%;flex:0 0 auto}',
			'.ot-dot.online{background:var(--success-color-high,#1a7f37);box-shadow:0 0 0 3px rgba(var(--success-color-high-rgb,0,172,89),.16)}',
			'.ot-dot.offline{background:var(--text-color-low,#999)}',
			'.ot-badge{font-size:11px;padding:1px 6px;border-radius:10px;font-weight:normal}',
			'.ot-badge.online{background:rgba(var(--success-color-high-rgb,0,172,89),.12);color:var(--success-color-low,#1a7f37)}',
			'.ot-badge.offline{background:var(--background-color-low,#eee);color:var(--text-color-medium,#777)}',
			'.ot-bar{height:4px;background:var(--border-color-low,#eaeef2);border-radius:2px;margin-top:5px;overflow:hidden;min-width:80px}',
			'.ot-bar-fill{height:100%;background:linear-gradient(90deg,var(--primary-color-high,#58a6ff),var(--primary-color-medium,#0969da));border-radius:2px}',
			'.ot-offline{opacity:.68}',
			'.ot-empty{padding:18px 8px;color:var(--text-color-medium,#777);text-align:center}',
			'.ot-col-rate,.ot-col-today,.ot-col-month,.ot-col-total{white-space:nowrap;font-variant-numeric:tabular-nums}',
			':root[data-darkmode="true"] .ot-card{background:var(--background-color-medium,#282828);box-shadow:0 1px 3px rgba(0,0,0,.35)}',
			':root[data-darkmode="true"] .ot-tx{color:var(--success-color-high,#00a66c)}',
			':root[data-darkmode="true"] .ot-badge.online{background:rgba(var(--success-color-high-rgb,0,166,108),.18);color:var(--success-color-high,#00a66c)}',
			':root[data-darkmode="true"] .ot-dot.online{background:var(--success-color-high,#00a66c);box-shadow:0 0 0 3px rgba(var(--success-color-high-rgb,0,166,108),.22)}',
			':root[data-darkmode="true"] .ot-offline{opacity:.58}',
			'.ot-nodes{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:-2px 0 10px;font-size:12px}',
			'.ot-node{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border:1px solid var(--border-color-medium,#d9d9d9);border-radius:10px;background:var(--background-color-low,#f5f5f5);color:var(--text-color-medium,#666);line-height:1.5}',
			'.ot-node::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--success-color-high,#1a7f37);flex:0 0 auto}',
			'.ot-node.offline{color:var(--text-color-low,#999)}',
			'.ot-node.offline::before{background:var(--error-color-high,#d15653)}',
			'.ot-src{font-size:10px;line-height:1.4;padding:1px 6px;border-radius:8px;border:1px solid var(--border-color-medium,#d9d9d9);background:var(--background-color-low,#f5f5f5);color:var(--text-color-medium,#666);white-space:nowrap;font-weight:normal}',
			':root[data-darkmode="true"] .ot-node,:root[data-darkmode="true"] .ot-src{background:var(--background-color-medium,#282828);border-color:var(--border-color-medium,#444)}',
			'@media (max-width:820px){',
				'.ot-nodes{font-size:11px;gap:4px;margin:0 0 8px}',
				'.ot-node{padding:1px 6px}',
				'.ot-src{font-size:9px;padding:0 5px}',
				'.ot-cards{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0 14px}',
				'.ot-card{padding:10px 12px}',
				'.ot-card-title{font-size:11px;margin-bottom:4px}',
				'.ot-card-val{font-size:17px;line-height:1.25}',
				'.ot-card-sub{font-size:11px;margin-top:3px;line-height:1.45}',
				'.ot-toolbar{gap:6px;align-items:stretch;margin-bottom:8px}',
				'.ot-toolbar input.cbi-input-text{flex:1 1 100%;width:100%;height:34px;padding:5px 8px}',
				'.ot-toolbar select.cbi-input-select{flex:1 1 calc(50% - 3px);width:auto;min-width:0;max-width:none;height:34px;padding:4px 6px}',
				'.ot-toolbar .btn{flex:1 1 auto;padding:4px 10px;line-height:1.8em;white-space:normal}',
				'.ot-state{flex:1 1 100%;margin-left:0;line-height:1.6;word-break:break-word}',
				'.ot-table-wrap{overflow-x:visible}',
				'.ot-table{display:block;width:100%;min-width:0;margin-bottom:0}',
				'.ot-table thead{display:none}',
				'.ot-table tbody{display:flex;flex-direction:column;gap:10px}',
				'.ot-table tr{position:relative;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px;margin:0;padding:12px;border:1px solid var(--border-color-medium,#d9d9d9);border-radius:8px;background:var(--background-color-high,#fff);box-shadow:0 1px 2px rgba(0,0,0,.05)}',
				':root[data-darkmode="true"] .ot-table tr{background:var(--background-color-medium,#282828);box-shadow:0 1px 3px rgba(0,0,0,.35)}',
				'.ot-table .td{display:block;width:auto;padding:0;border-top:none!important;text-align:left!important}',
				'.ot-table td.ot-col-device{grid-column:1 / -1;padding-right:52px;min-width:0}',
				'.ot-table td.ot-col-action{position:absolute;top:10px;right:10px;width:auto;padding:0}',
				'.ot-table td.ot-col-action .btn{padding:3px 10px;font-size:12px}',
				'.ot-table td[data-label]::before{content:attr(data-label);display:block;font-size:11px;font-weight:600;color:var(--text-color-medium,#777);margin-bottom:3px;line-height:1.3}',
				'.ot-table td.ot-col-rate,.ot-table td.ot-col-today,.ot-table td.ot-col-month,.ot-table td.ot-col-total{white-space:nowrap;min-width:0}',
				'.ot-dev-name{gap:5px;flex-wrap:wrap}',
				'.ot-dev-name strong{word-break:break-word}',
				'.ot-dev-sub{word-break:break-all;line-height:1.5}',
				'.ot-badge{display:inline-block}',
				'.ot-bar{min-width:0;width:100%}',
				'.ot-table td[colspan]{grid-column:1 / -1}',
				'.ot-empty{padding:20px 12px}',
				'.cbi-map-descr{font-size:12px;line-height:1.6}',
			'}',
			'@media (max-width:360px){',
				'.ot-cards{grid-template-columns:1fr}',
				'.ot-toolbar select.cbi-input-select{flex:1 1 100%}',
				'.ot-toolbar .btn{flex:1 1 calc(50% - 3px)}',
			'}'
		];

		var cards = E('div', { 'class': 'ot-cards' }, [
			E('div', { 'class': 'ot-card' }, [
				E('div', { 'class': 'ot-card-title' }, ['设备总数 / 在线']),
				E('div', { 'class': 'ot-card-val' }, [
					E('span', { id: 'ot-devices' }, ['-']), ' / ',
					E('span', { id: 'ot-online' }, ['-'])
				]),
				E('div', { 'class': 'ot-card-sub' }, ['当前实时速度']),
				E('div', { 'class': 'ot-card-sub' }, [
					E('span', { 'class': 'ot-rx', id: 'ot-rx-rate' }, ['-']), '  ',
					E('span', { 'class': 'ot-tx', id: 'ot-tx-rate' }, ['-'])
				])
			]),
			E('div', { 'class': 'ot-card' }, [
				E('div', { 'class': 'ot-card-title' }, ['今日流量']),
				E('div', { 'class': 'ot-card-val ot-rx' }, [
					'↓ ', E('span', { id: 'ot-rx-today' }, ['-'])
				]),
				E('div', { 'class': 'ot-card-sub' }, [
					E('span', { 'class': 'ot-tx' }, ['↑ ', E('span', { id: 'ot-tx-today' }, ['-'])])
				])
			]),
			E('div', { 'class': 'ot-card' }, [
				E('div', { 'class': 'ot-card-title' }, ['本月流量']),
				E('div', { 'class': 'ot-card-val ot-rx' }, [
					'↓ ', E('span', { id: 'ot-rx-month' }, ['-'])
				]),
				E('div', { 'class': 'ot-card-sub' }, [
					E('span', { 'class': 'ot-tx' }, ['↑ ', E('span', { id: 'ot-tx-month' }, ['-'])])
				])
			]),
			E('div', { 'class': 'ot-card' }, [
				E('div', { 'class': 'ot-card-title' }, ['累计流量']),
				E('div', { 'class': 'ot-card-val ot-rx' }, [
					'↓ ', E('span', { id: 'ot-rx-total' }, ['-'])
				]),
				E('div', { 'class': 'ot-card-sub' }, [
					E('span', { 'class': 'ot-tx' }, ['↑ ', E('span', { id: 'ot-tx-total' }, ['-'])])
				])
			])
		]);

		var toolbar = E('div', { 'class': 'ot-toolbar' }, [
			E('input', {
				'class': 'cbi-input-text', 'type': 'text', 'placeholder': '搜索 名称 / IP / MAC',
				'input': function(ev) { self.searchText = ev.target.value; self.updateTable(); }
			}),
			E('select', {
				'class': 'cbi-input-select',
				'change': function(ev) { self.filterMode = ev.target.value; self.updateTable(); }
			}, [
				E('option', { value: 'all' }, ['全部设备']),
				E('option', { value: 'online' }, ['仅在线']),
				E('option', { value: 'offline' }, ['仅离线'])
			]),
			E('select', {
				'class': 'cbi-input-select',
				'change': function(ev) { self.sortBy = ev.target.value; self.updateTable(); }
			}, [
				E('option', { value: 'today' }, ['按今日流量排序']),
				E('option', { value: 'rate' }, ['按当前速度排序']),
				E('option', { value: 'month' }, ['按本月流量排序']),
				E('option', { value: 'total' }, ['按累计流量排序']),
				E('option', { value: 'last' }, ['按最近活跃排序']),
				E('option', { value: 'name' }, ['按名称排序'])
			]),
			E('button', { 'class': 'btn cbi-button cbi-button-action', 'click': function(ev) { self.refresh(); ev.target.blur(); } }, ['刷新']),
			E('button', { 'class': 'btn cbi-button cbi-button-neutral', 'click': function(ev) { self.handleExportCsv(); ev.target.blur(); } }, ['导出 CSV']),
			E('button', { 'class': 'btn cbi-button cbi-button-negative', 'click': function(ev) { self.handleResetAll(ev); } }, ['重置全部统计']),
			E('span', { 'class': 'ot-state', id: 'ot-state' }, ['正在加载...'])
		]);

		var nodesBar = E('div', { 'class': 'ot-nodes', 'id': 'ot-nodes', 'style': 'display:none' }, []);

		var table = E('div', { 'class': 'ot-table-wrap' }, [
			E('table', { 'class': 'table ot-table' }, [
				E('thead', {}, [
					E('tr', { 'class': 'tr table-titles' }, [
						E('th', { 'class': 'th' }, ['设备']),
						E('th', { 'class': 'th right' }, ['当前速率']),
						E('th', { 'class': 'th right' }, ['今日']),
						E('th', { 'class': 'th right ot-col-month' }, ['本月']),
						E('th', { 'class': 'th right ot-col-total' }, ['累计']),
						E('th', { 'class': 'th right' }, ['操作'])
					])
				]),
				E('tbody', { id: 'ot-device-rows' }, [
					E('tr', { 'class': 'tr' }, [
						E('td', { 'class': 'td', 'colspan': 6 }, [
							E('div', { 'class': 'ot-empty' }, ['正在加载设备流量数据...'])
						])
					])
				])
			])
		]);

		var v = E('div', { 'class': 'cbi-map' }, [
			E('style', { 'type': 'text/css' }, [css.join('\n')]),
			E('h2', {}, ['设备流量监控']),
			E('div', { 'class': 'cbi-map-descr' }, [
				'实时监控 OpenWrt 局域网内所有设备的下载/上传流量、速率以及今日/本月/累计用量。数据由 nftables 逐设备转发计数采集，定期保存到路由器。'
			]),
			cards,
			toolbar,
			nodesBar,
			table
		]);

		// The view element is inserted into the document after render() returns,
		// so fill the dynamic parts on the next tick.
		window.setTimeout(L.bind(function() {
			if (this.status) {
				this.showSources = !!(this.status.has_agents || (Array.isArray(this.status.nodes) && this.status.nodes.length > 1));
				this.updateSummary(this.status);
				this.updateTable();
			} else {
				var stateNode = document.getElementById('ot-state');
				if (stateNode) stateNode.textContent = '加载失败: ' + (this.error || '未知错误');
			}
		}, this), 0);

		poll.add(L.bind(function() {
			return this.refresh();
		}, this), 3);

		return v;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
