import{Bt as t,Et as B,It as U,Qt as D,St as b,bt as P,cn as r,ct as q,dn as H,in as w,jt as Q,lt as $,on as c,rn as g,st as V,tn as W,wt as Y,x as f}from"./roving-BsrKEPd7.js";import{i as G}from"./store-Gng0Y-57.js";import{n as J}from"./strings-xcWD6_aH.js";import"./af-notice-CfVheOc0.js";import"./af-checkbox-23cofFIg.js";import"./af-segmented-VCNmXJEF.js";import"./af-list-item-D4MinNwa.js";import{n as K,t as y}from"./lib-crop-GryfNTvp.js";import{H as z,P as F,Q as O,T as X,U as Z,j as x,p as ee,w as I,z as te}from"./logic-DPpxteYc.js";var ae=[{id:"900",label:"lib.send.d15"},{id:"3600",label:"lib.send.d60"},{id:"10800",label:"lib.send.d180"},{id:"midnight",label:"lib.send.dMidnight"}],d=class extends V{constructor(...e){super(...e),this.open=false,this.images=[],this.preselect=[],this.defaultFit="cover",this.picked=[],this.fit="cover",this.temporary=false,this.duration="3600",this.busy=false,this.store=new G(this),this.size=new D(this)}static{this.styles=[q,K,H`:host{display: contents;}.cols{display: grid;grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);gap: var(--af-space-6);align-items: start;padding: var(--af-space-4) var(--af-sheet-inset) var(--af-space-6);}.cols.narrow{grid-template-columns: minmax(0, 1fr);gap: var(--af-space-6);}.col{display: grid;gap: var(--af-space-6);align-content: start;min-width: 0;}.block{display: grid;grid-template-columns: minmax(0, 1fr);gap: var(--af-space-2);align-content: start;}.label{font: var(--af-type-ui-strong);}.stage{--_h: calc(var(--af-thumb-lg) * 3);display: grid;justify-items: start;gap: var(--af-space-2);}.stage.narrow{--_h: calc(100dvh / 3);}.stage .crop{width: min(100%, calc(var(--_h) * var(--_ar)));}.caption, .hint{margin: 0;color: var(--af-text-2);font: var(--af-type-meta);text-wrap: pretty;}.thumbs{display: flex;flex-wrap: wrap;gap: var(--af-space-2);}.thumbs .crop{width: var(--af-thumb-md);}.pairs{display: grid;gap: var(--af-space-2);margin: 0;padding: 0;list-style: none;}.pairs li{display: flex;align-items: center;gap: var(--af-space-3);min-width: 0;}.pairs .crop{flex: none;width: var(--af-thumb-sm);}.pairs span{min-width: 0;color: var(--af-text-2);font: var(--af-type-meta);}.pairs b{color: var(--af-text);font: var(--af-type-ui);}.room{margin: var(--af-space-3) 0 var(--af-space-1);color: var(--af-text-2);font: var(--af-type-meta);}.room:first-child{margin-top: 0;}.list{margin-inline: calc(-1 * var(--af-row-inset));}.room{margin-inline-start: var(--af-row-inset);}af-list-item{display: block;}.lead{flex: none;display: flex;align-items: center;justify-content: center;inline-size: var(--af-thumb-md);block-size: var(--af-space-10);}.lead .crop{block-size: 100%;}.assumed{margin: var(--af-space-3) 0 0;font: var(--af-type-meta);color: var(--af-text-2);text-wrap: pretty;}.send{display: inline-flex;}.send af-button{flex: 1;}.send.narrow{flex: 1 1 calc((100% - var(--af-space-3)) / 2);min-width: fit-content;}af-notice.offline{margin: var(--af-space-2) var(--af-sheet-inset) 0;}.empty{margin: 0;padding: var(--af-space-6) var(--af-sheet-inset);color: var(--af-text-2);}.reveal{display: grid;grid-template-columns: minmax(0, 1fr);gap: var(--af-space-2);animation: reveal var(--af-dur-base) var(--af-ease-out) both;}@keyframes reveal{from{opacity: 0;transform: translateY(calc(-1 * var(--af-space-1)));}}.problem{color: var(--af-danger-text);font: var(--af-type-meta);}.grow{flex: 1;min-width: 0;}.grow.alone{flex-basis: 100%;}@media (prefers-reduced-motion: reduce){.reveal{animation: none;}}`]}willUpdate(e){if(e.has("open")&&this.open){const s=this.sendable();this.picked=this.preselect.length?this.preselect:s.length===1?[s[0].info.device_id]:[],this.fit=this.defaultFit,this.temporary=false,this.busy=false}}sendable(){return Z(this.store.value.state.frames)}transferring(e){const s=this.store.value.activeDelivery(e.info.device_id);return e.status?.online!==false&&!!s&&X(s.phase)}groups(){const e=this.sendable(),s=P(e,this.store.value.state.home,B());return s.hasRooms?s.sections.flatMap(a=>a.kind==="noroom"?[{room:"",frames:a.frames}]:a.rooms.map(o=>({room:o.area.name,frames:o.frames}))):[{room:"",frames:s.flat}]}ordered(){return this.groups().flatMap(e=>e.frames)}orderedTargets(){return this.ordered().map(e=>e.info.device_id).filter(e=>this.picked.includes(e))}async submit(){const e=F(this.images.map(n=>n.id),this.orderedTargets());if(!e.ok||this.busy)return;const s=this.store.value,a=this.temporary?this.duration==="midnight"?te(new Date):Number(this.duration):null,o=this.images.length===1?this.orderedTargets():e.pairs.map(n=>n.deviceId);this.busy=true;try{await s.actions.send({image_ids:this.images.map(n=>n.id),targets:o,fit:this.fit,temporary_seconds:a}),$(this,"lib-sent",{count:e.pairs.length})}catch(n){this.busy=false;const l=n.code;s.toast(l==="budget_exhausted"?Y():t("lib.send.failed",{reason:n instanceof Error?n.message:String(n)}),{tone:"red"})}}toggle(e,s){this.picked=s?[...this.picked.filter(a=>a!==e),e]:this.picked.filter(a=>a!==e)}rowMeta(e,s){const a=e.status?.online===false,o=s?this.fit==="contain"?t("lib.fit.whole"):ee(O(s),x(e.info.mounting)):"",n=this.wakeAt(e),l=a?t("lib.send.offlineNote"):this.transferring(e)?t("lib.send.replacesRow"):"";return[o,n?t("lib.send.asleepNote",{t:n}):"",l].filter(Boolean).join(" \xB7 ")}renderRow(e,s){const a=e.info.device_id,o=x(e.info.mounting),n=this.images.length===1?this.images[0]:s.get(a),l=this.rowMeta(e,n);return r`<af-list-item checkable ?checked=${this.picked.includes(a)} data-id=${a} @af-toggle=${p=>this.toggle(a,p.detail.checked)}>
      <span slot="leading" class="lead">${n?y(n,I(o,e.info.mat_percent),{fit:this.fit}):c}</span>
      ${b(e)} ${l?r`<span slot="meta">${l}</span>`:c}
    </af-list-item>`}renderAllOffline(e){return r`<af-notice class="offline" tone="warning" text=${t("lib.send.noFrames")} detail=${t("lib.send.noFramesText",{n:e.length,time:U(J(e))})}>
      <af-button variant="quiet" icon="rotate" @click=${()=>{this.store.value.bootstrap()}}>${t("lib.send.noFramesAction")}</af-button>
    </af-notice>`}wakeAt(e){const s=this.store.value.state.sleep.frames.find(a=>a.device_id===e.info.device_id);return s?.asleep&&s.until?Q(s.until):""}renderPicture(e,s,a){if(this.images.length>1){const p=m=>m?.title?.trim()||t("common.untitled");return s.ok?r`<ul class="pairs" aria-label=${t("lib.send.pairs")}>
            ${s.pairs.map(m=>{const h=this.images.find(k=>k.id===m.imageId);return r`<li>
                ${h?y(h,1):c}<span><b>${p(h)}</b> ${t("lib.send.pairTo",{frame:this.store.value.frameName(m.deviceId)})}</span>
              </li>`})}
          </ul>`:r`<div class="thumbs">${this.images.map(m=>y(m,1,{label:p(m)}))}</div>`}const o=this.images[0];if(!o)return r`${c}`;const n=e.length===1?e[0]:void 0,l=n?I(x(n.info.mounting),n.info.mat_percent):O(o);return r`<div class="stage ${a?"narrow":""}" style="--_ar:${l}">
      ${y(o,l,{fit:this.fit,label:o.title?.trim()||t("lib.send.title")})}
      ${n?r`<p class="caption">${t("lib.send.landsOn",{frame:b(n)})}</p>`:c}
    </div>`}render(){const e=this.size.value==="narrow",s=this.groups(),a=s.flatMap(i=>i.frames),o=this.images.length,n=this.orderedTargets(),l=F(this.images.map(i=>i.id),n),p=a.filter(i=>n.includes(i.info.device_id)),m=this.images[0],h=o===1?m?.title?.trim()||t("count.images",{n:1}):t("count.images",{n:o}),k=r`<af-button class="link" variant="link" @click=${()=>$(this,"lib-schedule")}>${t("lib.send.schedule")}</af-button>`,_=p.filter(i=>!i.info.size_class_set).length,S=a.length>0&&o>a.length,M=a.length>0&&a.every(i=>i.status?.online===false),u=S?t("lib.send.tooManyFrames",{images:o,n:a.length}):l.reason==="too-many-images"?t("lib.send.tooMany",{images:o,frames:n.length}):l.reason==="no-targets"&&a.length?t("lib.send.pickHint"):"",A=S||l.reason==="too-many-images"?r`<span class="problem">${u}</span> ${k}`:u?r`<span class="hint">${u}</span>`:null,T=new Map;for(const i of l.pairs){const v=this.images.find(R=>R.id===i.imageId);v&&T.set(i.deviceId,v)}const N=z(p.map(i=>b(i)),false),j=z(p.map(i=>b(i)),true),C=r`<div class="col">
      ${this.renderPicture(p,l,e)}
      <div class="block">
        <div class="label" id="fit-label">${t("lib.send.fit")}</div>
        <af-segmented
          label=${t("lib.send.fit")}
          .options=${[{id:"cover",label:t("term.fit.cover")},{id:"contain",label:t("term.fit.contain")}]}
          value=${this.fit}
          @af-change=${i=>this.fit=i.detail}
        ></af-segmented>
        <p class="hint fit-note">${t(this.fit==="cover"?"lib.send.fitCover":"lib.send.fitContain")}</p>
      </div>
    </div>`,E=r`<div class="block">
      <div class="label">${t("lib.send.frames")}</div>
      <div class="list" role="group" aria-label=${t("lib.send.frames")}>
        ${s.map(i=>r`${i.room?r`<div class="room">${i.room}</div>`:c}${i.frames.map(v=>this.renderRow(v,T))}`)}
      </div>
      ${_?r`<p class="assumed">${t(this.store.value.state.isAdmin?"frames.assumed":"frames.assumedViewer",{n:_})}</p>`:c}
    </div>`,L=r`<div class="block">
      <af-checkbox description=${t("lib.send.temporaryNote")} ?checked=${this.temporary} @af-change=${i=>this.temporary=i.detail}>${t("term.temporary")}</af-checkbox>
      ${this.temporary?r`<div class="reveal">
              <af-segmented
                label=${t("term.temporary")}
                .options=${ae.map(i=>({id:i.id,label:t(i.label)}))}
                value=${this.duration}
                @af-change=${i=>this.duration=i.detail}
              ></af-segmented>
            </div>`:c}
    </div>`;return r`<af-dialog size="lg" detent=${M||a.length===0?"fit":""} ?open=${this.open} heading=${t("lib.send.title")} sub=${h} @af-close=${()=>$(this,"lib-close")}>
      <af-help slot="header-actions" topic="help.send" about=${t("lib.send.title")}></af-help>
      ${a.length===0?r`<p class="empty">${t("lib.send.noFrames")}</p>`:r`${M?this.renderAllOffline(a):c}
              <div class="cols ${e?"narrow":""}">
                ${C}
                <div class="col">${E}${L}</div>
              </div>`}
      ${A?r`<div slot="footer" class="grow ${e?"alone":""}">${A}</div>`:c}
      <af-button slot="footer" variant="quiet" @click=${()=>$(this,"lib-close")}>${t("action.cancel")}</af-button>
      <span slot="footer" class="send ${e?"narrow":""}">
        <af-button class="submit" variant="primary" ?loading=${this.busy} loading-label=${j} ?disabled=${!l.ok} disabled-reason=${l.ok?"":u} @click=${()=>{this.submit()}}
          >${N}</af-button
        >
      </span>
    </af-dialog>`}};f([w({type:Boolean})],d.prototype,"open",void 0);f([w({attribute:false})],d.prototype,"images",void 0);f([w({attribute:false})],d.prototype,"preselect",void 0);f([w({attribute:false})],d.prototype,"defaultFit",void 0);f([g()],d.prototype,"picked",void 0);f([g()],d.prototype,"fit",void 0);f([g()],d.prototype,"temporary",void 0);f([g()],d.prototype,"duration",void 0);f([g()],d.prototype,"busy",void 0);d=f([W("lib-send")],d);export{d as LibSend};
