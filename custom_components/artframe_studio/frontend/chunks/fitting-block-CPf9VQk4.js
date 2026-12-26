import{A as d,Dn as h,Lt as A,Mn as x,Sn as S,Tn as g,Vt as K,Wt as y,Zt as s,_t as N,kn as l,ln as T,s as D,un as L,vt as j,wn as c,yt as R}from"./roving-BhZb0WTR.js";import{i as P,o as C,s as _}from"./store-DC3FA9-B.js";import{a as O,n as G}from"./own-days-guard-DyhriaoJ.js";import{t as V}from"./reasons-gbLumOPq.js";import"./af-empty-TJfcP-9F.js";import"./af-segmented-6ju87A1Q.js";import"./af-skeleton-i3Cq3VnG.js";import"./af-fields-Cg3kvUfk.js";import"./af-filter-select-RxQ5DBAk.js";import"./af-list-item-uqj8wFM1.js";import"./af-progress-line-BHiZBgCH.js";var U=(e,t)=>Number(T("en-GB",{timeZone:e,hour:"2-digit",hourCycle:"h23"}).format(t)),I=(e,t)=>`${Number(e.slice(0,4))+(e.slice(5)>t?1:0)}-${t}`,Y=e=>new Date(Date.parse(`${e}T00:00:00Z`)+864e5).toISOString().slice(0,10);function H(e,t){return e!==["winter","spring","summer","autumn"][Math.floor(Number(t.slice(5,7))%12/3)]}var z=(e,t)=>`${C(e,t)}T${U(e,t)}`;function Q(e,t,a=false){const r=C(e,t),i=(n,o,v)=>({id:n,day:o,at:`${o}T${v}:00`});return[{id:"now",at:"",day:r},U(e,t)<17?i("evening",r,"19:00"):i("morning",Y(r),"07:00"),i("christmas",I(r,"12-24"),"18:00"),i("midsummer",I(r,a?"12-21":"06-21"),"12:00")]}var X=e=>e.picks.length>0&&e.picks.every(t=>t.reason.kind==="any")&&(e.fitting<2||e.fitting===e.total);function tt(e,t,a,r=t){if(e.total===0)return s("fit.count.none");const i=e.picks.filter(n=>n.reason.kind==="own_day");if(i.length>0){const n=e.moment.own_days.filter(f=>i.some(b=>b.reason.value===f.name)||(a(f.album_id)?.image_ids.length??0)>0),o=f=>L(A(),{style:"long",type:"conjunction"}).format([...new Set(f)].map(b=>s("shows.quote",{name:b}))),v={day:o(n.map(f=>f.name)),album:o(n.map(f=>a(f.album_id)?.name??""))};return s(`fit.count.day${r?"Now":"Then"}${n.length>1?".more":""}`,v)}return X(e)?s(t?"fit.count.allNow":"fit.count.allThen"):s(t?"fit.count.now":"fit.count.then",{n:e.fitting,fitting:y(e.fitting),total:y(e.total)})}var et=250,at=6,it=3e4,u=class extends N{constructor(...t){super(...t),this.deviceId="",this.landscape=false,this.store=new P(this),this.look="now",this.preview=null,this.shown=null,this.pictures={},this.busy=true,this.error="",this.south=false,this.asked="",this.askedDraft="",this.seq=0,this.timer=0,this.clock=0}static{this.styles=[...O,x`.count{position: relative;margin: var(--af-space-3) 0 var(--af-space-4);max-width: var(--af-measure);font: var(--af-type-body);overflow-wrap: anywhere;text-wrap: pretty;}.picks{display: grid;grid-template-columns: repeat(3, minmax(0, 1fr));grid-template-rows: auto 1fr;gap: var(--af-space-3);margin: 0;padding: 0;list-style: none;transition: opacity var(--af-dur-base) var(--af-ease-std);}.picks[aria-busy="true"]{opacity: var(--af-dim-stale);}li{min-width: 0;}li:first-child{grid-area: span 2 / span 2;}.pic{aspect-ratio: 3 / 4;overflow: hidden;border-radius: var(--af-radius-xs);background: var(--af-surface-sunken);}:host([landscape]) .pic{aspect-ratio: 4 / 3;}.why{margin: var(--af-space-1) 0 0;font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;hyphens: auto;text-wrap: balance;}li:first-child .why{margin-top: var(--af-space-2);font: var(--af-type-ui-strong);color: var(--af-text);}.name{margin: 0;font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;}.pic af-skeleton, .pic af-image{display: block;width: 100%;height: 100%;}@media (prefers-reduced-motion: reduce){.picks{transition: none;}}`]}looks(){return Q(this.store.value.state.timeZone,this.store.value.now(),this.south)}isToday(t){return t.day===C(this.store.value.state.timeZone,this.store.value.now())}noAlbum(){const{source:t="albums",album_ids:a,album_id:r}=this.rotation;return t==="albums"&&(a??[r]).filter(Boolean).length===0}question(){const{id:t,source:a,album_ids:r,target_id:i,rules:n,outside:o}=this.rotation,{entity_id:v,state:f,read:b,days:W}=this.store.value.state.insights,{timeZone:M}=this.store.value.state,Z=this.looks().find(J=>J.id===this.look)?.at||z(M,this.store.value.now());return JSON.stringify([t,this.deviceId,a,r,i,n,o,this.look,Z,v,f,Math.floor(b/10),W])}willUpdate(t){this.looks().some(n=>n.id===this.look)||(this.look="now");const a=this.question(),r=this.error!==""&&JSON.stringify(this.rotation)!==this.askedDraft;if(a===this.asked&&!r)return;const i=this.asked!==""&&t.has("rotation");this.asked=a,this.ask(i?et:0)}connectedCallback(){super.connectedCallback(),this.clock=window.setInterval(()=>this.requestUpdate(),it),this.requestUpdate()}disconnectedCallback(){super.disconnectedCallback(),window.clearInterval(this.clock),window.clearTimeout(this.timer),this.seq+=1,this.asked=""}ask(t){window.clearTimeout(this.timer),this.askedDraft=JSON.stringify(this.rotation);const a=++this.seq;if(this.noAlbum()){this.preview=null,this.shown=null,this.error="",this.busy=false;return}this.busy=true,this.timer=window.setTimeout(()=>{this.load(a)},t)}async load(t){const a=this.looks().find(i=>i.id===this.look),r=this.store.value;try{const i=await r.actions.previewFitting(this.rotation,this.deviceId,a.at);if(t!==this.seq)return;if(this.south=H(i.moment.season,a.day),this.looks().find(o=>o.id===a.id)?.at!==a.at){this.requestUpdate();return}const n=await Promise.all(i.picks.map(async o=>[o.image_id,r.image(o.image_id)??await r.fetchImage(o.image_id).catch(()=>null)]));if(t!==this.seq)return;this.pictures=Object.fromEntries(n),this.preview=i,this.shown=a,this.error=""}catch(i){if(t!==this.seq)return;this.error=_(i)}this.busy=false}renderPicture(t,a,r){const i=this.pictures[t.image_id],n=i?.title||s("fit.untitled"),o=r?V(t.reason,this.shown.day,this.isToday(this.shown)):"";return l`<li>
      <div class="pic">
        <af-image src=${i?.thumb_url??""} alt=${n} avg-color=${i?.avg_color??""} .focal=${i?.focal??[.5,.5]} eager></af-image>
      </div>
      ${o?l`<p class="why">${o}</p>`:h} ${a&&i?.title?l`<p class=${o?"name":"why"}>${i.title}</p>`:h}
    </li>`}renderBody(){const t=this.preview;if(this.noAlbum())return l`<p class="count" role="status">${s("fit.pickAlbum")}</p>`;if(this.error)return l`<af-inline-error headline=${s("fit.failed")} message=${this.error} retry-label=${s("fit.retry")} @af-retry=${()=>this.ask(0)}></af-inline-error>`;const a=t&&this.shown?this.renderPicks(t,this.shown):h;return l`<af-skeleton-gate ?loading=${a===h}>
      <div slot="skeleton">
        <p class="count"><af-skeleton line></af-skeleton></p>
        <ol class="picks">
          ${Array.from({length:at},()=>l`<li>
                <div class="pic"><af-skeleton></af-skeleton></div>
              </li>`)}
        </ol>
      </div>
      ${a}
    </af-skeleton-gate>`}renderPicks(t,a){const r=t.picks.every(i=>i.reason.kind==="own_day"&&i.reason.value===t.picks[0].reason.value);return l`<p class="count" aria-live="polite">${tt(t,a.id==="now",i=>this.store.value.album(i),this.isToday(a))}</p>
      ${t.picks.length>0?l`<ol class="picks" aria-label=${s("fit.picks")} aria-busy=${String(this.busy)}>
              ${t.picks.map((i,n)=>this.renderPicture(i,n===0,n===0||!r))}
            </ol>`:h}`}render(){return l`<fieldset>
      <legend>${s(`fit.head.${this.shown?.id??this.look}`)}</legend>
      <af-segmented
        pairs
        label=${s("fit.look")}
        .options=${this.looks().map(t=>({id:t.id,label:s(`fit.look.${t.id}`)}))}
        .value=${this.look}
        @af-change=${t=>this.look=t.detail}
      ></af-segmented>
      ${this.renderBody()}
    </fieldset>`}};d([g({attribute:false})],u.prototype,"rotation",void 0);d([g({attribute:"device-id"})],u.prototype,"deviceId",void 0);d([g({type:Boolean,reflect:true})],u.prototype,"landscape",void 0);d([c()],u.prototype,"look",void 0);d([c()],u.prototype,"preview",void 0);d([c()],u.prototype,"shown",void 0);d([c()],u.prototype,"pictures",void 0);d([c()],u.prototype,"busy",void 0);d([c()],u.prototype,"error",void 0);u=d([S("af-fitting-picks")],u);var st=1900,F=e=>({name:e.name,day:String(e.day),month:e.month,year:e.year===null?"":String(e.year),album_id:e.album_id}),$=(e,t,a=2024)=>new Date(Date.UTC(a,e-1,t)),rt=e=>T(A(),{month:"long",timeZone:"UTC"}).format($(e,1));function nt(e){return T(A(),{day:"numeric",month:"long",timeZone:"UTC",...e.year?{year:"numeric"}:{}}).format($(e.month,e.day,e.year??void 0))}function B(e,t){const a=Number(t.slice(0,4)),r=e.month===2&&e.day===29&&$(2,29,a).getUTCMonth()!==1;return t.slice(5)===`${String(e.month).padStart(2,"0")}-${String(r?28:e.day).padStart(2,"0")}`}function ot(e,t){const a=Number(t.slice(5,7))*100+Number(t.slice(8)),r=i=>{const n=i.month*100+i.day;return B(i,t)?0:n>=a?n-a:n+1300-a};return[...e].sort((i,n)=>r(i)-r(n))}function lt(e,t,a){if(!e.name.trim())return"name";if(!e.day.trim())return"day";const r=/^\d{1,2}$/.test(e.day.trim())?Number(e.day):0,i=e.year.trim();return r<1||$(e.month,r).getUTCMonth()!==e.month-1?"date":i&&!(/^\d{4}$/.test(i)&&Number(i)>=st&&Number(i)<=Number(t.slice(0,4)))?"year":i&&$(e.month,r,Number(i)).getUTCMonth()!==e.month-1?"date":a.includes(e.album_id)?null:"album"}var dt=(e,t)=>({id:t,name:e.name.trim(),month:e.month,day:Number(e.day),year:e.year.trim()?Number(e.year):null,album_id:e.album_id}),m="new",ht=Array.from({length:12},(e,t)=>t+1),p=class extends N{constructor(...t){super(...t),this.store=new P(this),this.editing="",this.draft={name:"",day:"",month:1,year:"",album_id:""},this.tried=false,this.busy=false,this.error="",this.base=this.draft,this.writing=null}static{this.styles=[...O,x`.add{margin-inline-start: calc(-1 * var(--af-space-4));}.rows{margin: 0 0 var(--af-space-2);padding: 0;list-style: none;}.rows > li{display: flex;align-items: center;}.rows > li + li{border-top: var(--af-border);}.rows af-list-item{flex: 1;min-width: 0;}.rows af-icon-button{flex: none;margin-inline-end: var(--af-space-1);}.form{flex: 1;min-width: 0;display: flex;flex-direction: column;gap: var(--af-space-4);padding: var(--af-space-4) var(--af-row-inset);}.date{display: flex;flex-wrap: wrap;align-items: end;gap: var(--af-space-3);}.date > *{flex: 1 1 var(--af-space-16);min-width: 0;}.date .month{flex: 3 1 var(--af-frame-mini);}.date .year{flex-basis: calc(var(--af-space-16) + var(--af-space-3));}.form .helper{margin: 0;}.intro{max-width: var(--af-measure);margin: 0 0 var(--af-space-2);}.today{color: var(--af-text);font-weight: var(--af-weight-strong);}.gone{color: var(--af-warning-text);}`]}connectedCallback(){super.connectedCallback(),R(this,"af-day-form",this)}updated(){this.isPending()||R(this,"af-day-settled")}isPending(){return this.editing!==""&&JSON.stringify(this.draft)!==JSON.stringify(this.base)}reset(){this.editing=""}adopt(t){[this.editing,this.draft,this.base,this.tried]=[t.editing,t.draft,t.base,t.tried]}get orphaned(){return this.editing!==""&&this.editing!==m&&!this.days.some(t=>t.id===this.editing)}isComplete(){return this.problem()===null}async commit(){if(!this.isPending()||(this.orphaned||await this.save(),!this.isPending()))return true;this.tried=true,await this.updateComplete;const t=this.renderRoot.querySelector(".form");return t?.scrollIntoView?.({block:"nearest"}),t?.querySelector("af-field[error]")?.focus(),false}today(){return C(this.store.value.state.timeZone,this.store.value.now())}get days(){return this.store.value.state.insights.days}async open(t){if(this.isPending()&&!await this.commit())return;const a=this.today();this.editing=t?.id??m,this.draft=t?F(t):{name:"",day:"",month:Number(a.slice(5,7)),year:"",album_id:this.store.value.state.albums.length===1?this.store.value.state.albums[0].id:""},this.base=this.draft,this.tried=false,this.error="",this.updateComplete.then(()=>this.renderRoot.querySelector("af-field.name")?.focus())}async close(){const t=this.editing;this.editing="",await this.updateComplete;const a=this.renderRoot.querySelector(`af-list-item[data-id="${CSS.escape(t)}"]`);D(a??this.renderRoot.querySelector("af-button.add"))}async put(t){this.busy=true,this.error="";try{return await this.store.value.actions.setOwnDays(t),true}catch(a){return this.error=_(a),false}finally{this.busy=false}}problem(){return lt(this.draft,this.today(),this.store.value.state.albums.map(t=>t.id))}save(){if(this.writing)return this.writing;const t=this.write();return t.finally(()=>this.writing=null),this.writing=t}async write(){if(this.tried=true,this.busy||this.problem())return;const t=this.editing===m?`day-${Date.now().toString(36)}`:this.editing,a=this.days.find(i=>i.id===t),r=dt(a?G(this.base,this.draft,F(a)):this.draft,t);if(!await this.put(a?this.days.map(i=>i.id===t?r:i):[...this.days,r]))return false;this.editing=t,await this.close()}async drop(t){if(this.busy||!await this.put(this.days.filter(r=>r.id!==t.id)))return;const a=this.store.value;a.toast(s("days.removed",{name:s("shows.quote",{name:t.name})}),{action:{label:s("days.undo"),run:()=>{a.actions.setOwnDays([...a.state.insights.days,t]).catch(r=>a.toast(s("read.failed",{reason:_(r)}),{tone:"red"}))}}}),await this.updateComplete,D(this.renderRoot.querySelector("af-button.add"))}set(t){this.draft={...this.draft,...t}}onKey(t){if(t.key==="Escape"){const a=t.composedPath();if(a.slice(0,a.indexOf(t.currentTarget)).some(r=>r.localName==="af-sheet"))return;t.preventDefault(),t.stopPropagation(),this.close()}else t.key==="Enter"&&t.composedPath()[0].localName==="input"&&(t.preventDefault(),this.save())}renderForm(){const t=this.draft,a=this.tried?this.problem():null,r=o=>a===o?s(`days.need.${o}`):"",i=r("day")||r("date")||r("year"),n=this.store.value.state.albums;return l`<div class="form" role="group" aria-label=${s("days.legend")} @keydown=${o=>this.onKey(o)}>
      ${this.orphaned?l`<p class="helper gone" role="alert">${s("days.elsewhere")}</p>`:h}
      <af-field
        class="name"
        label=${s("days.name")}
        placeholder=${s("days.name.hint")}
        maxlength=${60}
        .value=${t.name}
        ?error=${a==="name"}
        helper=${r("name")}
        @af-input=${o=>this.set({name:o.detail})}
      ></af-field>
      <div class="date">
        <af-field
          class="day"
          label=${s("days.day")}
          type="tel"
          maxlength="2"
          .value=${t.day}
          ?error=${a==="day"||a==="date"}
          @af-input=${o=>this.set({day:o.detail})}
        ></af-field>
        <af-filter-select
          class="month"
          label=${s("days.month")}
          .options=${ht.map(o=>({id:String(o),label:rt(o)}))}
          .value=${String(t.month)}
          @af-change=${o=>this.set({month:Number(o.detail)})}
        ></af-filter-select>
        <af-field
          class="year"
          label=${s("days.year")}
          type="tel"
          maxlength="4"
          placeholder=${s("days.year.hint")}
          .value=${t.year}
          ?error=${a==="year"}
          @af-input=${o=>this.set({year:o.detail})}
        ></af-field>
      </div>
      <p class="helper ${i?"err":""}" role=${i?"alert":h}>${i||s("days.year.help")}</p>
      <af-filter-select
        class="album"
        label=${s("days.album")}
        .options=${n.map(o=>({id:o.id,label:o.name}))}
        .value=${t.album_id}
        @af-change=${o=>this.set({album_id:o.detail})}
      ></af-filter-select>
      ${a==="album"?l`<p class="helper err" role="alert">${s("days.need.album")}</p>`:h}
      <div class="actions">
        <af-button class="save" ?loading=${this.busy} .action=${()=>this.save()}>${s("days.save")}</af-button>
        <af-button class="cancel" variant="quiet" @click=${()=>{this.close()}}>${s("action.cancel")}</af-button>
      </div>
    </div>`}renderRow(t,a){if(this.editing===t.id)return l`<li>${this.renderForm()}</li>`;const r=this.store.value.album(t.album_id);return l`<li>
      <af-list-item wrap data-id=${t.id} label=${s("days.edit",{name:t.name})} @af-activate=${()=>{this.open(t)}}
        >${t.name}<span slot="meta"
          >${B(t,a)?l`<span class="today">${s("days.today")}</span> · `:h}${nt(t)} · ${r?r.name:l`<span class="gone">${s("days.albumGone")}</span>`}</span
        ></af-list-item
      >
      <af-icon-button icon="trash" label=${s("days.remove",{name:t.name})} @click=${()=>{this.drop(t)}}></af-icon-button>
    </li>`}render(){const t=this.today(),a=ot(this.days,t),r=this.store.value.state.albums.length===0,i=a.length>=30;return l`<fieldset>
      <legend>${s("days.legend")}</legend>
      <p class="helper intro">${s("days.help")}</p>
      ${a.length>0||this.editing===m||this.orphaned?l`<ul class="group rows">
              ${a.map(n=>this.renderRow(n,t))} ${this.editing===m||this.orphaned?l`<li>${this.renderForm()}</li>`:h}
            </ul>`:h}
      ${this.error?l`<p class="helper err" role="alert">${s("read.failed",{reason:this.error})}</p>`:h}
      ${r||i?l`<p class="helper">${r?s("days.noAlbum"):s("days.full",{max:30})}</p>`:this.editing===m?h:l`<af-button class="add" variant="quiet" icon="plus" @click=${()=>{this.open(null)}}>${s("days.add")}</af-button>`}
    </fieldset>`}};d([c()],p.prototype,"editing",void 0);d([c()],p.prototype,"draft",void 0);d([c()],p.prototype,"tried",void 0);d([c()],p.prototype,"busy",void 0);d([c()],p.prototype,"error",void 0);p=d([S("af-own-days")],p);var q=e=>e.entity_name??e.entity_id??"",E=e=>s("read.progress",{n:e.total,read:y(e.read),total:y(e.total)});function ct(e){const t=q(e);return e.state==="paused"?e.resumes_at?s("read.paused",{name:t,time:K(e.resumes_at)}):s("read.pausedOpen",{name:t}):e.state==="limit"?s("read.limit"):e.total===0?s("read.fresh"):e.state!=="done"?"":e.failed>0?`${E(e)}.`:s("read.done",{n:e.total,total:y(e.total)})}var w=class extends N{constructor(...t){super(...t),this.store=new P(this),this.asking="",this.busy=false,this.error=""}static{this.styles=[...O,x`af-switch{padding: var(--af-space-3) var(--af-row-inset);}.detail{display: flex;flex-direction: column;gap: var(--af-space-3);border-top: var(--af-border);border-bottom: 0;}.detail p{margin: 0;max-width: var(--af-measure);font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;}.detail p.ask{font: var(--af-type-body);color: var(--af-text);}.text{max-width: var(--af-measure);margin: 0 0 var(--af-space-2);font: var(--af-type-body);}`]}async configure(t){this.busy=true,this.error="";try{await this.store.value.actions.configureInsights(t),this.asking=""}catch(a){this.error=_(a)}if(this.busy=false,await this.updateComplete,this.error)return false;this.asking||this.focusSwitch()}focusSwitch(){this.renderRoot.querySelector("af-switch")?.shadowRoot?.querySelector("button")?.focus()}async dismiss(){this.asking="",await this.updateComplete,this.focusSwitch()}toggle(t){this.error="",t?this.asking=this.store.value.state.insights.candidates[0]?.entity_id??"":this.asking&&!this.store.value.state.insights.entity_id?this.asking="":(this.asking="",this.configure(null))}renderWho(t,a){const r=n=>t.candidates.some(o=>o.entity_id===n),i=[...[...new Set([a,t.entity_id??a])].filter(n=>!r(n)).map(n=>({entity_id:n,name:n===t.entity_id?q(t):n})),...t.candidates];return i.length<2&&r(a)?h:l`<af-filter-select
      label=${s("read.who")}
      .options=${i.map(n=>({id:n.entity_id,label:n.name}))}
      .value=${a}
      @af-change=${n=>this.asking=n.detail===t.entity_id?"":n.detail}
    ></af-filter-select>`}renderAsk(t){const a=t.candidates.find(r=>r.entity_id===this.asking)?.name??"";return l`<p class="ask" aria-live="polite">${s("read.ask",{name:a})}</p>
      <div class="actions">
        <af-button class="agree" ?loading=${this.busy} .action=${()=>this.configure(this.asking)}>${s("read.agree")}</af-button>
        <af-button class="no" variant="quiet" ?disabled=${this.busy} @click=${()=>{this.dismiss()}}>${s("action.cancel")}</af-button>
      </div>`}renderRunning(t){const a=t.failed>0?s("read.failedPictures",{n:t.failed,failed:y(t.failed)}):"",r=[ct(t),a].filter(Boolean).join(" "),i=t.total>0&&t.state!=="done";return l`<p>${s("read.sent",{name:q(t)})}</p>
      ${i?l`<af-progress-line text=${E(t)} .value=${t.read/t.total}></af-progress-line>`:h} ${r?l`<p class="state" role="status">${r}</p>`:h}`}renderDetail(t){return l`<div class="detail" role=${this.asking?"group":h} aria-label=${this.asking?s("read.switch"):h}>
      ${this.renderWho(t,this.asking||(t.entity_id??""))} ${this.asking?this.renderAsk(t):this.renderRunning(t)}
    </div>`}render(){const t=this.store.value.state.insights,a=t.entity_id!==null,r=l`<legend>${s("read.legend")} <af-help topic="help.schedules.fitting" about=${s("read.legend")}></af-help></legend>`;return!a&&t.candidates.length===0?l`<fieldset>
        ${r}
        <p class="text">${s("read.off")} ${s("read.none")}</p>
        <af-button variant="link" trailing-icon="external" href="/config/integrations/dashboard">${s("read.none.link")}</af-button>
      </fieldset>`:l`<fieldset>
      ${r}
      <div class="group">
        <af-switch
          .checked=${a||this.asking!==""}
          label=${s("read.switch")}
          description=${s(a||this.asking?"read.on":"read.off")}
          ?busy=${this.busy}
          @af-change=${i=>this.toggle(i.detail)}
        ></af-switch>
        ${this.asking||a?this.renderDetail(t):h}
      </div>
      ${this.error?l`<p class="helper err" role="alert">${s("read.failed",{reason:this.error})}</p>`:h}
    </fieldset>`}};d([c()],w.prototype,"asking",void 0);d([c()],w.prototype,"busy",void 0);d([c()],w.prototype,"error",void 0);w=d([S("af-picture-reader")],w);var k=class extends N{constructor(...t){super(...t),this.deviceId="",this.landscape=false}static{this.styles=[j,x`:host{display: flex;flex-direction: column;gap: var(--af-space-6);}`]}render(){return l`<af-fitting-picks .rotation=${this.rotation} device-id=${this.deviceId} ?landscape=${this.landscape}></af-fitting-picks>
      <af-picture-reader></af-picture-reader>
      <af-own-days></af-own-days>`}};d([g({attribute:false})],k.prototype,"rotation",void 0);d([g({attribute:"device-id"})],k.prototype,"deviceId",void 0);d([g({type:Boolean})],k.prototype,"landscape",void 0);k=d([S("af-fitting-block")],k);export{k as AfFittingBlock};
