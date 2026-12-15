#!/bin/sh
# 在每次保活之后采集一次。接口变化或计数器回退时清空旧历史。
# 只在 tmpfs 保存时间、设备名、收发字节和 RTT，不写闪存。
sample_metrics() {
	local line="$1" dev="$2" dir file tmp stamp now rx tx target rtt
	case "$dev" in ''|*[!a-zA-Z0-9_.-]*) return ;; esac
	dir="/sys/class/net/$dev/statistics"
	read -r rx < "$dir/rx_bytes" || return
	read -r tx < "$dir/tx_bytes" || return
	read -r stamp _ < /proc/uptime
	now=${stamp%.*}
	mkdir -p "$CAMP_STATE_DIR" || return
	file="$CAMP_STATE_DIR/$line.metrics"
	tmp=$(mktemp "$file.XXXXXX") || return
	target=${S_TRACK_IPS%% *}
	rtt=-
	case "$target" in ''|*[!0-9.]*) target=1.1.1.1 ;; esac
	if [ "$INTERNET" = ok ]; then
		rtt=$(ping -4 -I "$dev" -c 1 -W 1 "$target" 2>/dev/null |
			awk -F' = ' '/min\/avg\/max/ {split($2,a,"/"); print a[2]}')
	fi
	# 环形窗口内每 30 秒最多一条记录。使用单调时钟，不受开机校时影响。
	{ [ ! -f "$file" ] || cat "$file"; } | awk -v now="$now" -v dev="$dev" -v rx="$rx" -v tx="$tx" '
		$2==dev && $1>=now-3600 && $1<=now && $3+0<=rx+0 && $4+0<=tx+0 {
			if (!first || $1>=last+30) {print; first=1; last=$1}
		}' > "$tmp"
	printf '%s %s %s %s %s %s\n' "$now" "$dev" "$rx" "$tx" "${rtt:--}" "$target" >> "$tmp"
	mv "$tmp" "$file"
}
