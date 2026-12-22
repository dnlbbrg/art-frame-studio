import{Bt as a,Gt as A,H as C,Q as M,Qt as z,V as T,X as D,cn as r,ct as R,dn as S,in as F,lt as $,nn as q,on as c,rn as v,st as I,tn as L,x as f}from"./roving-BsrKEPd7.js";import{o as P}from"./return-path-C50UC-RX.js";import{Ct as b,_t as w,i as j,yt as x}from"./store-Gng0Y-57.js";import{f as k,n as B}from"./delivery-DmYTHXur.js";import{t as H}from"./af-delivery-progress-CdYVAlgj.js";import{rt as _}from"./logic-DPpxteYc.js";import"./af-disclosure-CRoRqat6.js";import"./af-empty-Cr2GFSW3.js";import"./af-fields-CzTNRqq6.js";import"./af-filter-register-C07GuutD.js";import"./af-filter-select-D1khGORn.js";import"./af-frame-DtsWthIZ.js";import"./af-page-header-DnX_dzZ-.js";import"./activity-row-BGL5PO0r.js";import{A as U,D as V,M as N,T as Q,i as X,k as O,w as G}from"./logic-B8RtEttf.js";import{r as K,t as W}from"./ui-BDJwmwyF.js";import"./strings-xcWD6_aH.js";var Y=S`.auto{margin-top: var(--af-space-12);}.auto p{margin: 0 0 var(--af-space-5);font: var(--af-type-meta);color: var(--af-text-2);}.examples{display: grid;grid-template-columns: minmax(0, 1fr);gap: var(--af-space-5);}.example-head{display: flex;align-items: center;justify-content: space-between;gap: var(--af-space-3);margin-bottom: var(--af-space-2);}.example h3{margin: 0;font: var(--af-type-sub);}.code{background: var(--af-surface-sunken);border-radius: var(--af-radius-sm);}pre{margin: 0;padding: var(--af-space-4);overflow-x: auto;font: var(--af-type-code);color: var(--af-text);tab-size: 2;}.copy{display: flex;align-items: center;gap: var(--af-space-1);font: var(--af-type-meta);color: var(--af-success-text);}.copy .done{opacity: 0;transform: translateX(var(--af-shift-menu));transition: opacity var(--af-dur-fast) var(--af-ease-out), transform var(--af-dur-fast) var(--af-ease-out);pointer-events: none;}.copy .done.on{opacity: 1;transform: none;}`,Z=1500,J=6048e5,n=class extends I{constructor(...t){super(...t),this.basePath="",this.result="all",this.frame="all",this.search="",this.filtersOpen=false,this.copied="",this.store=new j(this),this.size=new z(this),this.tick=new H(this),this.seen=new Set,this.first=true,this.routeFrame="",this.activity=new A(this,{deactivate:()=>this.filtersOpen=false}),this.onShortcut=e=>{e.detail==="/"&&this.searchField?.focus()}}static{this.styles=[R,Y,S`:host{display: block;}.page{display: flex;flex-direction: column;min-height: var(--_fill, 0px);}.wrap{flex: 1;}.wrap.empty{display: flex;flex-direction: column;}.wrap.empty > af-empty{flex: 1;}.toolbar{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-3) var(--af-space-4);margin-bottom: var(--af-space-6);}.toolbar af-field.search{flex: 1 1 calc(var(--af-toolbar-field-w) * 0.75);min-width: calc(var(--af-toolbar-field-w) * 0.75);max-width: calc(var(--af-toolbar-field-w) * 1.5);}.toolbar af-button.reset{--af-link-color: var(--af-text-2);}.toolbar af-filter-select{flex: 0 1 auto;max-width: min(100%, calc(var(--af-toolbar-field-w) * 1.5));}af-field.search{display: block;}.tools{display: flex;align-items: flex-end;gap: var(--af-space-2);margin-bottom: var(--af-space-5);border-bottom: var(--af-border-strong);}.tools af-field.search{flex: 1 1 auto;width: auto;min-width: 0;margin-bottom: calc(-1 * var(--af-line-w));}.filter-btn{position: relative;flex: none;margin-inline-end: calc((var(--af-icon-size) - var(--af-control-h)) / 2);}.badge{position: absolute;top: 0;right: 0;display: inline-grid;place-items: center;min-width: var(--af-icon-sm);height: var(--af-icon-sm);padding: 0 var(--af-space-1);pointer-events: none;background: var(--af-text);color: var(--af-surface-ground);border-radius: var(--af-radius-xs);font: var(--af-type-meta);font-weight: var(--af-weight-strong);font-variant-numeric: tabular-nums;}.sheet-registers{display: flex;flex-direction: column;gap: var(--af-space-6);}.sheet-group h3{margin: 0 0 var(--af-space-2);font: var(--af-type-meta);color: var(--af-text-2);}h2.day{margin: var(--af-space-8) 0 var(--af-space-2);font: var(--af-type-section);}h2.day:first-of-type{margin-top: 0;}.group{display: block;}.showing{display: flex;flex-wrap: wrap;justify-content: center;align-items: flex-start;gap: var(--af-space-8) var(--af-space-6);margin: 0;padding: 0;list-style: none;}:host([narrow]) .showing{display: grid;grid-template-columns: repeat(2, minmax(0, 1fr));gap: var(--af-space-6) var(--af-space-4);}.showing li{display: flex;flex-direction: column;align-items: center;width: calc(var(--af-frame-mini) + var(--af-space-8));min-width: 0;text-align: center;}:host([narrow]) .showing li{width: auto;}.showing .stage{display: flex;align-items: flex-end;justify-content: center;min-height: var(--af-frame-mini);margin-bottom: var(--af-space-3);}.showing .name{font: var(--af-type-ui-strong);overflow-wrap: anywhere;}.showing .title{font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;}`]}connectedCallback(){super.connectedCallback(),this.watchFill(),this.addEventListener("af-shortcut",this.onShortcut)}disconnectedCallback(){super.disconnectedCallback(),this.fillObserver?.disconnect(),this.fillObserver=void 0,this.removeEventListener("af-shortcut",this.onShortcut)}watchFill(){const t=this.fillObserver?null:K(this);t&&(this.fillObserver=new ResizeObserver(()=>{const e=this.parentElement?getComputedStyle(this.parentElement):null,s=e?(parseFloat(e.paddingTop)||0)+(parseFloat(e.paddingBottom)||0):0;this.style.setProperty("--_fill",`${Math.max(0,t.clientHeight-s)}px`)}),this.fillObserver.observe(t))}willUpdate(t){const e=this.route?.params[0]??"";t.has("route")&&e!==this.routeFrame&&(this.routeFrame=e,this.frame=e&&this.store.value.frame(e)?e:"all")}updated(){const t=[...this.renderRoot.querySelectorAll("af-activity-row")],e=t.filter(s=>!this.seen.has(s.dataset.id??""));for(const s of t)this.seen.add(s.dataset.id??"");if(this.first&&t.length)this.first=false;else if(!this.first)for(const s of e)M(s,[{opacity:0,transform:`translateY(${-D.under}px)`},{opacity:1,transform:"none"}],{duration:T.slow,easing:C.out,fill:"backwards"})}async copy(t,e){if(!await W(e)){this.store.value.toast(a("activity.copyFailed"),{tone:"red"});return}this.copied=t,window.setTimeout(()=>this.copied=this.copied===t?"":this.copied,Z)}resultOptions(t){return G.map(e=>({id:e,label:e==="all"?a("activity.filter.all"):e==="active"?a("activity.filter.active"):a(`phase.${e}.label`),count:t[e]}))}frameOptions(){const t=this.store.value;return[{id:"all",label:a("activity.filter.all")},...t.house().flat.map(e=>({id:e.info.device_id,label:t.frameName(e.info.device_id)}))]}registers(t){const e=(s,o)=>r`<div class="sheet-group">
        <h3 aria-hidden="true">${s}</h3>
        ${o}
      </div>`;return r`${e(a("activity.filter.result"),r`<af-filter-register
        variant="list"
        hide-legend
        label=${a("activity.filter.result")}
        .options=${this.resultOptions(t)}
        value=${this.result}
        @af-change=${s=>this.result=s.detail}
      ></af-filter-register>`)}
    ${this.store.value.house().flat.length>1?e(a("activity.filter.frame"),r`<af-filter-register
              variant="list"
              hide-legend
              label=${a("activity.filter.frame")}
              .options=${this.frameOptions()}
              value=${this.frame}
              @af-change=${s=>this.frame=s.detail}
            ></af-filter-register>`):c}`}toolbar(t,e){const s=this.result!=="all"||this.frame!=="all"||this.search.trim()!=="";return r`<div class="toolbar">
      ${t}
      <af-filter-select
        label=${a("activity.filter.result")}
        .options=${this.resultOptions(e)}
        .value=${this.result}
        @af-change=${o=>this.result=o.detail}
      ></af-filter-select>
      ${this.store.value.house().flat.length>1?r`<af-filter-select
              class="frame"
              label=${a("activity.filter.frame")}
              .options=${this.frameOptions()}
              .value=${this.frame}
              @af-change=${o=>this.frame=o.detail}
            ></af-filter-select>`:c}
      ${s?r`<af-button class="reset" variant="link" @click=${()=>this.resetFromToolbar()}>${a("activity.reset")}</af-button>`:c}
    </div>`}resetFromToolbar(){this.reset(),this.updateComplete.then(()=>this.renderRoot.querySelector("af-field.search")?.focus())}reset(){this.result="all",this.frame="all",this.search=""}noMatch(t,e,s){const o=this.store.value,i=r`<af-button variant="secondary" @click=${()=>this.reset()}>${a("activity.reset")}</af-button>`,l=t.filter(p=>Date.parse(p.created_at)>=s-J),u=l.every(p=>["shown","replaced"].includes(N(p)));if(this.result==="failed"&&e.failed===0&&!this.search.trim()&&l.length>0&&u)return r`<af-empty headline=${a("activity.noMatch.failed.title")} text=${a("activity.noMatch.failed.text",{count:l.length})}>${i}</af-empty>`;const h=this.frame==="all"?void 0:o.frame(this.frame),d=h&&l.length===0?a("activity.noMatch.text",{frame:o.frameName(this.frame)}):"";return r`<af-empty headline=${a("activity.noMatch.title")} text=${d}> ${h?.current_url?this.lastImage(h):c}${i} </af-empty>`}lastImage(t){const{frames:e}=this.store.value.state,s=w(t.info);return r`<af-frame
      slot="object"
      shadow
      orientation=${k(t.info.mounting)}
      .scale=${b(s,_.frameMini,x(e))}
      gen=${s.gen}
      size=${s.size}
      color=${s.color}
      src=${t.current_url??""}
      avg-color=${t.avg_color??""}
      alt=${t.current_title??""}
      .mat=${t.info.mat_percent}
      state="idle"
      .arrival=${B(this.store.value.lastDelivery(t.info.device_id),t.confirm_stats,this.tick.now)}
    ></af-frame>`}firstSend(){const{frames:t,isAdmin:e}=this.store.value.state,s=t.length,o=x(t);return r`<af-empty stack headline=${a("activity.empty.title")} text=${a("activity.empty.text")}>
      <ul slot="object" class="showing" aria-label=${a(s===1?"activity.now.one":"activity.now.many",{n:s})}>
        ${t.map(i=>{const l=w(i.info);return r`<li>
            <div class="stage">
              <af-frame
                shadow
                orientation=${k(i.info.mounting)}
                .scale=${b(l,_.frameMini,o)}
                gen=${l.gen}
                size=${l.size}
                color=${l.color}
                src=${i.current_url??""}
                avg-color=${i.avg_color??""}
                alt=${i.current_title??""}
                .mat=${i.info.mat_percent}
                state=${i.status?i.status.online===false?"offline":i.current_url?"idle":"empty":"loading"}
              ></af-frame>
            </div>
            <span class="name">${i.info.name}</span>
            ${i.current_title?r`<span class="title">${i.current_title}</span>`:c}
          </li>`})}
      </ul>
      ${e?r`<af-button variant="primary" icon="send" @click=${()=>$(this,"af-navigate",`${this.basePath}/frames`)}>${a("activity.empty.send")}</af-button>`:c}
      <span slot="after">${a("activity.now.sub")}</span>
    </af-empty>`}examples(){const t=this.store.value.state,e=t.frames.find(i=>i.info.device_id===this.frame)??t.frames[0],s=t.deliveries.find(i=>i.device_id===e?.info.device_id)?.image_id??t.deliveries[0]?.image_id,o=X(e,t.albums[0],s);return r`<af-disclosure class="auto" heading=${a("activity.auto.title")}>
      <p>${a("activity.auto.text")} <af-help topic="help.automation.show"></af-help></p>
      <div class="examples">
        ${o.map(i=>r`<div class="example">
              <div class="example-head">
                <h3>
                  ${a(`activity.auto.${i.id}`)}
                  <af-help
                    topic=${i.id==="temporary"?"help.automation.temporary":i.id==="random"?"help.automation.random":"help.automation.events"}
                    about=${a(`activity.auto.${i.id}`)}
                  ></af-help>
                </h3>
                <div class="copy">
                  <span class="done ${this.copied===i.id?"on":""}" aria-live="polite">${this.copied===i.id?a("activity.copied"):""}</span>
                  <af-icon-button size="sm" icon=${this.copied===i.id?"check":"copy"} label=${a("action.copy")} @click=${()=>{this.copy(i.id,i.yaml)}}></af-icon-button>
                </div>
              </div>
              <div class="code">
                <pre><code>${i.yaml}</code></pre>
              </div>
            </div>`)}
      </div>
    </af-disclosure>`}render(){const t=this.store.value.state.deliveries,e=this.tick.now,s=this.size.value==="narrow";this.toggleAttribute("narrow",s);const o={result:this.result,frame:this.frame,query:this.search},i=O(t,{...o,result:"all",query:""}),l=O(t,o),u=U(l,e),h=Q(t,e),d=(this.result!=="all"?1:0)+(this.frame!=="all"?1:0),p=V(i),g=r`<af-field
      class="search"
      variant="search"
      label=${a("activity.search")}
      placeholder=${a("activity.search")}
      .value=${this.search}
      @af-input=${y=>this.search=y.detail}
    ></af-field>`,E=s?r`<div class="tools">
            ${g}
            <span class="filter-btn">
              <af-icon-button icon="sliders" label=${d?a("activity.filterActive",{n:d}):a("activity.filter")} @click=${()=>this.filtersOpen=true}></af-icon-button>
              ${d?r`<span class="badge" aria-hidden="true">${d}</span>`:c}
            </span>
          </div>
          <af-sheet ?open=${this.filtersOpen} heading=${a("activity.filter")} @af-close=${()=>this.filtersOpen=false}>
            <div class="sheet-registers">${this.registers(p)}</div>
            <af-button slot="footer" variant="quiet" @click=${()=>this.reset()}>${a("activity.reset")}</af-button>
            <af-button slot="footer" variant="primary" @click=${()=>this.filtersOpen=false}>${a("activity.show",{n:l.length})}</af-button>
          </af-sheet>`:c;return r`<div class="page">
      <af-page-header heading=${a("nav.activity")} fact=${h.text} ?problem=${h.problem}><af-help slot="help" topic="help.activity" about=${a("nav.activity")}></af-help></af-page-header>
      <div class="wrap ${t.length===0?"empty":""}">
        ${t.length===0&&this.store.value.state.frames.length>0?this.firstSend():t.length===0?r`<af-empty headline=${a("activity.empty.title")} text=${a("activity.empty.text")}>
                  <af-button variant="primary" @click=${()=>$(this,"af-navigate",`${this.basePath}/frames`)}>${a("activity.empty.action")}</af-button>
                  <af-help slot="help" text topic="help.send"></af-help>
                </af-empty>`:r`${E} ${s?c:this.toolbar(g,p)}
                ${u.length===0?this.noMatch(i,p,e):u.map(y=>r`<h2 class="day">${y.label}</h2>
                            <div class="group">
                              ${P(y.items,m=>m.id,m=>r`<af-activity-row data-id=${m.id} expandable show-frame ?open=${m.id===this.route?.query.delivery} .delivery=${m}></af-activity-row>`)}
                            </div>`)}`}
        ${this.examples()}
      </div>
    </div>`}};f([F({attribute:false})],n.prototype,"route",void 0);f([F()],n.prototype,"basePath",void 0);f([v()],n.prototype,"result",void 0);f([v()],n.prototype,"frame",void 0);f([v()],n.prototype,"search",void 0);f([v()],n.prototype,"filtersOpen",void 0);f([v()],n.prototype,"copied",void 0);f([q("af-field.search")],n.prototype,"searchField",void 0);n=f([L("af-view-activity")],n);export{n as AfViewActivity};
