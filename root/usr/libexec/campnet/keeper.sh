#!/bin/sh
# ============================================================
# keeper.sh —— 每条线路一个保活循环（procd 实例）
# 用法: keeper.sh --line <线路名> [--interval <秒>]
# 逻辑：周期性探测该线路 → 需要认证时自动登录 → 更新状态 → 睡眠。
# 注意：保活的单位是**线路**而不是账号 —— 同一账号可以挂两条线路，
#       各自是独立会话，必须独立探测/登录。
# ============================================================

CAMP_LIB=/usr/libexec/campnet/lib.sh
[ -f "$CAMP_LIB" ] || CAMP_LIB="$(dirname "$0")/lib.sh"
. "$CAMP_LIB" || { echo "keeper: 无法加载 $CAMP_LIB" >&2; exit 1; }
. "$(dirname "$0")/ruijie.sh"
. "$(dirname "$0")/eportal.sh"

. "$(dirname "$0")/metrics.sh"

LINE=""
INTERVAL=""

while [ "$#" -gt 0 ]; do
	case "$1" in
		--line) LINE="$2"; shift 2 ;;
		--account) LINE="$2"; shift 2 ;;   # 兼容旧参数名
		--interval) INTERVAL="$2"; shift 2 ;;
		*) shift ;;
	esac
done

[ -n "$LINE" ] || { echo "keeper: 缺少 --line" >&2; exit 1; }

# 干净退出（procd stop / TERM）
trap 'exit 0' TERM INT HUP
trap 'drop_bound_route; [ "$LOGIN_OWNER" != 1 ] || lock_release "login-$LINE"' EXIT

drop_bound_route() {
	[ -n "$PIN_TABLE" ] || return 0
	ip -4 rule del pref 1998 from "$PIN_IP/32" oif "$PIN_DEV" lookup "$PIN_TABLE" 2>/dev/null
	PIN_TABLE=""
}

# mwan3 的 iif 规则给出当前成员表号。仅匹配本机显式绑副接口的 IPv4 套接字。
sync_bound_route() {
	local dev="$1" addr="$2" rules table
	case "$dev" in campnet_*) ;; *) drop_bound_route; return ;; esac
	[ -n "$addr" ] || { drop_bound_route; return; }
	rules=$(ip -4 rule show)
	table=$(printf '%s\n' "$rules" | awk -v d="$dev" '
		$4=="iif" && $5==d && $6=="lookup" && $7~/^[0-9]+$/ && $1+0==1000+$7 {print $7;exit}')
	if [ -z "$table" ] || ! ip -4 route show table "$table" default dev "$dev" | grep -q '^default via '; then
		drop_bound_route
		return
	fi
	if [ "$PIN_TABLE:$PIN_DEV:$PIN_IP" != "$table:$dev:$addr" ]; then
		drop_bound_route
	fi
	if printf '%s\n' "$rules" | awk -v d="$dev" -v a="$addr" -v t="$table" '
		$1=="1998:" && $3==a && $4=="oif" && $5==d && $6=="lookup" && $7==t {found=1}
		END{exit !found}'; then
		return
	fi
	if ip -4 rule add pref 1998 from "$addr/32" oif "$dev" lookup "$table"; then
		PIN_TABLE=$table; PIN_DEV=$dev; PIN_IP=$addr
	else
		log WARN "keeper[$LINE] 无法绑定副线路路由表"
	fi
}

# 启动时 netifd 和 mwan3 的事件可能交错，跟踪器已在线但策略仍排除副线路。
# 仅在连续两轮探针成功且状态矛盾时重载这一条成员规则，每次异常最多一次。
reconcile_member() {
	local iface="$1" addr="$2" key
	case "$iface" in campnet_*) ;; *) return 0 ;; esac
	key="$iface:$addr"
	if [ -z "$addr" ] || [ "$INTERNET" != ok ] ||
	   [ "$(cat "/var/run/mwan3track/$iface/STATUS" 2>/dev/null)" != online ] ||
	   [ "$(cat "/var/run/mwan3/iface_state/$iface" 2>/dev/null)" != offline ]; then
		PENDING_MEMBER=""
		return 0
	fi
	[ "$PENDING_MEMBER" != "done:$key" ] || return 0
	if [ "$PENDING_MEMBER" != "$key" ]; then PENDING_MEMBER="$key"; return 0; fi
	PENDING_MEMBER="done:$key"
	log WARN "keeper[$LINE] 探针与跟踪器均在线，刷新 mwan3 副线路策略"
	mwan3 ifup "$iface" >/dev/null 2>&1 || log WARN "keeper[$LINE] mwan3 副线路刷新失败"
}

# 分片睡眠：ash 在前台子进程（sleep）运行期间不会执行 trap，整段 sleep 120
# 会让 procd stop 等满 5s 超时再 SIGKILL。切成 1 秒一片，停止/重启就能秒退。
nap() {
	local left="${1:-60}" unit="${2:-1}"
	while [ "$left" -gt 0 ]; do
		sleep "$unit"
		left=$((left - unit))
	done
}

log INFO "keeper[线路=$LINE] 启动"

while :; do
	load_settings
	[ "$S_ENABLED" = "1" ] || { drop_bound_route; nap "${INTERVAL:-60}"; continue; }
	[ "$(line_enabled "$LINE")" = "1" ] || { drop_bound_route; nap "${INTERVAL:-60}"; continue; }

	acc=$(line_account "$LINE")
	[ -n "$acc" ] || { drop_bound_route; nap "${INTERVAL:-60}"; continue; }
	[ "$(acct_enabled "$acc")" = "1" ] || { drop_bound_route; nap "${INTERVAL:-60}"; continue; }

	dev=$(line_dev "$LINE")
	sync_bound_route "$dev" "$(dev_ip "$dev")"
	INTERNET=unknown
	if [ "$(line_opt "$LINE" auto_auth)" = 0 ]; then
		# 手动模式仅更新显示状态。与 CLI 手动认证共用同一把线路锁。
		if lock_get "login-$LINE"; then
			LOGIN_OWNER=1
			secret_read "$acc"
			assess_line "$dev"
			save_health "$LINE" "$dev" "$acc"
			lock_release "login-$LINE"
			LOGIN_OWNER=0
		fi
	else
		run_login "$LINE" --keeper
	fi
	reconcile_member "$dev" "$(dev_ip "$dev")"
	sample_metrics "$LINE" "$dev"

	nap "${INTERVAL:-$S_CHECK_INTERVAL}"
done
