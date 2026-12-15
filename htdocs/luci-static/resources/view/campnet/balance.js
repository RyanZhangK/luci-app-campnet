'use strict';
'require view';
'require uci';
'require view.campnet.common as common';

function cell(s) {
	return E('td', {class:'td'}, [s]);
}

return view.extend({
	load() {
		return Promise.all([uci.load('campnet'),common.getStatus()]);
	},
	render(result) {
		const status=result[1];
		const rows=[], seen=new Set();
		const enabled=new Set(status.accounts.filter(a=>a.enabled).map(a=>a.id));
		const lines=uci.sections('campnet','line');
		const preview=()=>{
			const active=rows.filter(r=>r.ready);
			const best=Math.min(...active.map(r=>r.metric));
			const sum=active.reduce((v,r)=>v+(r.metric===best?(+r.input.value||0):0),0);
			for(const r of rows){
				r.share.textContent=!r.ready?'未参与':r.metric!==best?'备用':
					!sum||!r.input.validity.valid?'—':(100*r.input.value/sum).toFixed(1).replace(/\.0$/,'')+'%';
			}
		};
		const tbody=E('tbody');
		for(const cfg of lines){
			const id=cfg['.name'],l=status.lines.find(x=>x.id===id);
			const input=E('input',{type:'number',class:'cbi-input-text',style:'width:6em',min:1,max:1000,required:true,
				value:cfg.weight||'10','aria-label':id+' 分流权重'});
			const ready=!!(l&&l.iface&&l.enabled&&enabled.has(l.account)&&l.internet==='ok'&&!seen.has(l.iface));
			if(ready)seen.add(l.iface);
			const row={id,input,metric:Number(cfg.metric||10),ready,share:cell('—')};
			rows.push(row);
			input.addEventListener('input',preview);
			const current=l&&l.share!=null&&l.share!==''?(+l.share).toFixed(1).replace(/\.0$/,'')+'%':'—';
			tbody.append(E('tr',{class:'tr'},[cell(id),cell(cfg.account||'—'),cell(String(row.metric)),cell(input),cell(current),row.share]));
		}
		this.rows=rows;preview();
		const equal=E('button',{class:'cbi-button',type:'button',click:()=>{
			rows.forEach(r=>r.input.value='10');preview();
		}},['等权分配']);
		return E('div',{class:'cbi-map'},[
			E('h2',{},['负载均衡']),
			E('div',{class:'cbi-section'},[
				E('div',{class:'cbi-section-descr'},['优先级数值越小越优先。同优先级的在线线路按权重分配新连接，实际流量取决于连接传输的数据量。']),
				E('table',{class:'table cbi-section-table'},[
					E('thead',{},[E('tr',{class:'tr table-titles'},['线路','账号','优先级','权重','当前分流','预计分流'].map(t=>E('th',{class:'th'},[t])))]),tbody
				]),
				E('div',{class:'cbi-section-create'},[equal,' ',E('a',{class:'cbi-button',href:common.settingsUrl()+'#lines'},['线路设置'])]),
				E('div',{class:'cbi-section-descr'},[
					'当前分流读取 mwan3 生效规则，— 表示未检测到成员。预计分流按当前外网状态计算。保存并应用可能短暂影响连接。',
					status.settings.dial_on_start?'':' 当前未启用自动编排，请先到认证参数中开启。'
				])
			])
		]);
	},
	handleSave(){
		for(const r of this.rows)
			if(!r.input.reportValidity())return Promise.reject(new Error('权重应为 1 至 1000 的整数'));
		for(const r of this.rows){
			if(Number(uci.get('campnet',r.id,'weight')||10)!==+r.input.value)
				uci.set('campnet',r.id,'weight',String(+r.input.value));
		}
		return uci.save();
	},
	handleReset(){window.location.reload();}
});
