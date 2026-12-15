'use strict';
'require view';
'require ui';
'require rpc';
'require view.campnet.common as common';

const bandwidth = rpc.declare({
	object: 'luci', method: 'getRealtimeStats', params: ['mode', 'device'], expect: { result: [] }
});
const login = rpc.declare({object:'luci.campnet', method:'auth', params:['line','force']});
const paths = {
 port:"M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4v2H9v-2H5a2 2 0 0 1-2-2ZM7.5 8v3M10.5 8v3M13.5 8v3M16.5 8v3",
 layers:"m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5",
 down:"M12 3v17M5 13l7 7 7-7",up:"M12 21V4M5 11l7-7 7 7",pulse:"M2 12h5l3-8 4 16 3-8h5",
 ok:"M21.5 12A9.5 9.5 0 1 1 2.5 12a9.5 9.5 0 1 1 19 0ZM8 12l2.7 2.7L16 9.4",
 refresh:"M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5",
 diag:"M3 4h18v13H3zM9 21h6m-3-4v4M6 11h3l2-4 2.5 7 2-4H18",
 right:"m9 5 7 7-7 7",bad:"M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 4h.01",
 more:"M5 12h.05M12 12h.05M19 12h.05"
};

// 线路颜色跟随完整列表的顺序，筛选时保持不变。
const tone = n => n===0?'var(--lake)':n===1?'var(--sea)': 'hsl('+((278+(n-2)*137.5)%360)+',32%,54%)';
const url = page => L.url('admin/services/campnet/' + page);
function node(tag, cls, ...kids) {
	const el = document.createElement(tag);
	if (cls) el.className = cls;
	kids.forEach(k => { if (k != null) el.append(k); });
	return el;
}
const box = (cls,...kids) => node('div',cls,...kids);
const label = (cls,...kids) => node('span',cls,...kids);
function svg(tag, attrs) {
	const s = document.createElementNS('http://www.w3.org/2000/svg',tag);
	Object.keys(attrs).forEach(k=>s.setAttribute(k,attrs[k]));
	return s;
}
function icon(name,cls) {
	const s = svg('svg',{viewBox:'0 0 24 24',class:'cnicon '+(cls||''),'aria-hidden':'true'});
	s.append(svg('path',{d:paths[name],fill:'none',stroke:'currentColor','stroke-width':name==='more'?4:1.8,
		'stroke-linecap':'round','stroke-linejoin':'round'}));
	return s;
}
function button(text,action,symbol) {
	const b=node('button','cbi-button cn-btn',symbol?icon(symbol):null,text);
	b.type='button';
	b.addEventListener('click',action);
	return b;
}
function link(text,href,cls) {
	const a=node('a',cls||'cbi-button cn-btn',text);
	a.href=href;
	return a;
}
function volume(n) {
	let i=0;
	while(n>=1024 && i<4){n/=1024;i++;}
	return n.toFixed(i>1?2:i?1:0)+' '+['B','KiB','MiB','GiB','TiB'][i];
}
function timeText(ts) {
	return +ts>0?new Date(+ts*1000).toLocaleString():'—';
}
function share(l) {
	return l.share!=null && l.share!=='' ? (+l.share).toFixed(1).replace(/\.0$/,'')+'%':'—';
}
function latency(l) {
	return l.rtt && isFinite(+l.rtt) ? (+l.rtt).toFixed(+l.rtt<10?1:0) : '—';
}
function details(rows) {
	return node('table','table cbi-section-table',node('tbody','',...rows.map(([k,v])=>
		node('tr','tr',node('td','td',k),node('td','td',v || '—')))));
}
function diagnose(l) {
	const items=[['线路 / 账号',l.id+' / '+l.account],['网络接口',l.iface+' · '+l.dev],
		['IPv4',l.ip],['MAC',l.mac],['门户认证',common.statusText(l.status)],
		['外网探测',common.statusText(l.internet)],['最近探测',timeText(l.checked)],
		['上次外网可用',timeText(l.last_ok)],['探测目标',l.target],
		['往返延迟',latency(l)==='—'?'未取得响应':latency(l)+' ms'],
		['mwan3 分流比例',share(l)],['优先级 / 权重',l.metric+' / '+l.weight]];
	const msg=l.status==='authenticated'&&l.internet==='failed'
		?'门户身份已确认，外网探测失败。请检查出口路由和分流策略。':l.msg;
	ui.showModal('线路诊断 · '+l.id,[details(items),node('p','',msg||''),
		box('right',link('查看线路日志',url('log')+'#'+encodeURIComponent(l.id)),' ',button('关闭',()=>ui.hideModal()))]);
}
// 使用当前 LuCI 登录用户已有的 netifd 权限，不为插件授予接口写权限。
function switchInterface(l, up, refresh) {
	const object='network.interface.'+l.iface;
	const method=up?'up':'down';
	const title=(up?'连接接口 ':'断开接口 ')+l.iface+'？';
	const warning=up?'接口就绪后，自动保活会在下一个检查周期处理认证。':
		'将中断通过 '+l.iface+' 的连接。若其他线路共用该接口或依赖此上行，也可能暂时离线。此操作不注销门户账号。';
	common.confirm(title,[node('p','',warning)],up?'连接':'断开',!up,async()=>{
		const get=rpc.declare({object,method:'status',reject:true});
		const current=await get();
		if(!up && current.l3_device!==l.dev)throw new Error('接口已变化，请刷新后再试。');
		await rpc.declare({object,method,reject:true})();
		ui.addNotification(null,node('p','',l.iface+' 已提交'+(up?'连接':'断开')+'请求。'),'info');
		window.setTimeout(refresh,1800);
	});
}
function more(l,refresh) {
	const menu=box('',link('编辑线路 / 更换账号',url('settings')+'#line/'+encodeURIComponent(l.id)),
		' ',link('查看日志',url('log')+'#'+encodeURIComponent(l.id)));
	if(l.enabled && L.hasViewPermission() && /^[a-zA-Z0-9_]+$/.test(l.iface) && !['lan','loopback'].includes(l.iface)){
		const b=button(l.ip?'断开接口':'连接接口',()=>switchInterface(l,!l.ip,refresh));
		if(l.ip)b.classList.add('cbi-button-negative');
		menu.append(' ',b);
	}
	ui.showModal('线路操作 · '+l.id,[
		node('p','',l.enabled?'启停单条线路可在「线路绑定」中修改。保存并应用后生效。':'该线路已停用，可在「线路绑定」中启用。'),
		menu,box('right',button('关闭',()=>ui.hideModal()))]);
}

// LuCI bandwidth samples are cumulative byte counters, not rates.
// Ignore counter resets and gaps instead of drawing artificial spikes.
function rates(samples) {
	const out=[];
	for(let i=1;i<samples.length;i++){
		const a=samples[i-1], b=samples[i], dt=b[0]-a[0];
		if(dt<=0||dt>5||b[1]<a[1]||b[3]<a[3])continue;
		out.push({t:b[0],rx:8*(b[1]-a[1])/dt,tx:8*(b[3]-a[3])/dt});
	}
	return out.length?out.filter(p=>p.t>=out[out.length-1].t-60):[];
}
function formatRate(v) {
	if(v==null||!Number.isFinite(v))return ['—','Mbps'];
	const div=v>=1e9?1e9:v>=1e6?1e6:v>0?1e3:1e6;
	return [(v/div).toFixed(1),div===1e9?'Gbps':div===1e3?'Kbps':'Mbps'];
}
function plot(canvas,points,peak,id,tip) {
	const w=canvas.clientWidth,h=canvas.clientHeight;
	if(!w||!h)return;
	const defs=svg('defs',{}),grad=svg('linearGradient',{id,x1:0,y1:0,x2:0,y2:1});
	[0,1].forEach(n=>grad.append(svg('stop',{offset:n,'stop-color':'var(--series)','stop-opacity':n?.015:.24})));
	defs.append(grad);canvas.replaceChildren(defs);tip.hidden=true;
	for(let k of [.1,.5,.95])canvas.append(svg('path',{d:'M0 '+h*k+'H'+w,stroke:'var(--rule)','stroke-dasharray':'3 4'}));
	if(!points.length)return;
	const last=points[points.length-1].t;
	const pts=points.map(p=>({x:3+(w-8)*(60-last+p.t)/60,y:h-3-(h-9)*p.rx/peak,...p}));
	let a=pts[0],d='M'+a.x+' '+a.y;
	for(let p of pts.slice(1)){
		const mid=(p.x+a.x)/2;
		d+=' C'+mid+' '+a.y+' '+mid+' '+p.y+' '+p.x+' '+p.y;
		a=p;
	}
	canvas.append(svg('path',{d:d+' V'+h+' H'+pts[0].x+' Z',fill:'url(#'+id+')'}),
		svg('path',{d,stroke:'var(--series)','stroke-width':2,fill:'none'}));
	// 鼠标联动时只移动标记，不重新生成所有线路的曲线。
	const guide=svg('path',{stroke:'currentColor',opacity:.36,'stroke-dasharray':'3 3'});
	const marker=svg('g',{});
	marker.append(svg('circle',{r:6,fill:'var(--series)',opacity:.19}),
		svg('circle',{r:3.3,fill:'var(--series)',stroke:'Canvas','stroke-width':1}));
	canvas.append(guide,marker);
	return cursor=>{
		const sel=cursor==null?a:pts.reduce((v,p)=>Math.abs(p.x-w*cursor)<Math.abs(v.x-w*cursor)?p:v);
		marker.setAttribute('transform','translate('+sel.x+' '+sel.y+')');
		guide.setAttribute('d',cursor==null?'':'M'+sel.x+' 0V'+h);
		tip.hidden=cursor==null;
		if(cursor==null)return;
		tip.textContent=(last===sel.t?'现在':last-sel.t+' 秒前')+' · '+formatRate(sel.rx).join(' ');
		tip.style.left=cursor>.5?'0':'auto';tip.style.right=cursor>.5?'auto':'0';
	};
}

function selector(title, choices) {
	const el=node('select','cbi-input-select');
	el.setAttribute('aria-label',title);
	el.title=title;
	choices.forEach(([value,text])=>el.add(new Option(text,value)));
	return el;
}

return view.extend({
	load() {
		return common.getStatus().catch(e=>({error:e.message}));
	},
	render(initial) {
		if(!initial || initial.error || !Array.isArray(initial.lines))return common.errorCard(initial?.error||'未取得线路状态');
		const root=box('');root.id='cn-overview';
		const css=node('link');css.rel='stylesheet';css.href=L.resource('view/campnet/overview.css')+'?ui=multi1';
		const summary=box('cn-row'),commands=box('headcmd',link('添加账号',url('settings')+'#new-account'),
			link('添加线路',url('settings')+'#new-line'));
		const grid=box('dashboard'),flow=box('cbi-section block'),feed=box('cbi-section block');
		const account=node('details','cn-sub cbi-section'),info=box('cn-note'),error=box('cn-note warn');
		account.append(node('summary','','门户账号信息'),info);
		const layout=selector('显示方式',[['auto','自动布局'],['cards','详细卡片'],['list','紧凑列表']]);
		const owner=selector('按账号筛选',[['','全部账号']]);
		const healthFilter=selector('按状态筛选',[['','全部状态'],['attention','需关注'],['online','在线'],['off','已停用']]);
		const filters=box('cn-row filters',owner,healthFilter,layout);
		const result=label('muted');
		result.setAttribute('aria-live','polite');
		const toolbar=box('cn-row cn-tools',filters,result);
		const expanded=new Set();
		try {
			const saved=localStorage.getItem('campnet.layout');
			if(['cards','list'].includes(saved))layout.value=saved;
		} catch(e) { /* 浏览器可能禁用本地存储 */ }
		layout.addEventListener('change',()=>{
			try { localStorage.setItem('campnet.layout',layout.value); } catch(e) {}
			renderState();
		});
		function filterLines(){
			renderState();
			sample();
		}
		owner.addEventListener('change',filterLines);
		healthFilter.addEventListener('change',filterLines);
		root.append(css,box('statebar',summary,commands),error,toolbar,grid,box('dashboard lower',flow,feed),account);
		let state=initial, cards=[],cursor=null,reading=false,refreshing=false,logBusy=false;
		const series=new Map(),pending=new Map();
		let compact=false,frame=0;
		function scheduleDraw(){
			if(!frame)frame=requestAnimationFrame(()=>{
				frame=0;
				cards.forEach(c=>c.moveCursor?.(cursor));
			});
		}
		function draw(){
			const samples=cards.map(c=>c.enabled&&c.l.ip?(series.get(c.l.dev)||[]):[]);
			const peak=Math.max(1,...samples.map(points=>Math.max(0,...points.map(p=>p.rx))));
			cards.forEach((c,i)=>{
				const points=samples[i],p=points[points.length-1];
				for(const [el,val] of [[c.rx,p?.rx],[c.tx,p?.tx]]){
					const [n,u]=formatRate(val);el.querySelector('b').textContent=n;el.querySelector('small').textContent=u;
				}
				c.canvas.setAttribute('aria-label',c.l.id+'，最近一分钟下载速率，当前 '+formatRate(p?.rx).join(' '));
				c.moveCursor=plot(c.canvas,points,peak,'cn-area-'+i,c.tip);
				c.moveCursor?.(cursor);
			});
		}
		async function sample(){
			if(reading)return;
			reading=true;
			try{
				const devices=new Set(cards.filter(c=>c.enabled&&c.l.ip&&c.l.dev).map(c=>c.l.dev));
				for(const dev of series.keys())if(!devices.has(dev))series.delete(dev);
				await Promise.all([...devices].map(async dev=>{
					try{series.set(dev,rates(await bandwidth('interface',dev)))}catch(e){series.delete(dev)}
				}));
				draw();
			}finally{reading=false}
		}
		function auth(l){
			if(pending.has(l.id))return;
			pending.set(l.id,{time:Date.now(),ts:l.checked});renderState();
			// An online portal must not receive duplicate credential submissions.
			login(l.id,'').then(r=>{
				if(!r?.ok)throw new Error(r?.msg||'请求未被接受');
				window.setTimeout(refresh,1800);
			}).catch(e=>{
				pending.delete(l.id);renderState();ui.addNotification(null,node('p','',e.message),'error');
			});
		}
		function metric(key,text,unit){
			return box('cn-rate',box('cn-label',icon(key),text),box('ratevalue',node('b','','—'),node('small','',unit)));
		}
		function card(l,i,enabled){
			const ok=enabled&&!!l.ip&&l.internet==='ok',isAuth=!!l.ip&&l.status==='authenticated';
			const stateText=!enabled?'已停用':!l.ip?'无 IP':pending.has(l.id)?'检查中':l.status==='conflict'?'账号不符':ok?'在线':l.internet==='failed'?'外网异常':common.statusText(l.status);
			const head=box('linehead',box('iface',icon(l.type==='wan'?'port':'layers')),
				box('lead',box('cn-row',label('cn-title',l.id),label('ifname',l.dev!==l.id?l.dev:'')),
					box('meta',label('',l.account||'未绑定'),label('sep','·'),label('',l.ip||'无 IPv4'))),
				label('state '+(!enabled?'off':ok&&l.status!=='conflict'?'':'warn'),stateText));
			const rx=metric('down','下载','Mbps'),tx=metric('up','上传','Mbps'),ping=metric('pulse','延迟','ms');
			ping.querySelector('b').textContent=enabled?latency(l):'—';
			ping.title='ICMP · '+(l.target||'等待保活采样')+'，不响应时显示 —';
			const canvas=svg('svg',{role:'img'}),tip=box('tipbox');tip.hidden=true;
			const graph=box('trend',canvas,tip,box('ticks','60 秒前',label('','下载趋势'),'现在'));
			graph.addEventListener('pointermove',e=>{
				const r=canvas.getBoundingClientRect();cursor=(e.clientX-r.left)/r.width;scheduleDraw();
			});
			graph.addEventListener('pointerleave',()=>{cursor=null;scheduleDraw()});
			const check=(pass,txt)=>label('',icon(pass?'ok':'bad',pass?'good':''),txt);
			const health=box('health',check(enabled&&isAuth,enabled?(l.ip?common.statusText(l.status):'等待地址'):'停用'),
				check(ok,enabled&&l.ip?common.statusText(l.internet):'未探测'),label('','分流比例 '+share(l)));
			const canStart=enabled&&!l.ip&&/^[a-zA-Z0-9_]+$/.test(l.iface)&&!['lan','loopback'].includes(l.iface);
			const retry=button(enabled?(canStart?'连接接口':pending.has(l.id)?'检查中…':ok?'重连':'检查并登录'):'启用设置',
				()=>{if(canStart)switchInterface(l,true,refresh);else if(enabled)auth(l);else window.location.href=url('settings')+'#line/'+encodeURIComponent(l.id)},'refresh');
			retry.disabled=pending.has(l.id)||l.status==='authing'||!L.hasViewPermission();
			retry.title='检查当前会话，仅在门户要求认证时提交登录';
			const menu=button('',()=>more(l,refresh),'more');menu.setAttribute('aria-label',l.id+' 更多操作');
			const actions=box('lineactions',retry,button('诊断',()=>diagnose(l),'diag'),menu);
			const el=box('cbi-section block',head,box('rates',rx,tx,ping),graph);
			el.dataset.line=l.id;
			if(compact){
				const toggle=button('',()=>{
					if(expanded.has(l.id))expanded.delete(l.id);
					else expanded.add(l.id);
					update();
				},'right');
				toggle.classList.add('cn-toggle');
				function update(){
					const open=expanded.has(l.id);
					toggle.setAttribute('aria-expanded',String(open));
					toggle.setAttribute('aria-label',(open?'收起':'展开')+' '+l.id+' 的线路操作');
					health.hidden=actions.hidden=!open;
				}
				update();
				el.append(toggle);
			}
			el.append(health,actions);
			el.style.setProperty('--series',tone(i));
			return {l,el,enabled,rx,tx,canvas,tip};
		}

		function sectionTitle(title,sub,action,dest){
			const a=link(action,url(dest),'link');a.append(icon('right'));
			return box('bar',box('cn-row',label('cn-title',title),label('muted',sub)),a);
		}
		function distribution(){
			const seen=new Set(), items=[];
			state.lines.forEach((l,i)=>{
				if(!l.enabled||!l.dev||seen.has(l.dev))return;
				seen.add(l.dev);items.push({l,i});
			});
			const sum=items.reduce((n,{l})=>n+Number(l.bytes||0),0);
			const seconds=Math.max(0,...items.map(({l})=>Number(l.span||0)));
			const windowLabel=seconds>=3500?'近 1 小时':seconds>=60?'最近 '+Math.floor(seconds/60)+' 分钟':'采样中';
			const bar=box('mixbar'),amount=box('amount');
			for(const {l,i} of items){
				const n=Number(l.bytes||0),swatch=node('i');
				swatch.style.background=tone(i);
				if(n>0){
					const seg=label('');seg.style.background=tone(i);seg.style.flex=String(n/sum);bar.append(seg);
				}
				const key=label('cn-row',swatch,l.id);key.title='累计收发 · '+(l.span||0)+' 秒';
				amount.append(key,label('',l.span>0?volume(n):'待采样'),node('strong','',sum&&l.span>0?(100*n/sum).toFixed(1)+'%':'—'));
			}
			flow.replaceChildren(sectionTitle('流量分布',windowLabel,'调整权重','balance'),bar,amount);
			if(!items.length)flow.append(box('muted','暂无启用的线路'));
		}
		async function recent(){
			if(logBusy)return;
			logBusy=true;
			const body=box('activity');
			try {
				const data=await common.getLog(25,'','');
				const rows=(data.log||'').split('\n').reverse().map(s=>
					s.match(/^\[[\d-]+ (\d+:\d+:\d+)\] \[(INFO|ERROR|WARN)\] (.*)$/)).filter(Boolean);
				for(const [,time,level,msg] of rows.slice(0,3)){
					const i=state.lines.findIndex(l=>msg.includes('['+l.id+']')||msg.includes('='+l.id+']'));
					const dot=node('i');dot.style.background=level==='INFO'?(i<0?'var(--gray,#8898aa)':tone(i)):'var(--warn)';
					const clean=common.redact(msg).replace(/^keeper\[线路=([^\]]+)\] 启动$/, '$1 · 自动保活已启动')
						.replace(/^keeper\[([^\]]+)\] /,'$1 · ');
					const text=label(level==='INFO'?'':'warn',clean);
					text.title=text.textContent;
					body.append(box('',node('time','',time),dot,text));
				}
				if(!rows.length)body.append(label('muted','暂无日志'));
			}catch(e){body.append(label('warn','日志读取失败'))}
			finally {logBusy=false}
			feed.replaceChildren(sectionTitle('最近动态','','全部日志','log'),body);
		}
		function renderState(){
			const accounts=state.accounts||[],lines=state.lines;
			const enabledAccounts=new Set(accounts.filter(a=>a.enabled).map(a=>a.id));
			const active=new Set(lines.filter(l=>l.enabled&&enabledAccounts.has(l.account)&&state.settings.enabled));
			const isOnline=l=>active.has(l)&&l.ip&&l.internet==='ok'&&l.status!=='conflict';
			const online=lines.filter(isOnline).length;
			const byAccount=new Map(accounts.map(a=>[a.id,[]]));
			for(const l of lines)byAccount.get(l.account)?.push(l);
			const counts=accounts.map(a=>byAccount.get(a.id).filter(l=>active.has(l)&&l.ip&&l.status==='authenticated').length);
			const total=counts.reduce((s,n)=>s+n,0);
			const enabled=state.settings.enabled;
			const status=!enabled?'插件已停用':!active.size?'暂无启用线路':!state.keepers?'保活进程未运行':online+' / '+active.size+' 条线路在线';
			summary.replaceChildren(label('state '+(enabled&&online&&state.keepers&&online===active.size?'':'warn'),status),
				label('meta',accounts.length+' 个账号 · '+lines.length+' 条线路 · '+total+' 个已认证会话'));
			for(const l of lines){
				const p=pending.get(l.id);
				if(!p)continue;
				if(l.checked && +l.checked>+p.ts && l.status!=='authing'){
					pending.delete(l.id);
					ui.addNotification(null,node('p','',l.id+' · '+common.statusText(l.status)+' · '+common.statusText(l.internet)),l.internet==='ok'?'info':'warning');
				}else if(Date.now()-p.time>90000){
					pending.delete(l.id);ui.addNotification(null,node('p','',l.id+' 检查尚未确认，请查看运行日志'),'warning');
				}
			}
			// 切换筛选条件不改变布局或全局统计。轮询时保留筛选、展开和焦点。
			const ids=[...new Set([...byAccount.keys(),...lines.map(l=>l.account).filter(Boolean)])];
			if(owner.length!==ids.length+1||ids.some((id,i)=>owner.options[i+1].value!==id)){
				const previous=owner.value;
				owner.length=1;
				ids.forEach(id=>owner.add(new Option(id,id)));
				if(ids.includes(previous))owner.value=previous;
			}
			owner.hidden=ids.length<2&&!owner.value;
			toolbar.hidden=!lines.length;
			compact=layout.value==='list'||(layout.value==='auto'&&lines.length>=4);
			grid.classList.toggle('compact',compact);
			const focused=document.activeElement;
			const row=grid.contains(focused)&&focused.closest('[data-line]');
			const index=row?[...row.querySelectorAll('button')].indexOf(focused):-1;
			cursor=null;
			cards=[];
			lines.forEach((l,i)=>{
				if(owner.value&&owner.value!==l.account)return;
				const group=!active.has(l)?'off':isOnline(l)?'online':'attention';
				if(healthFilter.value&&healthFilter.value!==group)return;
				cards.push(card(l,i,active.has(l)));
			});
			result.textContent=owner.value||healthFilter.value?'显示 '+cards.length+' / '+lines.length+' 条线路':'';
			grid.replaceChildren(...cards.map(c=>c.el));
			if(index>=0)cards.find(c=>c.l.id===row.dataset.line)?.el.querySelectorAll('button')[index]?.focus({preventScroll:true});
			if(!lines.length)grid.append(box('cn-note',accounts.length?'尚未配置线路，请添加线路。':'尚未配置线路。请先添加账号，再创建线路。'));
			else if(!cards.length)grid.append(box('cn-note','没有符合条件的线路。',button('清除筛选',()=>{
				owner.value=healthFilter.value='';filterLines();
			})));
			info.replaceChildren(...accounts.map((a,i)=>{
				const mine=byAccount.get(a.id),l=mine.find(x=>x.puser)||{};
				return details([['账号',a.id],['绑定线路',mine.map(x=>x.id).join('、')],['本机认证会话',String(counts[i])],
					['姓名',l.pname],['用户组',l.pgroup],['余额',l.pfee]]);
			}));
			account.hidden=!accounts.length;
			distribution();draw();
		}
		async function refresh(){
			if(refreshing||!root.isConnected)return;
			refreshing=true;
			try {
				const next=await common.getStatus();
				if(!Array.isArray(next?.lines))throw new Error('状态响应不完整');
				error.hidden=true;
				state=next;renderState();
				recent();
			}catch(e){error.hidden=false;error.textContent='更新失败，保留上次数据。'+e.message}
			finally{refreshing=false}
		}
		error.hidden=true;
		commands.hidden=!L.hasViewPermission();
		renderState();recent();sample();
		new ResizeObserver(draw).observe(grid);
		common.poll(sample,2500,root);
		common.poll(refresh,10000,root);
		return root;
	},
	handleSave:null,handleSaveApply:null,handleReset:null
});
