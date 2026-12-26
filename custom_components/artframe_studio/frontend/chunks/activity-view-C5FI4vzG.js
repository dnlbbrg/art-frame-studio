import{A as h,Cn as M,Dn as f,Mn as F,Sn as C,Tn as E,X as R,Z as z,Zt as a,_t as T,at as q,fn as D,kn as s,mt as L,st as I,vt as j,wn as g,yn as P,yt as w}from"./roving-BhZb0WTR.js";import{o as B}from"./return-path-xLHNqixb.js";import{bt as x,i as H,vt as k,wt as _}from"./store-DC3FA9-B.js";import{f as S,n as U}from"./delivery-BUij72vv.js";import{t as V}from"./af-delivery-progress-x9lT6Vdg.js";import{rt as O}from"./logic-D49CWRpS.js";import"./af-empty-TJfcP-9F.js";import"./af-fields-Cg3kvUfk.js";import"./af-filter-register-J0ci8NgF.js";import"./af-filter-select-RxQ5DBAk.js";import"./af-frame-bnvx5uxY.js";import"./af-page-header-BhCKjJVa.js";import"./activity-row-Bz_PCRaK.js";import"./af-disclosure-O1iA8q1z.js";import{A as Z,D as N,M as X,T as K,i as W,k as $,w as Y}from"./logic-B93kEhId.js";import{r as G,t as J}from"./ui-BDJwmwyF.js";import"./strings-DFhBbly_.js";function Q(v,e,t,i){const l=v.frames.find(o=>o.info.device_id===e)??v.frames[0],r=v.deliveries.find(o=>o.device_id===l?.info.device_id)?.image_id??v.deliveries[0]?.image_id,n=W(l,v.albums[0],r);return s`<af-disclosure class="auto" heading=${a("activity.auto.title")}>
    <p>${a("activity.auto.text")} <af-help topic="help.automation.show"></af-help></p>
    <div class="examples">
      ${n.map(o=>s`<div class="example">
            <div class="example-head">
              <h3>
                ${a(`activity.auto.${o.id}`)}
                <af-help
                  topic=${o.id==="temporary"?"help.automation.temporary":o.id==="random"?"help.automation.random":"help.automation.events"}
                  about=${a(`activity.auto.${o.id}`)}
                ></af-help>
              </h3>
              <div class="copy">
                <span class="done ${t===o.id?"on":""}" aria-live="polite">${t===o.id?a("activity.copied"):""}</span>
                <af-icon-button size="sm" icon=${t===o.id?"check":"copy"} label=${a("action.copy")} @click=${()=>i(o.id,o.yaml)}></af-icon-button>
              </div>
            </div>
            <div class="code">
              <pre><code>${o.yaml}</code></pre>
            </div>
          </div>`)}
    </div>
  </af-disclosure>`}var tt=F`.auto{margin-top: var(--af-space-12);}.auto p{margin: 0 0 var(--af-space-5);font: var(--af-type-meta);color: var(--af-text-2);}.examples{display: grid;grid-template-columns: minmax(0, 1fr);gap: var(--af-space-5);}.example-head{display: flex;align-items: center;justify-content: space-between;gap: var(--af-space-3);margin-bottom: var(--af-space-2);}.example h3{margin: 0;font: var(--af-type-sub);}.code{background: var(--af-surface-sunken);border-radius: var(--af-radius-sm);}pre{margin: 0;padding: var(--af-space-4);overflow-x: auto;font: var(--af-type-code);color: var(--af-text);tab-size: 2;}.copy{display: flex;align-items: center;gap: var(--af-space-1);font: var(--af-type-meta);color: var(--af-success-text);}.copy .done{opacity: 0;transform: translateX(var(--af-shift-menu));transition: opacity var(--af-dur-fast) var(--af-ease-out), transform var(--af-dur-fast) var(--af-ease-out);pointer-events: none;}.copy .done.on{opacity: 1;transform: none;}`,et=1500,at=6048e5,c=class extends T{constructor(...e){super(...e),this.basePath="",this.result="all",this.frame="all",this.search="",this.filtersOpen=false,this.copied="",this.store=new H(this),this.size=new P(this),this.tick=new V(this),this.seen=new Set,this.first=true,this.routeFrame="",this.activity=new D(this,{deactivate:()=>this.filtersOpen=false}),this.onShortcut=t=>{t.detail==="/"&&this.searchField?.focus()},this.onReveal=async()=>{this.unfilter(),await this.updateComplete;const t=[...this.renderRoot.querySelectorAll("af-activity-row")].find(i=>i.dataset.id===this.route?.query.delivery);t&&(t.open?t.scrollIntoView?.({block:"nearest",behavior:L()?"auto":"smooth"}):t.open=true,await t.focusRevealed())}}static{this.styles=[j,tt,F`:host{display: block;}.page{display: flex;flex-direction: column;min-height: var(--_fill, 0px);}.wrap{flex: 1;}.wrap.empty{display: flex;flex-direction: column;}.wrap.empty > af-empty{flex: 1;}.toolbar{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-3) var(--af-space-4);margin-bottom: var(--af-space-6);}.toolbar af-field.search{flex: 1 1 calc(var(--af-toolbar-field-w) * 0.75);min-width: calc(var(--af-toolbar-field-w) * 0.75);max-width: calc(var(--af-toolbar-field-w) * 1.5);}.toolbar af-button.reset{--af-link-color: var(--af-text-2);}.toolbar af-filter-select{flex: 0 1 auto;max-width: min(100%, calc(var(--af-toolbar-field-w) * 1.5));}af-field.search{display: block;}.tools{display: flex;align-items: flex-end;gap: var(--af-space-2);margin-bottom: var(--af-space-5);border-bottom: var(--af-border-strong);}.tools af-field.search{flex: 1 1 auto;width: auto;min-width: 0;margin-bottom: calc(-1 * var(--af-line-w));}.filter-btn{position: relative;flex: none;margin-inline-end: calc((var(--af-icon-size) - var(--af-control-h)) / 2);}.badge{position: absolute;top: 0;right: 0;display: inline-grid;place-items: center;min-width: var(--af-icon-sm);height: var(--af-icon-sm);padding: 0 var(--af-space-1);pointer-events: none;background: var(--af-text);color: var(--af-surface-ground);border-radius: var(--af-radius-xs);font: var(--af-type-meta);font-weight: var(--af-weight-strong);font-variant-numeric: tabular-nums;}.sheet-registers{display: flex;flex-direction: column;gap: var(--af-space-6);}.sheet-group h3{margin: 0 0 var(--af-space-2);font: var(--af-type-meta);color: var(--af-text-2);}h2.day{margin: var(--af-space-8) 0 var(--af-space-2);font: var(--af-type-section);}h2.day:first-of-type{margin-top: 0;}.group{display: block;}.showing{display: flex;flex-wrap: wrap;justify-content: center;align-items: flex-start;gap: var(--af-space-8) var(--af-space-6);margin: 0;padding: 0;list-style: none;}:host([narrow]) .showing{display: grid;grid-template-columns: repeat(2, minmax(0, 1fr));gap: var(--af-space-6) var(--af-space-4);}.showing li{display: flex;flex-direction: column;align-items: center;width: calc(var(--af-frame-mini) + var(--af-space-8));min-width: 0;text-align: center;}:host([narrow]) .showing li{width: auto;}.showing .stage{display: flex;align-items: flex-end;justify-content: center;min-height: var(--af-frame-mini);margin-bottom: var(--af-space-3);}.showing .name{font: var(--af-type-ui-strong);overflow-wrap: anywhere;}.showing .title{font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;}`]}connectedCallback(){super.connectedCallback(),this.watchFill(),this.addEventListener("af-shortcut",this.onShortcut),this.addEventListener("af-reveal",this.onReveal)}disconnectedCallback(){super.disconnectedCallback(),this.fillObserver?.disconnect(),this.fillObserver=void 0,this.removeEventListener("af-shortcut",this.onShortcut),this.removeEventListener("af-reveal",this.onReveal)}watchFill(){const e=this.fillObserver?null:G(this);e&&(this.fillObserver=new ResizeObserver(()=>{const t=this.parentElement?getComputedStyle(this.parentElement):null,i=t?(parseFloat(t.paddingTop)||0)+(parseFloat(t.paddingBottom)||0):0;this.style.setProperty("--_fill",`${Math.max(0,e.clientHeight-i)}px`)}),this.fillObserver.observe(e))}unfilter(){const e=this.route?.query.delivery,t=this.store.value.state.deliveries.find(i=>i.id===e);!t||$([t],{result:this.result,frame:this.frame,query:this.search}).length||(this.result="all",this.search="",this.frame=t.device_id===this.routeFrame?this.routeFrame:"all")}willUpdate(e){const t=this.route?.params[0]??"";e.has("route")&&t!==this.routeFrame&&(this.routeFrame=t,this.frame=t&&this.store.value.frame(t)?t:"all"),e.has("route")&&this.unfilter()}updated(){const e=[...this.renderRoot.querySelectorAll("af-activity-row")],t=e.filter(i=>!this.seen.has(i.dataset.id??""));for(const i of e)this.seen.add(i.dataset.id??"");if(this.first&&e.length)this.first=false;else if(!this.first)for(const i of t)I(i,[{opacity:0,transform:`translateY(${-q.under}px)`},{opacity:1,transform:"none"}],{duration:R.slow,easing:z.out,fill:"backwards"})}async copy(e,t){if(!await J(t)){this.store.value.toast(a("activity.copyFailed"),{tone:"red"});return}this.copied=e,window.setTimeout(()=>this.copied=this.copied===e?"":this.copied,et)}resultOptions(e){return Y.map(t=>({id:t,label:t==="all"?a("activity.filter.all"):t==="active"?a("activity.filter.active"):a(`phase.${t}.label`),count:e[t]}))}frameOptions(){const e=this.store.value;return[{id:"all",label:a("activity.filter.all")},...e.house().flat.map(t=>({id:t.info.device_id,label:e.frameName(t.info.device_id)}))]}registers(e){const t=(i,l)=>s`<div class="sheet-group">
        <h3 aria-hidden="true">${i}</h3>
        ${l}
      </div>`;return s`${t(a("activity.filter.result"),s`<af-filter-register
        variant="list"
        hide-legend
        label=${a("activity.filter.result")}
        .options=${this.resultOptions(e)}
        value=${this.result}
        @af-change=${i=>this.result=i.detail}
      ></af-filter-register>`)}
    ${this.store.value.house().flat.length>1?t(a("activity.filter.frame"),s`<af-filter-register
              variant="list"
              hide-legend
              label=${a("activity.filter.frame")}
              .options=${this.frameOptions()}
              value=${this.frame}
              @af-change=${i=>this.frame=i.detail}
            ></af-filter-register>`):f}`}toolbar(e,t){const i=this.result!=="all"||this.frame!=="all"||this.search.trim()!=="";return s`<div class="toolbar">
      ${e}
      <af-filter-select
        label=${a("activity.filter.result")}
        .options=${this.resultOptions(t)}
        .value=${this.result}
        @af-change=${l=>this.result=l.detail}
      ></af-filter-select>
      ${this.store.value.house().flat.length>1?s`<af-filter-select
              class="frame"
              label=${a("activity.filter.frame")}
              .options=${this.frameOptions()}
              .value=${this.frame}
              @af-change=${l=>this.frame=l.detail}
            ></af-filter-select>`:f}
      ${i?s`<af-button class="reset" variant="link" @click=${()=>this.resetFromToolbar()}>${a("activity.reset")}</af-button>`:f}
    </div>`}resetFromToolbar(){this.reset(),this.updateComplete.then(()=>this.renderRoot.querySelector("af-field.search")?.focus())}reset(){this.result="all",this.frame="all",this.search=""}noMatch(e,t,i){const l=this.store.value,r=s`<af-button variant="secondary" @click=${()=>this.reset()}>${a("activity.reset")}</af-button>`,n=e.filter(p=>Date.parse(p.created_at)>=i-at),o=n.every(p=>["shown","replaced"].includes(X(p)));if(this.result==="failed"&&t.failed===0&&!this.search.trim()&&n.length>0&&o)return s`<af-empty headline=${a("activity.noMatch.failed.title")} text=${a("activity.noMatch.failed.text",{count:n.length})}>${r}</af-empty>`;const m=this.frame==="all"?void 0:l.frame(this.frame),u=m&&n.length===0?a("activity.noMatch.text",{frame:l.frameName(this.frame)}):"";return s`<af-empty headline=${a("activity.noMatch.title")} text=${u}> ${m?.current_url?this.lastImage(m):f}${r} </af-empty>`}lastImage(e){const{frames:t}=this.store.value.state,i=k(e.info);return s`<af-frame
      slot="object"
      shadow
      orientation=${S(e.info.mounting)}
      .scale=${_(i,O.frameMini,x(t))}
      gen=${i.gen}
      size=${i.size}
      color=${i.color}
      src=${e.current_url??""}
      avg-color=${e.avg_color??""}
      alt=${e.current_title??""}
      .mat=${e.info.mat_percent}
      state="idle"
      .arrival=${U(this.store.value.lastDelivery(e.info.device_id),e.confirm_stats,this.tick.now)}
    ></af-frame>`}firstSend(){const{frames:e,isAdmin:t}=this.store.value.state,i=e.length,l=x(e);return s`<af-empty stack headline=${a("activity.empty.title")} text=${a("activity.empty.text")}>
      <ul slot="object" class="showing" aria-label=${a(i===1?"activity.now.one":"activity.now.many",{n:i})}>
        ${e.map(r=>{const n=k(r.info);return s`<li>
            <div class="stage">
              <af-frame
                shadow
                orientation=${S(r.info.mounting)}
                .scale=${_(n,O.frameMini,l)}
                gen=${n.gen}
                size=${n.size}
                color=${n.color}
                src=${r.current_url??""}
                avg-color=${r.avg_color??""}
                alt=${r.current_title??""}
                .mat=${r.info.mat_percent}
                state=${r.status?r.status.online===false?"offline":r.current_url?"idle":"empty":"loading"}
              ></af-frame>
            </div>
            <span class="name">${r.info.name}</span>
            ${r.current_title?s`<span class="title">${r.current_title}</span>`:f}
          </li>`})}
      </ul>
      ${t?s`<af-button variant="primary" icon="send" @click=${()=>w(this,"af-navigate",`${this.basePath}/frames`)}>${a("activity.empty.send")}</af-button>`:f}
      <span slot="after">${a("activity.now.sub")}</span>
    </af-empty>`}render(){const e=this.store.value.state.deliveries,t=this.tick.now,i=this.size.value==="narrow";this.toggleAttribute("narrow",i);const l={result:this.result,frame:this.frame,query:this.search},r=$(e,{...l,result:"all",query:""}),n=$(e,l),o=Z(n,t),m=K(e,t),u=(this.result!=="all"?1:0)+(this.frame!=="all"?1:0),p=N(r),b=s`<af-field
      class="search"
      variant="search"
      label=${a("activity.search")}
      placeholder=${a("activity.search")}
      .value=${this.search}
      @af-input=${y=>this.search=y.detail}
    ></af-field>`,A=i?s`<div class="tools">
            ${b}
            <span class="filter-btn">
              <af-icon-button icon="sliders" label=${u?a("activity.filterActive",{n:u}):a("activity.filter")} @click=${()=>this.filtersOpen=true}></af-icon-button>
              ${u?s`<span class="badge" aria-hidden="true">${u}</span>`:f}
            </span>
          </div>
          <af-sheet ?open=${this.filtersOpen} heading=${a("activity.filter")} @af-close=${()=>this.filtersOpen=false}>
            <div class="sheet-registers">${this.registers(p)}</div>
            <af-button slot="footer" variant="quiet" @click=${()=>this.reset()}>${a("activity.reset")}</af-button>
            <af-button slot="footer" variant="primary" @click=${()=>this.filtersOpen=false}>${a("activity.show",{n:n.length})}</af-button>
          </af-sheet>`:f;return s`<div class="page">
      <af-page-header heading=${a("nav.activity")} fact=${m.text} ?problem=${m.problem}><af-help slot="help" topic="help.activity" about=${a("nav.activity")}></af-help></af-page-header>
      <div class="wrap ${e.length===0?"empty":""}">
        ${e.length===0&&this.store.value.state.frames.length>0?this.firstSend():e.length===0?s`<af-empty headline=${a("activity.empty.title")} text=${a("activity.empty.text")}>
                  <af-button variant="primary" @click=${()=>w(this,"af-navigate",`${this.basePath}/frames`)}>${a("activity.empty.action")}</af-button>
                  <af-help slot="help" text topic="help.send"></af-help>
                </af-empty>`:s`${A} ${i?f:this.toolbar(b,p)}
                ${o.length===0?this.noMatch(r,p,t):o.map(y=>s`<h2 class="day">${y.label}</h2>
                            <div class="group">
                              ${B(y.items,d=>d.id,d=>s`<af-activity-row data-id=${d.id} expandable show-frame ?open=${d.id===this.route?.query.delivery} .delivery=${d}></af-activity-row>`)}
                            </div>`)}`}
        ${Q(this.store.value.state,this.frame,this.copied,(y,d)=>{this.copy(y,d)})}
      </div>
    </div>`}};h([E({attribute:false})],c.prototype,"route",void 0);h([E()],c.prototype,"basePath",void 0);h([g()],c.prototype,"result",void 0);h([g()],c.prototype,"frame",void 0);h([g()],c.prototype,"search",void 0);h([g()],c.prototype,"filtersOpen",void 0);h([g()],c.prototype,"copied",void 0);h([M("af-field.search")],c.prototype,"searchField",void 0);c=h([C("af-view-activity")],c);export{c as AfViewActivity};
