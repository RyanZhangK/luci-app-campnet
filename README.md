# luci-app-campnet

[![License: WTFPL](https://img.shields.io/badge/License-WTFPL-brightgreen.svg)](LICENSE)

面向 ImmortalWrt / OpenWrt（LuCI2 JS）的**校园网 Portal 自动认证**插件：
断线自动重连、多线路多播均衡（带宽叠加）、原生 LuCI 三页交互界面。

> 认证算法在**肇庆学院锐捷 eportal**（网关 `10.0.1.51`）上完成真机实测；
> `ruijie`（axe_bras / webauth.do）与 `eportal` 两种门户均内置，可自动探测。

---

## 功能

| 模块 | 说明 |
|---|---|
| 自动认证 | `auto` 模式按被劫持页面特征自动识别门户类型（eportal / axe_bras）；认证成功后自动保活 |
| 断线自动重连 | 每条线路独立探测，在识别到登录页后尝试认证。默认检查间隔 60 秒。 |
| 多线路均衡 | 每条线路一条独立会话，`mwan3` 负载均衡；多线程下载/测速可叠加带宽 |
| 账号与线路分离 | **账号**是身份（学号/密码），**线路**是会话；一条线路绑定一个账号，账号数与单账号的线路数**都不设上限** |
| 状态 | 纯展示、8 秒自动刷新：总状态横幅 + 线路表 + 门户回传的实名信息（姓名/学号/用户组/余额） |
| 帐密安全 | 存 `/etc/campnet/.config`（0600），**不进 uci、不进 Git** |
| 版本检查 | 设置 →「关于」页签显示版本，可一键比对 GitHub 最新 tag |
| 日志 | `/var/log/campnet/campnet.log`，行数轮转；写入前对密码/queryString/mac 等脱敏 |

> **带宽叠加的前提**：mwan3 是 per-flow 均衡，只有**多线程/多连接**场景才叠加；
> 单线程下载不会变快。另外要叠加，各线路的 `mwan3 metric` 必须填同一个值
> （mwan3 只采用 metric 最小的那批成员，不同值等于只做故障切换）。

---

## 安装

### 方式一：LuCI feed（推荐）

```bash
ln -s "$PWD" <immortalwrt>/feeds/luci/applications/luci-app-campnet
./scripts/feeds update -i && ./scripts/feeds install -a
make menuconfig      # LuCI → Applications → luci-app-campnet（*）
make package/luci-app-campnet/compile
```

### 方式二：放进源码树

把本目录放到 `<immortalwrt>/package/custom/luci-app-campnet`，并把 Makefile 里的
`include ../../luci.mk` 改成 `include $(TOPDIR)/feeds/luci/luci.mk`。

依赖：`luci-base curl ip-full jsonfilter mwan3`（仅多线路均衡需要 mwan3）。

装好后访问 **LuCI → 服务 → 校园网认证 CampNet**。

---

## 快速上手

1. **设置 → 账号**：填账号名（例如 `main`）→ 点「添加」。
2. 点该行右边的 **「帐密」** → 填学号与密码 → 确定。
3. **设置 → 线路**：默认已有一条 `wan` 线路（复用物理 WAN）。点「编辑」把「归属账号」选好。
4. 点页面底部的 **「保存并应用」**。之后 keeper 每 `保活周期` 秒自动保活。

> 页面上**没有**「立即登录」「重建线路」这类动作按钮 —— 保存并应用会重载服务、
> 重跑一次线路编排并重启全部 keeper，而 keeper 起来的第一件事就是探测并登录。
> 所以「保存并应用」本身就等于「立即生效」。

要**叠加带宽**时：再加一条线路，`类型` 选 `macvlan`（独立设备 + 独立 MAC），
归属同一个账号，并把两条线路的 `mwan3 metric` 填成同一个值（默认都是 10）。

---

## 界面

三个页面都是**纯展示或纯配置**，交互一律交给 LuCI 通用的「保存 / 保存并应用 / 重置」。

### 状态（纯展示，无任何按钮）
首屏横幅直接回答"现在通不通网"，下面只有两个指标：**在线线路 x / y** 和 **最后更新时刻**，
每 8 秒自动刷新（页面切到后台时暂停）。停用的线路不计入分母，另有计数单独提示。
再往下是线路表（线路 / 归属账号 / 设备 / 状态 / IP —— 「最近结果」挂在状态徽标上，鼠标悬停可见）
和账号的**门户实名信息**（姓名、学号、用户组、余额，由校园网门户回传）。
排障信息（网关、模式、keeper 数、版本）沉在页尾的「诊断信息」里。

### 设置（四个页签）
- **账号**：表格。行内改启用开关，行末「帐密」开弹窗（用户名回填，密码留空即不修改），
  「删除」会级联删掉该账号名下的线路与已存凭据。表尾输入名字即可新增。
- **线路**：表格。行内改启用开关，「编辑」弹窗里配置归属账号、类型、
  macvlan MAC、mwan3 metric/权重、默认路由 metric 与短名 —— 类型切换时只显示相关字段。
- **认证参数**：常用的在「基本」；锐捷表单字段与超时等收在「展开高级参数」后面。
  这个开关只是本地显示偏好，**不写 uci、不触发服务重启**。
- **关于**：版本、检查更新、项目主页。

> **提交语义只有一种**：包括帐密在内的所有改动都先记在页面上，
> 点底部「保存并应用」时一次性落盘。改动未提交时 LuCI 菜单会亮出「未保存的更改」角标。

### 日志
行数、级别（INFO / WARN / ERROR）、线路三个筛选项**都在后端生效**（先过滤再取最近 N 条），
**最新在最上**，三个下拉改动即刻重取，可选 5 秒自动刷新。

---

## 命令行

```sh
campnet status [-j]                      # 状态（-j 输出 JSON）
campnet auth [all|<线路>] [--force]       # 立即登录
campnet portal [线路]                     # 查看门户回传的实名信息
campnet line {list|add|del}              # 线路管理
campnet account {list|add|del}           # 账号管理
campnet secret set <学号> <密码> [账号]    # 写帐密（密码写 "-" 则从 stdin 读，不进 argv）
campnet secret show [账号]                # 查看是否已配置（脱敏）
campnet secret del <账号>                 # 删除某账号的帐密分节
campnet test [线路]                       # 连通性自检
campnet dial {setup|teardown|status}     # 线路编排（建/删 macvlan 与 mwan3）
campnet log [行数]
campnet version | checkupdate            # 版本 / 检查更新
/etc/init.d/campnet {start|stop|restart|enable|disable}
```

---

## 配置参考（uci `campnet`）

### `settings`
`enabled`、`auth_mode`(auto|ruijie|eportal)、`gateway`(默认 10.0.1.51)、`probe_url`、
`check_interval`(60s)、`max_retry`/`retry_delay`、`dial_on_start`、`uplink`(auto)、
`track_ips`；高级项：`wlanacname`、`pageid`、`templatetype`、`vlan`、`auth_type`、
`auth_host`/`server_ip`、`poll_max`/`poll_interval`、curl 超时。

> 「展开高级参数」**不在这个列表里** —— 它是纯显示偏好，存在浏览器 `localStorage`。
> 早期版本把它写成 uci 选项，勾一下就会触发 `procd` reload，把所有认证 keeper 重启一遍。

### `account`（身份）
| 选项 | 说明 |
|---|---|
| `enabled` | 是否启用该账号 |

### `line`（会话）
| 选项 | 说明 |
|---|---|
| `enabled` | 是否启用该线路 |
| `account` | **必填**，归属账号 |
| `type` | `wan`=复用已有网络接口；`macvlan`=自建独立设备 |
| `iface` | `type=wan` 时使用哪个网络接口 |
| `macaddr` | `type=macvlan` 的设备 MAC，留空自动生成并固化 |
| `metric` / `weight` | mwan3 成员指标与权重（**要均衡则各线路 metric 必须相同**） |
| `route_metric` | 默认路由 metric，须大于主 wan 的 0（默认 20） |
| `ifbase` | 可选，手工指定短名（影响设备名 `campnet_<ifbase>`） |

- **账号数与单账号的线路数都没有上限**（v1.0.x 的「每账号最多 2 条」已移除）；
  ≥2 条可用线路才会注入 mwan3 均衡。
- 短名由线路名派生且总长 ≤13 字节（mwan3 链名上限）；超长时自动取「前 2 位 + 3 位哈希」，
  撞车会明确报错而不是静默共用。
- **账号名与线路名共用一个命名空间**（uci section id 全局唯一），不能重名。
- 删账号会**级联删除**它名下的线路段与已存凭据；被删线路的 macvlan 设备、防火墙与
  mwan3 条目由下一次线路编排自动回收。

### 帐密
`/etc/campnet/.config`（0600）：`[default]` = `main` 账号；`[account:<id>]` = 其它账号。
仓库自带的 `.config.default` 是**空占位**，不含任何真实凭据。

---

## 常见问题

**认证一直失败？**
先看「插件日志」。若是 `auto` 探测出的门户类型不对，到「设置 → 基本」手动指定
`eportal` 或 `ruijie`；再不行就抓一次门户页面的表单，把字段填进「高级」。

**加了第二条线路，但速度没变？**
① 单线程下载本来就不会叠加；② 检查两条线路的 `mwan3 metric` 是否相同；
③ 学校可能限制同一账号的并发会话数（插件本身不设上限，但在日志里能看到门户的拒绝）。

**改了设置没生效？**
设置页的所有改动（包括帐密）都要点底部「保存并应用」才落盘。改动未提交时
LuCI 左上角菜单会亮出「未保存的更改」角标，点它可以查看 diff 或撤销。

**线路的 IP 会变？**
校园网 DHCP 租约较短时 IP 可能变化，会话随之失效，keeper 会在下一个周期自动重登。
想更快恢复就把「保活周期」调小。

**从旧版本升级后配置会不会丢？**
不会。首次启动会自动把 v0.x 的「账号即线路」配置迁移成新模型，
macvlan 设备名与已有的 mwan3 配置都保持不变。

---

## 说明

- 界面文案是**中文源文**（`_('中文')` 直接内联），没有单独维护 `.po` 翻译目录 ——
  面向中文用户场景够用；若要出多语言版本需要改为英文源文 + 翻译。
- 仓库只含插件本体。开发期的设计笔记、静态检查脚本与本地配置样例
  不进版本库（见 `.gitignore`）。
- 前端是**自定义 LuCI 视图**（不用 `form.Map` / `form.GridSection`），因为本插件的
  数据模型和 CBI 对不上：账号↔线路是引用关系（删账号要级联）、凭据存在 uci 之外、
  设备名由 section id 派生。配置读写走 `uci.js`，提交仍由视图基类默认的
  `handleSaveApply` 完成，所以「未保存的更改」角标、diff 弹窗与带 rollback 的
  apply 流程都还是 LuCI 原生那一套。
  三页共用的部件（RPC 声明、状态徽标、错误态、模态、轮询）在
  `view/campnet/common.js`。

## 安全

- 帐密只存 `/etc/campnet/.config`（0600），**不写入 uci、不提交进仓库**；
  仓库里的 `.config.default` 是空占位模板。
- 日志对所有请求体脱敏（`passwd`/`password`/`userId`/`queryString`/`mac`/`wlanuserip`/`distoken` → `***`）。
- cookie 文件按**线路**隔离在 `/tmp`。

## License

[WTFPL 2.0](LICENSE) —— DO WHAT THE FUCK YOU WANT TO PUBLIC LICENSE.

### 门户认证与外网探测

总览中的「门户认证」显示 ePortal 返回的账号和接口 IP 是否与配置一致。「外网探测」显示绑定该接口请求探针时能否收到 HTTP 204。外网探测失败时，已有匹配会话会保留。门户持续等待、账号不匹配或缺少登录页特征时，保活进程等待下次检查，不自动切换协议提交凭据。仅支持 webauth.do 的线路可能显示「身份未确认」且外网正常。

在多线路环境中，keeper 从 mwan3 的接口规则识别成员路由表，确认默认网关后为 campnet_ 开头的副接口配置 IPv4 优先级 1998 的运行时规则。规则同时限定本机源 IP 和绑定的输出设备，随保活进程检查和清理。可用 `ip -4 rule show pref 1998` 检查。插件不固定表号。

`campnet status -j` 的 online 统计探针成功线路，authenticated 统计门户身份匹配线路。每条线路新增 internet 和 last_ok 字段，后者是最近一次成功探测的 Unix 时间戳。

当副线路连续两轮外网探测成功、mwan3 跟踪器在线、策略状态仍离线时，keeper 会调用一次 mwan3 ifup 刷新该成员。状态恢复前不会重复刷新。
