import{Bt as r,Dt as N,Nt as y,Ut as q,Wt as K,cn as n,ct as j,dn as k,in as v,jt as Z,o as D,on as c,rn as h,st as _,tn as x,x as l}from"./roving-BsrKEPd7.js";import{c as J,i as A,o as C,s as S}from"./store-Gng0Y-57.js";import{n as T}from"./fitting-slot-C_uJjtc-.js";import{t as L}from"./reasons-CEg4M7sx.js";import"./af-empty-Cr2GFSW3.js";import"./af-segmented-VCNmXJEF.js";import"./af-skeleton-DD2G4Urp.js";import"./af-fields-CzTNRqq6.js";import"./af-filter-select-D1khGORn.js";import"./af-list-item-D4MinNwa.js";import"./af-progress-line-DvQfnwwq.js";var R=(e,t)=>Number(q("en-GB",{timeZone:e,hour:"2-digit",hourCycle:"h23"}).format(t)),O=(e,t)=>`${Number(e.slice(0,4))+(e.slice(5)>t?1:0)}-${t}`,G=e=>new Date(Date.parse(`${e}T00:00:00Z`)+864e5).toISOString().slice(0,10);function Y(e,t){return e!==["winter","spring","summer","autumn"][Math.floor(Number(t.slice(5,7))%12/3)]}var H=(e,t)=>`${C(e,t)}T${R(e,t)}`;function z(e,t,a=false){const i=C(e,t),s=(o,d,u)=>({id:o,day:d,at:`${d}T${u}:00`});return[{id:"now",at:"",day:i},R(e,t)<17?s("evening",i,"19:00"):s("morning",G(i),"07:00"),s("christmas",O(i,"12-24"),"18:00"),s("midsummer",O(i,a?"12-21":"06-21"),"12:00")]}var Q=e=>e.picks.length>0&&e.picks.every(t=>t.reason.kind==="any")&&(e.fitting<2||e.fitting===e.total);function V(e,t,a){if(e.total===0)return r("fit.count.none");const i=e.picks.filter(s=>s.reason.kind==="own_day");if(i.length>0){const s=e.moment.own_days.filter(u=>i.some(g=>g.reason.value===u.name)||(a(u.album_id)?.image_ids.length??0)>0),o=u=>K(N(),{style:"long",type:"conjunction"}).format([...new Set(u)].map(g=>r("shows.quote",{name:g}))),d={day:o(s.map(u=>u.name)),album:o(s.map(u=>a(u.album_id)?.name??""))};return r(`fit.count.day${t?"Now":"Then"}${s.length>1?".more":""}`,d)}return Q(e)?r(t?"fit.count.allNow":"fit.count.allThen"):r(t?"fit.count.now":"fit.count.then",{n:e.fitting,fitting:y(e.fitting),total:y(e.total)})}var X=250,tt=6,et=3e4,f=class extends _{constructor(...t){super(...t),this.deviceId="",this.landscape=false,this.store=new A(this),this.look="now",this.preview=null,this.shown=null,this.pictures={},this.busy=true,this.error="",this.south=false,this.asked="",this.askedDraft="",this.seq=0,this.timer=0,this.clock=0}static{this.styles=[...T,k`.count{position: relative;margin: var(--af-space-3) 0 var(--af-space-4);max-width: var(--af-measure);font: var(--af-type-body);overflow-wrap: anywhere;text-wrap: pretty;}.picks{display: grid;grid-template-columns: repeat(3, minmax(0, 1fr));grid-template-rows: auto 1fr;gap: var(--af-space-3);margin: 0;padding: 0;list-style: none;transition: opacity var(--af-dur-base) var(--af-ease-std);}.picks[aria-busy="true"]{opacity: var(--af-dim-stale);}li{min-width: 0;}li:first-child{grid-area: span 2 / span 2;}.pic{aspect-ratio: 3 / 4;overflow: hidden;border-radius: var(--af-radius-xs);background: var(--af-surface-sunken);}:host([landscape]) .pic{aspect-ratio: 4 / 3;}.why{margin: var(--af-space-1) 0 0;font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;hyphens: auto;text-wrap: balance;}li:first-child .why{margin-top: var(--af-space-2);font: var(--af-type-ui-strong);color: var(--af-text);}.name{margin: 0;font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;}.pic af-skeleton, .pic af-image{display: block;width: 100%;height: 100%;}@media (prefers-reduced-motion: reduce){.picks{transition: none;}}`]}looks(){return z(this.store.value.state.timeZone,this.store.value.now(),this.south)}noAlbum(){const{source:t="albums",album_ids:a,album_id:i}=this.rotation;return t==="albums"&&(a??[i]).filter(Boolean).length===0}question(){const{id:t,source:a,album_ids:i,target_id:s,rules:o,outside:d}=this.rotation,{entity_id:u,state:g,read:F,days:P}=this.store.value.state.insights,{timeZone:E}=this.store.value.state,W=this.looks().find(M=>M.id===this.look)?.at||H(E,this.store.value.now());return JSON.stringify([t,this.deviceId,a,i,s,o,d,this.look,W,u,g,Math.floor(F/10),P])}willUpdate(t){this.looks().some(o=>o.id===this.look)||(this.look="now");const a=this.question(),i=this.error!==""&&JSON.stringify(this.rotation)!==this.askedDraft;if(a===this.asked&&!i)return;const s=this.asked!==""&&t.has("rotation");this.asked=a,this.ask(s?X:0)}connectedCallback(){super.connectedCallback(),this.clock=window.setInterval(()=>this.requestUpdate(),et),this.requestUpdate()}disconnectedCallback(){super.disconnectedCallback(),window.clearInterval(this.clock),window.clearTimeout(this.timer),this.seq+=1,this.asked=""}ask(t){window.clearTimeout(this.timer),this.askedDraft=JSON.stringify(this.rotation);const a=++this.seq;if(this.noAlbum()){this.preview=null,this.shown=null,this.error="",this.busy=false;return}this.busy=true,this.timer=window.setTimeout(()=>{this.load(a)},t)}async load(t){const a=this.looks().find(s=>s.id===this.look),i=this.store.value;try{const s=await i.actions.previewFitting(this.rotation,this.deviceId,a.at);if(t!==this.seq)return;if(this.south=Y(s.moment.season,a.day),this.looks().find(d=>d.id===a.id)?.at!==a.at){this.requestUpdate();return}const o=await Promise.all(s.picks.map(async d=>[d.image_id,i.image(d.image_id)??await i.fetchImage(d.image_id).catch(()=>null)]));if(t!==this.seq)return;this.pictures=Object.fromEntries(o),this.preview=s,this.shown=a,this.error=""}catch(s){if(t!==this.seq)return;this.error=J(s)}this.busy=false}renderPicture(t,a,i){const s=this.pictures[t.image_id],o=s?.title||r("fit.untitled"),d=i?L(t.reason,this.shown.day,this.shown.id==="now"):"";return n`<li>
      <div class="pic">
        <af-image src=${s?.thumb_url??""} alt=${o} avg-color=${s?.avg_color??""} .focal=${s?.focal??[.5,.5]} eager></af-image>
      </div>
      ${d?n`<p class="why">${d}</p>`:c} ${a&&s?.title?n`<p class=${d?"name":"why"}>${s.title}</p>`:c}
    </li>`}renderBody(){const t=this.preview;if(this.noAlbum())return n`<p class="count" role="status">${r("fit.pickAlbum")}</p>`;if(this.error)return n`<af-inline-error headline=${r("fit.failed")} message=${this.error} retry-label=${r("fit.retry")} @af-retry=${()=>this.ask(0)}></af-inline-error>`;if(!t||!this.shown)return n`<p class="count" role="status"><span class="sr-only">${r("fit.loading")}</span><af-skeleton line></af-skeleton></p>
        <ol class="picks" aria-hidden="true">
          ${Array.from({length:tt},()=>n`<li>
                <div class="pic"><af-skeleton></af-skeleton></div>
              </li>`)}
        </ol>`;const a=t.picks.every(i=>i.reason.kind==="own_day"&&i.reason.value===t.picks[0].reason.value);return n`<p class="count" aria-live="polite">${V(t,this.shown.id==="now",i=>this.store.value.album(i))}</p>
      ${t.picks.length>0?n`<ol class="picks" aria-label=${r("fit.picks")} aria-busy=${String(this.busy)}>
              ${t.picks.map((i,s)=>this.renderPicture(i,s===0,s===0||!a))}
            </ol>`:c}`}render(){return n`<fieldset>
      <legend>${r(`fit.head.${this.shown?.id??this.look}`)}</legend>
      <af-segmented
        pairs
        label=${r("fit.look")}
        .options=${this.looks().map(t=>({id:t.id,label:r(`fit.look.${t.id}`)}))}
        .value=${this.look}
        @af-change=${t=>this.look=t.detail}
      ></af-segmented>
      ${this.renderBody()}
    </fieldset>`}};l([v({attribute:false})],f.prototype,"rotation",void 0);l([v({attribute:"device-id"})],f.prototype,"deviceId",void 0);l([v({type:Boolean,reflect:true})],f.prototype,"landscape",void 0);l([h()],f.prototype,"look",void 0);l([h()],f.prototype,"preview",void 0);l([h()],f.prototype,"shown",void 0);l([h()],f.prototype,"pictures",void 0);l([h()],f.prototype,"busy",void 0);l([h()],f.prototype,"error",void 0);f=l([x("af-fitting-picks")],f);var at=1900,it=e=>({name:e.name,day:String(e.day),month:e.month,year:e.year===null?"":String(e.year),album_id:e.album_id}),b=(e,t,a=2024)=>new Date(Date.UTC(a,e-1,t)),st=e=>q(N(),{month:"long",timeZone:"UTC"}).format(b(e,1));function rt(e){return q(N(),{day:"numeric",month:"long",timeZone:"UTC",...e.year?{year:"numeric"}:{}}).format(b(e.month,e.day,e.year??void 0))}function I(e,t){const a=Number(t.slice(0,4)),i=e.month===2&&e.day===29&&b(2,29,a).getUTCMonth()!==1;return t.slice(5)===`${String(e.month).padStart(2,"0")}-${String(i?28:e.day).padStart(2,"0")}`}function ot(e,t){const a=Number(t.slice(5,7))*100+Number(t.slice(8)),i=s=>{const o=s.month*100+s.day;return I(s,t)?0:o>=a?o-a:o+1300-a};return[...e].sort((s,o)=>i(s)-i(o))}function nt(e,t,a){if(!e.name.trim())return"name";const i=/^\d{1,2}$/.test(e.day.trim())?Number(e.day):0,s=e.year.trim();return i<1||b(e.month,i).getUTCMonth()!==e.month-1?"date":s&&!(/^\d{4}$/.test(s)&&Number(s)>=at&&Number(s)<=Number(t.slice(0,4)))?"year":s&&b(e.month,i,Number(s)).getUTCMonth()!==e.month-1?"date":a.includes(e.album_id)?null:"album"}var lt=(e,t)=>({id:t,name:e.name.trim(),month:e.month,day:Number(e.day),year:e.year.trim()?Number(e.year):null,album_id:e.album_id}),m="new",dt=Array.from({length:12},(e,t)=>t+1),p=class extends _{constructor(...t){super(...t),this.store=new A(this),this.editing="",this.draft={name:"",day:"",month:1,year:"",album_id:""},this.tried=false,this.busy=false,this.error=""}static{this.styles=[...T,k`.add{margin-inline-start: calc(-1 * var(--af-space-4));}.rows{margin: 0 0 var(--af-space-2);padding: 0;list-style: none;}.rows > li{display: flex;align-items: center;}.rows > li + li{border-top: var(--af-border);}.rows af-list-item{flex: 1;min-width: 0;}.rows af-icon-button{flex: none;margin-inline-end: var(--af-space-1);}.form{flex: 1;min-width: 0;display: flex;flex-direction: column;gap: var(--af-space-4);padding: var(--af-space-4) var(--af-row-inset);}.date{display: flex;flex-wrap: wrap;align-items: end;gap: var(--af-space-3);}.date > *{flex: 1 1 var(--af-space-16);min-width: 0;}.date .month{flex: 3 1 var(--af-frame-mini);}.date .year{flex-basis: calc(var(--af-space-16) + var(--af-space-3));}.form .helper{margin: 0;}.intro{max-width: var(--af-measure);margin: 0 0 var(--af-space-2);}.today{color: var(--af-text);font-weight: var(--af-weight-strong);}.gone{color: var(--af-warning-text);}`]}today(){return C(this.store.value.state.timeZone,this.store.value.now())}get days(){return this.store.value.state.insights.days}open(t){const a=this.today();this.editing=t?.id??m,this.draft=t?it(t):{name:"",day:"",month:Number(a.slice(5,7)),year:"",album_id:this.store.value.state.albums.length===1?this.store.value.state.albums[0].id:""},this.tried=false,this.error="",this.updateComplete.then(()=>this.renderRoot.querySelector("af-field.name")?.focus())}async close(){const t=this.editing;this.editing="",await this.updateComplete;const a=this.renderRoot.querySelector(`af-list-item[data-id="${CSS.escape(t)}"]`);D(a??this.renderRoot.querySelector("af-button.add"))}async put(t){this.busy=true,this.error="";try{return await this.store.value.actions.setOwnDays(t),true}catch(a){return this.error=S(a),false}finally{this.busy=false}}problem(){return nt(this.draft,this.today(),this.store.value.state.albums.map(t=>t.id))}async save(){if(this.tried=true,this.busy||this.problem())return;const t=this.editing===m?`day-${Date.now().toString(36)}`:this.editing,a=lt(this.draft,t);await this.put(this.editing===m?[...this.days,a]:this.days.map(i=>i.id===t?a:i))&&(this.editing=t,await this.close())}async drop(t){if(this.busy||!await this.put(this.days.filter(i=>i.id!==t.id)))return;const a=this.store.value;a.toast(r("days.removed",{name:r("shows.quote",{name:t.name})}),{action:{label:r("days.undo"),run:()=>{a.actions.setOwnDays([...a.state.insights.days,t]).catch(i=>a.toast(r("read.failed",{reason:S(i)}),{tone:"red"}))}}}),await this.updateComplete,D(this.renderRoot.querySelector("af-button.add"))}set(t){this.draft={...this.draft,...t}}onKey(t){t.key==="Escape"?(t.preventDefault(),t.stopPropagation(),this.close()):t.key==="Enter"&&t.composedPath()[0].localName==="input"&&(t.preventDefault(),this.save())}renderForm(){const t=this.draft,a=this.tried?this.problem():null,i=o=>a===o?r(`days.need.${o}`):"",s=this.store.value.state.albums;return n`<div class="form" role="group" aria-label=${r("days.legend")} @keydown=${o=>this.onKey(o)}>
      <af-field
        class="name"
        label=${r("days.name")}
        placeholder=${r("days.name.hint")}
        maxlength=${60}
        .value=${t.name}
        ?error=${a==="name"}
        helper=${i("name")}
        @af-input=${o=>this.set({name:o.detail})}
      ></af-field>
      <div class="date">
        <af-field
          class="day"
          label=${r("days.day")}
          type="number"
          maxlength="2"
          .value=${t.day}
          ?error=${a==="date"}
          @af-input=${o=>this.set({day:o.detail})}
        ></af-field>
        <af-filter-select
          class="month"
          label=${r("days.month")}
          .options=${dt.map(o=>({id:String(o),label:st(o)}))}
          .value=${String(t.month)}
          @af-change=${o=>this.set({month:Number(o.detail)})}
        ></af-filter-select>
        <af-field
          class="year"
          label=${r("days.year")}
          type="number"
          maxlength="4"
          placeholder=${r("days.year.hint")}
          .value=${t.year}
          ?error=${a==="year"}
          @af-input=${o=>this.set({year:o.detail})}
        ></af-field>
      </div>
      <p class="helper ${a==="date"||a==="year"?"err":""}" role=${a==="date"||a==="year"?"alert":c}>
        ${i("date")||i("year")||r("days.year.help")}
      </p>
      <af-filter-select
        class="album"
        label=${r("days.album")}
        .options=${s.map(o=>({id:o.id,label:o.name}))}
        .value=${t.album_id}
        @af-change=${o=>this.set({album_id:o.detail})}
      ></af-filter-select>
      ${a==="album"?n`<p class="helper err" role="alert">${r("days.need.album")}</p>`:c}
      <div class="actions">
        <af-button class="save" ?loading=${this.busy} @click=${()=>{this.save()}}>${r("action.save")}</af-button>
        <af-button class="cancel" variant="quiet" @click=${()=>{this.close()}}>${r("action.cancel")}</af-button>
      </div>
    </div>`}renderRow(t,a){if(this.editing===t.id)return n`<li>${this.renderForm()}</li>`;const i=this.store.value.album(t.album_id);return n`<li>
      <af-list-item wrap data-id=${t.id} label=${r("days.edit",{name:t.name})} @af-activate=${()=>this.open(t)}
        >${t.name}<span slot="meta"
          >${I(t,a)?n`<span class="today">${r("days.today")}</span> · `:c}${rt(t)} · ${i?i.name:n`<span class="gone">${r("days.albumGone")}</span>`}</span
        ></af-list-item
      >
      <af-icon-button icon="trash" label=${r("days.remove",{name:t.name})} @click=${()=>{this.drop(t)}}></af-icon-button>
    </li>`}render(){const t=this.today(),a=ot(this.days,t),i=this.store.value.state.albums.length===0,s=a.length>=30;return n`<fieldset>
      <legend>${r("days.legend")}</legend>
      <p class="helper intro">${r("days.help")}</p>
      ${a.length>0||this.editing===m?n`<ul class="group rows">
              ${a.map(o=>this.renderRow(o,t))} ${this.editing===m?n`<li>${this.renderForm()}</li>`:c}
            </ul>`:c}
      ${this.error?n`<p class="helper err" role="alert">${r("read.failed",{reason:this.error})}</p>`:c}
      ${i||s?n`<p class="helper">${i?r("days.noAlbum"):r("days.full",{max:30})}</p>`:this.editing===m?c:n`<af-button class="add" variant="quiet" icon="plus" @click=${()=>this.open(null)}>${r("days.add")}</af-button>`}
    </fieldset>`}};l([h()],p.prototype,"editing",void 0);l([h()],p.prototype,"draft",void 0);l([h()],p.prototype,"tried",void 0);l([h()],p.prototype,"busy",void 0);l([h()],p.prototype,"error",void 0);p=l([x("af-own-days")],p);var U=e=>e.entity_name??e.entity_id??"",B=e=>r("read.progress",{n:e.total,read:y(e.read),total:y(e.total)});function ct(e){const t=U(e);return e.state==="paused"?e.resumes_at?r("read.paused",{name:t,time:Z(e.resumes_at)}):r("read.pausedOpen",{name:t}):e.state==="limit"?r("read.limit"):e.total===0?r("read.fresh"):e.state!=="done"?"":e.failed>0?`${B(e)}.`:r("read.done",{n:e.total,total:y(e.total)})}var $=class extends _{constructor(...t){super(...t),this.store=new A(this),this.asking="",this.busy=false,this.error=""}static{this.styles=[...T,k`af-switch{padding: var(--af-space-3) var(--af-row-inset);}.detail{display: flex;flex-direction: column;gap: var(--af-space-3);border-top: var(--af-border);border-bottom: 0;}.detail p{margin: 0;max-width: var(--af-measure);font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;}.detail p.ask{font: var(--af-type-body);color: var(--af-text);}.text{max-width: var(--af-measure);margin: 0 0 var(--af-space-2);font: var(--af-type-body);}`]}async configure(t){this.busy=true,this.error="";try{await this.store.value.actions.configureInsights(t),this.asking=""}catch(a){this.error=S(a)}this.busy=false,await this.updateComplete,this.asking||this.renderRoot.querySelector("af-switch")?.shadowRoot?.querySelector("button")?.focus()}toggle(t){this.error="",t?this.asking=this.store.value.state.insights.candidates[0]?.entity_id??"":this.asking&&!this.store.value.state.insights.entity_id?this.asking="":(this.asking="",this.configure(null))}renderWho(t,a){if(t.candidates.length<2&&t.candidates.some(s=>s.entity_id===a))return c;const i=t.candidates.some(s=>s.entity_id===a)?t.candidates:[{entity_id:a,name:t.entity_name??a},...t.candidates];return n`<af-filter-select
      label=${r("read.who")}
      .options=${i.map(s=>({id:s.entity_id,label:s.name}))}
      .value=${a}
      @af-change=${s=>this.asking=s.detail===t.entity_id?"":s.detail}
    ></af-filter-select>`}renderAsk(t){const a=t.candidates.find(i=>i.entity_id===this.asking)?.name??"";return n`<div class="detail" role="group" aria-label=${r("read.switch")}>
      ${this.renderWho(t,this.asking)}
      <p class="ask" aria-live="polite">${r("read.ask",{name:a})}</p>
      <div class="actions">
        <af-button class="agree" ?loading=${this.busy} @click=${()=>{this.configure(this.asking)}}>${r("read.agree")}</af-button>
        <af-button class="no" variant="quiet" ?disabled=${this.busy} @click=${()=>this.asking=""}>${r("action.cancel")}</af-button>
      </div>
    </div>`}renderRunning(t){const a=t.failed>0?r("read.failedPictures",{n:t.failed,failed:y(t.failed)}):"",i=[ct(t),a].filter(Boolean).join(" "),s=t.total>0&&t.state!=="done";return n`<div class="detail">
      ${this.renderWho(t,t.entity_id??"")}
      <p>${r("read.sent",{name:U(t)})}</p>
      ${s?n`<af-progress-line text=${B(t)} .value=${t.read/t.total}></af-progress-line>`:c} ${i?n`<p class="state" role="status">${i}</p>`:c}
    </div>`}render(){const t=this.store.value.state.insights,a=t.entity_id!==null,i=n`<legend>${r("read.legend")} <af-help topic="help.schedules.fitting" about=${r("read.legend")}></af-help></legend>`;return!a&&t.candidates.length===0?n`<fieldset>
        ${i}
        <p class="text">${r("read.off")} ${r("read.none")}</p>
        <af-button variant="link" trailing-icon="external" href="/config/integrations/dashboard">${r("read.none.link")}</af-button>
      </fieldset>`:n`<fieldset>
      ${i}
      <div class="group">
        <af-switch
          .checked=${a||this.asking!==""}
          label=${r("read.switch")}
          description=${r(a||this.asking?"read.on":"read.off")}
          ?busy=${this.busy}
          @af-change=${s=>this.toggle(s.detail)}
        ></af-switch>
        ${this.asking?this.renderAsk(t):a?this.renderRunning(t):c}
      </div>
      ${this.error?n`<p class="helper err" role="alert">${r("read.failed",{reason:this.error})}</p>`:c}
    </fieldset>`}};l([h()],$.prototype,"asking",void 0);l([h()],$.prototype,"busy",void 0);l([h()],$.prototype,"error",void 0);$=l([x("af-picture-reader")],$);var w=class extends _{constructor(...t){super(...t),this.deviceId="",this.landscape=false}static{this.styles=[j,k`:host{display: flex;flex-direction: column;gap: var(--af-space-6);}`]}render(){return n`<af-fitting-picks .rotation=${this.rotation} device-id=${this.deviceId} ?landscape=${this.landscape}></af-fitting-picks>
      <af-picture-reader></af-picture-reader>
      <af-own-days></af-own-days>`}};l([v({attribute:false})],w.prototype,"rotation",void 0);l([v({attribute:"device-id"})],w.prototype,"deviceId",void 0);l([v({type:Boolean})],w.prototype,"landscape",void 0);w=l([x("af-fitting-block")],w);export{w as AfFittingBlock};
