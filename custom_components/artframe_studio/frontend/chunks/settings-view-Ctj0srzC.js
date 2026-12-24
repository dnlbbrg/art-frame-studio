import{A as u,Bt as H,C as tt,Dn as c,Gt as pt,Ht as ut,Lt as ht,Mn as x,Sn as F,Tn as m,Vt as V,Wt as f,X as _,Z as E,Zt as a,_t as N,at as ft,fn as vt,ft as mt,gt,in as G,kn as s,ln as bt,mt as et,ot as B,pt as D,st as yt,tt as I,vt as z,wn as R,wt,yn as $t,yt as xt}from"./roving-BhZb0WTR.js";import{n as kt}from"./delivery-BhP8SZFB.js";import"./af-empty-TJfcP-9F.js";import{Ot as St,St as _t,i as at,s as At,u as Rt,wt as Ct}from"./store-gaRpRXnZ.js";import"./af-frame-Dgw3QaDN.js";import"./af-list-item-uqj8wFM1.js";import"./af-menu-DvXtNwUN.js";import"./af-page-header-BhCKjJVa.js";import{c as Et,o as Mt}from"./return-path-xLHNqixb.js";import"./af-skeleton-i3Cq3VnG.js";import{H as Tt,K as O,U as Ft,X as Nt,ft as zt,it as U,m as X,mt as Pt}from"./logic-AeS3WCES.js";import{t as Dt}from"./ui-BDJwmwyF.js";import{a as Ot,c as rt,d as Lt,f as Ut,i as qt,l as st,n as Xt,o as Bt,r as C,s as It,t as W,u as jt}from"./budget-meter-nfvE41dZ.js";import{r as Ht}from"./forecast-xBqYCY63.js";import"./af-fields-Cg3kvUfk.js";var A=class extends N{constructor(...t){super(...t),this.value=0,this.format=e=>f(Math.round(e)),this.countIn=false,this.counting=null,this.previous="",this.counted=false,this.stop=()=>{}}static{this.styles=[z,x`:host{display: inline-flex;align-items: baseline;font-variant-numeric: tabular-nums;font-weight: var(--af-weight-strong);letter-spacing: var(--af-track-figure);line-height: var(--af-lh-tight);font-size: var(--af-roll-size, inherit);color: var(--af-roll-color, inherit);transition: color var(--af-dur-color) var(--af-ease-std);}.digits{display: inline-flex;overflow: hidden;line-height: var(--af-lh-tight);}.d{display: inline-block;}`]}text(){return this.format(Math.max(0,this.counting??this.value))}disconnectedCallback(){super.disconnectedCallback(),this.stop(),this.counting=null}firstUpdated(){!this.countIn||this.counted||this.value<=0||et()||(this.counted=true,this.counting=0,this.stop=mt(this,()=>{this.stop=gt(0,this.value,_.sweep,t=>{this.counting=t>=this.value?null:t})}))}updated(t){if(t.has("value")&&t.get("value")!==void 0&&this.counting!==null){this.stop(),this.counting=null;return}if(!t.has("value")||this.counting!==null){this.previous=this.text();return}const e=this.text();if(this.previous&&this.previous!==e){const r=[...this.previous].reverse();[...this.renderRoot.querySelectorAll(".d")].reverse().forEach((n,i)=>{n.textContent!==r[i]&&yt(n,[{transform:`translateY(${ft.under}px)`,opacity:0},{transform:"none",opacity:1}],{duration:_.base,easing:E.out})})}this.previous=e}render(){const t=this.text(),e=[...t];return s`<span class="sr-only">${t}</span
      ><span class="digits" aria-hidden="true"
        >${Mt(e.map((r,n)=>({ch:r,key:e.length-n})),r=>r.key,({ch:r})=>/\d/.test(r)?s`<span class="d">${r}</span>`:s`<span>${r}</span>`)}</span
      >`}};u([m({type:Number})],A.prototype,"value",void 0);u([m({attribute:false})],A.prototype,"format",void 0);u([m({type:Boolean,attribute:"count-in"})],A.prototype,"countIn",void 0);u([R()],A.prototype,"counting",void 0);A=u([F("af-rolling-number")],A);var it=1e4,nt=1e3,ot=9500,Vt=100,Gt=500,Wt=450,Yt=2e3;function Y(h){const t=Number(h);return h.trim()!==""&&Number.isInteger(t)&&t%Vt===0&&t>=1e3&&t<=9500?t:null}function Z(){return a("set.budget.shareRange",{min:f(nt),max:f(ot),limit:f(it)})}var S=class extends N{constructor(...t){super(...t),this.share=0,this.admin=false,this.draft=null,this.status="idle",this.message="",this.store=new at(this),this.timer=0,this.statusTimer=0,this.saving=false}static{this.styles=[z,x`:host{display: flex;flex-direction: column;align-items: flex-start;gap: var(--af-space-3);}p{margin: 0;font: var(--af-type-meta);color: var(--af-text-2);text-wrap: pretty;}.line{margin-top: calc(-1 * var(--af-space-2));color: var(--af-text-3);}.line.saved{color: var(--af-success-text);}.line.error{color: var(--af-danger-text);}`]}disconnectedCallback(){super.disconnectedCallback(),this.timer&&this.commit(),window.clearTimeout(this.statusTimer)}onInput(t){this.draft=t,window.clearTimeout(this.timer),this.timer=0,Y(t)!==null&&(this.status==="error"&&(this.status="idle"),this.timer=window.setTimeout(()=>{this.commit()},Wt))}async commit(){window.clearTimeout(this.timer),this.timer=0;const t=this.draft;if(t===null)return;if(t===""){this.draft=null,this.status==="error"&&(this.status="idle");return}if(this.saving)return;const e=Y(t);if(e===null){this.show("error",Z());return}if(e===this.share){this.draft=null;return}this.saving=true;try{await this.store.value.actions.setShare(e),this.draft===t&&(this.draft=null),this.show("saved",a("set.budget.shareSaved"))}catch(r){this.show("error",r instanceof Rt&&r.code==="invalid_format"?Z():a("set.budget.shareFailed",{reason:At(r)}))}finally{this.saving=false}}show(t,e){this.status=t,this.message=e,window.clearTimeout(this.statusTimer),t==="saved"&&(this.statusTimer=window.setTimeout(()=>this.status="idle",Yt))}render(){const t=s`<p>${a("set.budget.account",{share:f(this.share),limit:f(it)})}</p>`;return this.admin?s`${t}
      <af-field
        variant="value"
        type="number"
        stepper
        chars="5"
        label=${a("set.budget.shareLabel")}
        unit=${a("set.budget.shareUnit")}
        .min=${nt}
        .max=${ot}
        .step=${Gt}
        .value=${this.draft??String(this.share)}
        ?error=${this.status==="error"}
        @af-input=${e=>this.onInput(e.detail)}
        @af-commit=${()=>{this.commit()}}
        @focusout=${()=>{this.commit()}}
      ></af-field>
      <p class="line ${this.status}" role="status" aria-live="polite">${this.status==="idle"?a("set.budget.shareElsewhere"):this.message}</p>`:t}};u([m({type:Number})],S.prototype,"share",void 0);u([m({type:Boolean})],S.prototype,"admin",void 0);u([R()],S.prototype,"draft",void 0);u([R()],S.prototype,"status",void 0);u([R()],S.prototype,"message",void 0);S=u([F("af-budget-share")],S);var lt=x`:host{--kind: var(--af-chart-status);}:host([kind="confirm"]){--kind: var(--af-chart-confirm);}:host([kind="command"]){--kind: var(--af-chart-command);}`,j=x`.readout{margin: 0 0 var(--af-space-2);min-height: 1lh;font: var(--af-type-meta);color: var(--af-text-2);font-variant-numeric: tabular-nums;text-wrap: pretty;}.readout.on{color: var(--af-text);}@container (width < 480px){.readout{min-height: 2lh;}}[role="slider"]{touch-action: pan-y;cursor: crosshair;}`,Zt=[z,lt,j,x`:host{display: block;--curve-h: var(--af-chart-h);}.wrap{container-type: inline-size;}.plot{position: relative;height: var(--curve-h);margin-top: var(--af-space-5);border-bottom: var(--af-border);}@container (width < 480px){.plot{height: calc(var(--af-chart-h) - var(--af-space-8));}}.scale{position: absolute;left: 0;right: 0;top: 0;border-top: var(--af-line-w) dashed var(--af-line-strong);}.scale.mid{top: 50%;border-top-style: dotted;border-top-color: var(--af-line);}.scale span.off{visibility: hidden;}.scale span{position: absolute;right: 0;bottom: var(--af-space-0);font: var(--af-type-tick);color: var(--af-text-3);background: var(--af-surface-raised);padding-left: var(--af-space-1);font-variant-numeric: tabular-nums;}.cols{position: absolute;inset: 0;display: grid;grid-template-columns: repeat(24, 1fr);gap: var(--af-space-0);align-items: end;}.col{position: relative;height: 100%;display: flex;align-items: flex-end;}.col i{display: block;width: 100%;min-height: var(--af-line-w);background: var(--kind);transform-origin: bottom;transition: opacity var(--af-dur-fast) var(--af-ease-std);}.col.now i{box-shadow: inset 0 var(--af-rule-w) var(--af-text);}.col.later i{min-height: 0;height: var(--af-line-w);background: var(--af-line-strong);}.wait .col i{transform: scaleY(0);}.reading .col:not(.on) i{opacity: var(--af-chart-dim);}.cross{position: absolute;top: 0;bottom: 0;width: 0;border-left: var(--af-line-w) solid var(--af-text-2);pointer-events: none;}.flag{position: absolute;transform: translate(-50%, calc(-1 * var(--af-space-1)));padding: 0 var(--af-space-1);border-radius: var(--af-radius-xs);background: var(--af-surface-inverse);color: var(--af-text-on-inverse);font: var(--af-type-caption);font-weight: var(--af-weight-strong);font-variant-numeric: tabular-nums;white-space: nowrap;pointer-events: none;translate: 0 -100%;}.flag.start{transform: translate(0, calc(-1 * var(--af-space-1)));}.flag.end{transform: translate(-100%, calc(-1 * var(--af-space-1)));}.nowclip{position: absolute;inset: 0;overflow: hidden;pointer-events: none;}.nowline{position: absolute;inset: 0;pointer-events: none;transition: transform var(--af-dur-slow) var(--af-ease-out);}.nowline::before{content: "";position: absolute;top: 0;bottom: 0;left: 0;border-left: var(--af-line-w) dashed var(--af-text);}.axis{position: relative;height: var(--af-space-4);font: var(--af-type-tick);color: var(--af-text-3);font-variant-numeric: tabular-nums;}.axis span{position: absolute;top: var(--af-space-0);white-space: nowrap;transform: translateX(-50%);}.axis span:first-child{transform: none;}.axis span:last-child{transform: translateX(-100%);}@media (prefers-reduced-motion: reduce){.wait .col i{transform: none;}.col i, .nowline{transition: none;}}`],Kt=[z,lt,j,x`:host{display: block;}.wrap{container-type: inline-size;}.days{display: grid;grid-auto-flow: column;grid-auto-columns: minmax(0, 1fr);gap: var(--af-space-2);}.d{display: flex;flex-direction: column;gap: var(--af-space-1);min-width: 0;font: var(--af-type-meta);color: var(--af-text-2);font-variant-numeric: tabular-nums;transition: color var(--af-dur-fast) var(--af-ease-std);}.d.today{color: var(--af-text);font-weight: var(--af-weight-strong);}.reading .d:not(.on){color: var(--af-text-3);}.reading .d:not(.on) .bar{opacity: var(--af-chart-dim);}.d.on{color: var(--af-text);}.bar{height: var(--af-mark);background: var(--af-line);overflow: hidden;transition: opacity var(--af-dur-fast) var(--af-ease-std);}.bar i{display: block;height: 100%;background: var(--kind);transform-origin: left;transition: transform var(--af-dur-slow) var(--af-ease-out);}.wait .bar i{transform: scaleX(0) !important;transition: none;}.today .bar i{background: var(--af-text);}.d.tight .bar i{background: var(--af-warning);}.d.over .bar i{background: var(--af-danger);}.n{white-space: nowrap;font: var(--af-type-tick);}.today .n{color: var(--af-text);}.d.tight .n{color: var(--af-warning-text);}.d.over .n{color: var(--af-danger-text);}@media (prefers-reduced-motion: reduce){.bar i, .d{transition: none;}.wait .bar i{transform: none;}}`];function K(h){const t=Math.max(0,...h);if(t<=0)return 0;const e=10**Math.floor(Math.log10(t));return([1,2,2.5,5,10].find(r=>r*e>=t)??10)*e}var P=24,Qt=2;function Jt(h,t){if(h<=0)return 0;const e=(t+Qt)/P;return e<=0?P:Math.min(P,Math.ceil(h/e))}function te(h,t,e,r){if(e<=0)return false;const n=P-r;return!h.some((i,o)=>o>=n&&o<=t&&i/e>=.5)}var $=class extends N{constructor(...t){super(...t),this.hourly=[],this.kind="status",this.share=5e3,this.hour=0,this.minute=0,this.midCovered=3,this.scrub=new C(this,()=>this.hourly.length===24?24:0,()=>this.hour),this.sight=new I(this,()=>this.hourly.length===24,()=>this.renderRoot.querySelector(".plot"),()=>this.enter()),this.drawn=[],this.resize=new ResizeObserver(()=>this.measureMid())}static{this.styles=Zt}connectedCallback(){super.connectedCallback(),this.hasUpdated&&this.updateComplete.then(()=>this.observe())}disconnectedCallback(){super.disconnectedCallback(),this.resize.disconnect()}enter(){this.renderRoot.querySelectorAll(".col:not(.later) i").forEach((t,e)=>{D(t,[{transform:"scaleY(0)"},{transform:"none"}],{duration:_.slow,easing:E.out,delay:e*B.chart,fill:"backwards"})})}updated(t){this.observe();const e=this.heights();this.sight.entered&&!et()&&(t.has("hourly")||t.has("hour"))&&this.drawn.length===24&&this.renderRoot.querySelectorAll(".col i").forEach((r,n)=>{const i=this.drawn[n]??0,o=e[n]??0;o<=0||Math.abs(i-o)<.001||D(r,[{transform:`scaleY(${i/o})`},{transform:"none"}],{duration:_.slow,easing:E.out})}),this.drawn=e}heights(){if(this.hourly.length!==24)return[];const t=K(this.hourly.slice(0,this.hour+1));return this.hourly.map((e,r)=>r<=this.hour&&t>0?e/t:0)}observe(){for(const t of this.renderRoot.querySelectorAll(".plot, .scale.mid span"))this.resize.observe(t)}measureMid(){const t=this.renderRoot.querySelector(".plot"),e=this.renderRoot.querySelector(".scale.mid span"),r=t?.getBoundingClientRect().width??0;if(!e||r<=0)return;const n=Jt(e.getBoundingClientRect().width,r);n!==this.midCovered&&(this.midCovered=n)}at(t){const e=t.currentTarget.getBoundingClientRect();return rt(t.clientX-e.left,e.width,24)}render(){if(this.hourly.length!==24)return c;const t=this.hourly.slice(0,this.hour+1),e=K(t),r=t.reduce((d,v)=>d+v,0),n=this.scrub.active,i=n===null?null:Bt(this.hourly,n,this.hour),o=It(this.hourly,n,this.hour,this.share),p=d=>(d+.5)/24*100,l=d=>e>0?d/e*100:0;return s`<div class="wrap">
      <p class="readout ${n===null?"":"on"}" aria-live="polite">${o}</p>
      <div
        class="plot"
        role="slider"
        tabindex="0"
        aria-label=${a("set.curve.aria",{used:f(r),share:f(this.share)})}
        aria-valuemin="0"
        aria-valuemax="23"
        aria-valuenow=${n??this.hour}
        aria-valuetext=${o||a("set.curve.aria",{used:f(r),share:f(this.share)})}
        @pointermove=${d=>this.scrub.pointer(d,this.at(d))}
        @pointerdown=${d=>this.scrub.pointer(d,this.at(d))}
        @pointerleave=${d=>this.scrub.leave(d)}
        @keydown=${d=>this.scrub.key(d)}
        @focus=${d=>this.scrub.focus(d)}
        @blur=${()=>this.scrub.blur()}
      >
        ${r>0?s`<div class="scale"><span>${a("set.curve.scale",{n:f(e)})}</span></div>
                <div class="scale mid"><span class=${te(this.hourly,this.hour,e,this.midCovered)?"":"off"}>${f(e/2)}</span></div>`:c}
        <div class="cols ${n===null?"":"reading"} ${this.sight.waiting?"wait":""}">
          ${this.hourly.map((d,v)=>s`<div class="col ${v===this.hour?"now":v>this.hour?"later":""} ${v===n?"on":""}">
                ${r===0?c:v<=this.hour?s`<i style="height:${l(d)}%"></i>`:s`<i></i>`}
              </div>`)}
        </div>
        <div class="nowclip" aria-hidden="true"><div class="nowline" style="transform:translateX(${(this.hour+Math.min(59,Math.max(0,this.minute))/60)/24*100}%)"></div></div>
        ${i?s`<div class="cross" aria-hidden="true" style="left:${p(i.hour)}%"></div>
                ${i.state==="later"?c:s`<span
                        class="flag ${i.hour<2?"start":i.hour>21?"end":""}"
                        aria-hidden="true"
                        style="left:${p(i.hour)}%;top:${100-Math.min(100,l(i.calls))}%"
                        >${f(i.calls)}</span
                      >`}`:c}
      </div>
      <div class="axis" aria-hidden="true">${[0,6,12,18,24].map(d=>s`<span style="left:${d/24*100}%">${ut(d)}</span>`)}</div>
    </div>`}};u([m({attribute:false})],$.prototype,"hourly",void 0);u([m({reflect:true})],$.prototype,"kind",void 0);u([m({type:Number})],$.prototype,"share",void 0);u([m({type:Number})],$.prototype,"hour",void 0);u([m({type:Number})],$.prototype,"minute",void 0);u([R()],$.prototype,"midCovered",void 0);$=u([F("af-day-curve")],$);var M=class extends N{constructor(...t){super(...t),this.history=[],this.kind="status",this.today="",this.scrub=new C(this,()=>this.history.length,()=>this.history.length-1),this.sight=new I(this,()=>this.history.length>0,()=>this.renderRoot.querySelector(".days"),()=>this.enter())}static{this.styles=Kt}enter(){this.renderRoot.querySelectorAll(".bar i").forEach((t,e)=>{D(t,[{transform:"scaleX(0)"},{transform:t.style.transform||"none"}],{duration:_.slow,easing:E.out,delay:e*B.list,fill:"backwards"})})}at(t){const e=t.currentTarget.getBoundingClientRect();return rt(t.clientX-e.left,e.width,this.history.length)}render(){if(this.history.length===0)return c;const t=bt(ht(),{weekday:"short",timeZone:"UTC"}),e=this.today||st(new Date),r=this.scrub.active,n=Ut(this.history,r);return s`<div class="wrap">
      <p class="readout ${r===null?"":"on"}" aria-live="polite">${n}</p>
      <div
        class="days ${r===null?"":"reading"} ${this.sight.waiting?"wait":""}"
        role="slider"
        tabindex="0"
        aria-label=${a("set.week.title")}
        aria-valuemin="0"
        aria-valuemax=${this.history.length-1}
        aria-valuenow=${r??this.history.length-1}
        aria-valuetext=${n}
        @pointermove=${i=>this.scrub.pointer(i,this.at(i))}
        @pointerdown=${i=>this.scrub.pointer(i,this.at(i))}
        @pointerleave=${i=>this.scrub.leave(i)}
        @keydown=${i=>this.scrub.key(i)}
        @focus=${i=>this.scrub.focus(i)}
        @blur=${()=>this.scrub.blur()}
      >
        ${this.history.map((i,o)=>{const p=i.share>0?i.used/i.share:0,l=p>=1?"over":p>=.85?"tight":"",d=t.format(Date.parse(i.day)).replace(".","");return s`<div class="d ${i.day===e?"today":""} ${l} ${o===r?"on":""}">
            <span>${d}</span>
            <span class="bar"><i style="transform:scaleX(${Math.min(1,p)})"></i></span>
            <span class="n">${f(i.used)}</span>
          </div>`})}
      </div>
    </div>`}};u([m({attribute:false})],M.prototype,"history",void 0);u([m({reflect:true})],M.prototype,"kind",void 0);u([m()],M.prototype,"today",void 0);M=u([F("af-week-strip")],M);var ee=[z,wt,j,x`:host{display: block;}.col{container-type: inline-size;}.grid{display: grid;grid-template-columns: minmax(0, 1fr);row-gap: var(--af-space-12);}@container (width >= 1000px){.grid{grid-template-columns: minmax(0, 2fr) minmax(var(--af-ticket-w), 1fr);column-gap: var(--af-space-12);align-items: start;}}.main, .side{display: flex;flex-direction: column;gap: var(--af-space-12);min-width: 0;}:host([narrow]) af-page-header{margin-bottom: 0;}:host([narrow]) .grid, :host([narrow]) .main, :host([narrow]) .side{row-gap: var(--af-space-8);}.main{gap: var(--af-space-6);}section{min-width: 0;}h2{margin: 0 0 var(--af-info-head-gap);font: var(--af-type-section);}.group{background: var(--af-surface-raised);border: var(--af-border);border-radius: var(--af-radius-md);}:host([narrow]) .group, :host([narrow]) .instrument{border-left: 0;border-right: 0;border-radius: 0;margin: 0 calc(-1 * var(--af-gutter));background: transparent;}:host([narrow]) .main > section:first-child .group{margin-top: calc(-1 * var(--af-page-top));border-top: 0;}.rowx{display: flex;align-items: center;justify-content: space-between;gap: var(--af-space-4);min-height: var(--af-row-h);padding: var(--af-space-2) var(--af-space-4);border-bottom: var(--af-border);text-decoration: none;color: inherit;font: var(--af-type-ui);transition: var(--af-state-transition);}.rowx:last-child{border-bottom: 0;}.rowx .l{display: flex;align-items: center;gap: var(--af-space-3);min-width: 0;}.fact{display: flex;flex-wrap: wrap;justify-content: space-between;gap: var(--af-space-1) var(--af-space-4);padding: var(--af-space-2) 0;font: var(--af-type-ui);}.rowx .r, .fact .r{flex: none;color: var(--af-text-2);font: var(--af-type-meta);text-align: right;}.fact .r{display: flex;flex: 0 1 auto;justify-content: flex-end;align-items: last baseline;gap: var(--af-space-1);min-width: 0;margin-inline-start: auto;}.rowx .r.warn, .fact .r.warn{color: var(--af-warning-text);}.rowx small{display: block;font: var(--af-type-meta);color: var(--af-text-2);}.rowx b{font: var(--af-type-ui);display: block;white-space: nowrap;overflow: hidden;text-overflow: ellipsis;}.instrument{container-type: inline-size;padding: var(--af-space-6);background: var(--af-surface-raised);border: var(--af-border);border-radius: var(--af-radius-md);}:host([narrow]) .instrument{padding: var(--af-space-4);}.hero{display: flex;flex-wrap: nowrap;align-items: baseline;justify-content: space-between;gap: var(--af-space-4);margin-bottom: var(--af-space-3);}.big{display: flex;align-items: baseline;gap: var(--af-space-2);min-width: 0;font: var(--af-type-title);}.big af-rolling-number[level="tight"]{--af-roll-color: var(--af-warning-text);}.big af-rolling-number[level="over"]{--af-roll-color: var(--af-danger-text);}.big span{font-weight: var(--af-weight-regular);}.countdown{flex: none;font: var(--af-type-meta);color: var(--af-text-2);font-variant-numeric: tabular-nums;text-align: right;white-space: nowrap;}.countdown b{white-space: nowrap;color: var(--af-text);font-weight: var(--af-weight-strong);}@container (width < 600px){.hero{flex-direction: column;gap: var(--af-space-1);}.big{flex-wrap: wrap;column-gap: var(--af-space-2);}.countdown{text-align: left;white-space: normal;}}.calm{margin: 0 0 var(--af-space-2);font: var(--af-type-meta);color: var(--af-text-2);}.apart-calls{margin-top: var(--af-space-2);}.register{display: grid;grid-template-columns: minmax(0, 1fr);column-gap: var(--af-space-8);margin: var(--af-space-4) 0 0;padding: 0;list-style: none;}@container (width >= 600px){.register{grid-template-columns: repeat(2, minmax(0, 1fr));}}.register li{display: grid;grid-template-columns: var(--af-mark) minmax(0, 1fr) auto;align-items: baseline;gap: var(--af-space-2);padding: var(--af-space-2) 0;border-top: var(--af-border);font: var(--af-type-ui);}.register li .swatch{align-self: start;margin-top: calc((1lh - var(--af-mark)) / 2);}.register li .swatch.reserve{background: var(--af-chart-reserve);box-shadow: inset var(--af-rule-w) 0 var(--af-chart-command), inset 0 0 0 var(--af-line-w) var(--af-chart-command);}.register li .swatch.own{visibility: hidden;}.register li .lab{display: flex;flex-direction: column;min-width: 0;}.register li .lab > span{display: flex;align-items: center;}.register li .lab af-help{margin-inline-start: var(--af-space-1);}.register li small{min-width: 0;font: var(--af-type-meta);color: var(--af-text-3);text-wrap: pretty;}.register li b{font-weight: var(--af-weight-strong);font-variant-numeric: tabular-nums;text-align: right;}`],ae=[x`.register li, .register li .swatch{transition: color var(--af-dur-fast) var(--af-ease-std), opacity var(--af-dur-fast) var(--af-ease-std);}.register.reading li:not(.on){color: var(--af-text-3);}.register.reading li:not(.on) .swatch{opacity: var(--af-chart-dim);}.register li.apart{color: var(--af-text-2);}.block{margin-top: var(--af-space-6);padding-top: var(--af-space-4);border-top: var(--af-border);}.block h3{margin: 0 0 var(--af-space-3);font: var(--af-type-sub);}.takt p{margin: 0 0 var(--af-space-2);font: var(--af-type-ui);}.tiers{display: flex;flex-wrap: wrap;gap: var(--af-space-1) var(--af-space-4);font: var(--af-type-meta);color: var(--af-text-3);}.tiers .on{color: var(--af-text);font-weight: var(--af-weight-strong);}.pf{display: grid;grid-template-columns: var(--af-icon-lg) minmax(0, var(--af-frame-mini)) minmax(0, 1fr) var(--af-thumb-md);align-items: center;gap: var(--af-space-3);padding-block: var(--af-space-2);min-height: var(--af-thumb-sm);font: var(--af-type-ui);}.pf .name{white-space: nowrap;overflow: hidden;text-overflow: ellipsis;}.pf .bar{height: var(--af-space-1);background: var(--af-line);overflow: hidden;}.pf .bar i{display: block;height: 100%;background: var(--kind);transform-origin: left center;transition: transform var(--af-dur-slow) var(--af-ease-out);}.pf .n{text-align: right;font: var(--af-type-meta);color: var(--af-text-2);font-variant-numeric: tabular-nums;}.pfs .pf, .pfs .pf .bar{transition: color var(--af-dur-fast) var(--af-ease-std), opacity var(--af-dur-fast) var(--af-ease-std);}.pfs.reading .pf:not(.on){color: var(--af-text-3);}.pfs.reading .pf:not(.on) .bar{opacity: var(--af-chart-dim);}.pfs.wait .bar i{transform: scaleX(0) !important;transition: none;}.store{padding: var(--af-space-4);border-bottom: var(--af-border);}.store-head{display: flex;align-items: baseline;gap: var(--af-space-2);margin-bottom: var(--af-space-3);}.store-head b{font: var(--af-type-figure);font-variant-numeric: tabular-nums;letter-spacing: var(--af-track-figure);}.store-head span{font: var(--af-type-meta);color: var(--af-text-2);}.store-backup{margin: var(--af-space-3) 0 0;font: var(--af-type-meta);color: var(--af-text-2);}.group > .store-backup{margin: 0;padding: var(--af-space-3) var(--af-space-4) var(--af-space-4);}.free{display: inline-flex;align-items: center;gap: var(--af-space-2);font-variant-numeric: tabular-nums;}.swatch.low{--swatch: var(--af-warning);}.store-legend{display: grid;margin: 0;padding: 0;list-style: none;font: var(--af-type-ui);color: var(--af-text-2);}.store-legend li{display: flex;align-items: baseline;justify-content: space-between;gap: var(--af-space-4);padding: var(--af-space-1) 0;}.store-legend b{color: var(--af-text);font-weight: var(--af-weight-strong);font-variant-numeric: tabular-nums;}.store-legend li, .store-legend b{transition: color var(--af-dur-fast) var(--af-ease-std);}.store-legend.reading li:not(.on), .store-legend.reading li:not(.on) b{color: var(--af-text-3);}.meter-read{margin: var(--af-space-3) 0 0;}.store .readout{margin: var(--af-space-2) 0 0;}.budget af-empty[tier="section"]{padding-block: 0;margin-bottom: var(--af-info-flow);}.frame-row [slot="meta"]{font-variant-numeric: tabular-nums;}.frame-row [slot="meta"] > span{display: block;}.rowx.pathrow{flex-wrap: wrap;row-gap: 0;}.path{display: flex;align-items: center;gap: var(--af-space-2);min-width: 0;margin-left: auto;}.path > af-icon-button:last-child{margin-inline-end: calc((var(--af-icon-size) - var(--af-control-h-sm)) / 2);}.path code{min-width: 0;font: var(--af-type-meta);color: var(--af-text-2);overflow-wrap: anywhere;}af-menu{display: block;}.group > af-list-item + af-list-item, .group > af-menu + af-list-item{border-top: var(--af-border);}.mini{display: grid;place-items: center start;width: var(--af-thumb-sm);}.version{margin: calc(-1 * var(--af-space-2)) 0 var(--af-space-3);font: var(--af-type-meta);color: var(--af-text-2);font-variant-numeric: tabular-nums;}.links{margin: 0;padding: 0;list-style: none;}.links a, .links af-list-item{margin: 0 calc(-1 * var(--af-space-4));}.links a{display: flex;align-items: center;gap: var(--af-space-3);min-height: var(--af-row-h);padding: var(--af-row-pad-y) var(--af-space-4);color: var(--af-text);font: var(--af-type-ui);text-decoration: none;transition: var(--af-state-transition);}@media (hover: hover){.links a:hover{background: var(--af-layer-hover);}}.links a:active{background: var(--af-layer-pressed);}.links a af-icon{color: var(--af-text-2);}.links a span{flex: 1;}.links .muted{min-height: var(--af-target-min);display: flex;align-items: center;font: var(--af-type-meta);color: var(--af-text-2);}@media (prefers-reduced-motion: reduce){.pf .bar i, .pfs .pf, .register li, .store-legend li{transition: none;}.pfs.wait .bar i{transform: none;}}`];function Q(h,t){return s`<af-list-item external wrap href=${tt(h)} label=${a("help.aria",{label:t})}>${t}<af-icon slot="trailing" name="external"></af-icon></af-list-item>`}function re(h,t){const e=(n,i,o,p,l)=>s`<li>
      <a href=${n} target=${p?"_blank":c} rel=${p?"noopener noreferrer":c} aria-label=${l??c}
        ><af-icon name=${o}></af-icon><span>${i}</span>${p?s`<af-icon name="external"></af-icon>`:c}</a
      >
    </li>`,r=(n,i,o)=>e(tt(n),i,o,true,a("help.aria",{label:i}));return s`<section>
    <h2>${a("set.about.title")}</h2>
    ${t?.version?s`<p class="version">${a("set.about.versionLine",{version:t.version})}</p>`:c}
    <ul class="links">
      ${r("help.home",a("set.about.docs"),"info")} ${r("help.automation",a("set.about.automation"),"play")} ${r("help.automation.examples",a("set.about.examples"),"copy")}
      ${r("help.limits",a("set.about.limits"),"alert")} ${t?.issues_url?e(t.issues_url,a("set.about.issues"),"bug",true):c}
      ${h?s`${e(O,a("set.about.options"),"settings",false)}${e(O,a("set.about.diagnostics"),"download",false)}`:s`<li class="muted">${a("set.about.adminOnly")}</li>`}
    </ul>
  </section>`}var _e=5e9,J=[{id:"active",minutes:5},{id:"calm",minutes:15},{id:"tight",minutes:30}];function q(h){const t=X(h.info,"online_status")?h.status?.online:null,e=X(h.info,"battery")?h.status?.battery:null;return[h.info.generation?a("set.frames.gen",{n:h.info.generation}):"",t===true?a("frame.online"):t===false?a("frame.offline"):"",typeof e=="number"&&t!==false?a("frame.battery",{percent:pt(e)}):""].filter(Boolean).join(", ")}var se=24,ie=40,T=class extends N{constructor(...t){super(...t),this.basePath="",this.store=new at(this),this.size=new $t(this),this.tick=Date.now(),this.timer=0,this.activity=new vt(this,{activate:()=>{this.tick=this.clock(),this.timer=window.setInterval(()=>this.tick=this.clock(),3e4)},deactivate:()=>window.clearInterval(this.timer)}),this.pfScrub=new C(this,()=>this.perFrame().rows.length,()=>0,()=>[this.renderRoot.querySelector(".pfs")]),this.storeScrub=new C(this,()=>this.storageParts().length,()=>0,()=>[this.renderRoot.querySelector(".store-scrub")]),this.regScrub=new C(this,()=>this.registerParts().length,()=>0,()=>[this.renderRoot.querySelector("af-budget-meter"),this.renderRoot.querySelector(".register")]),this.pfSight=new I(this,()=>this.store.value.state.status==="ready"&&this.perFrame().rows.length>0,()=>this.renderRoot.querySelector(".pfs"),()=>this.renderRoot.querySelectorAll(".pfs .bar i").forEach((e,r)=>{D(e,[{transform:"scaleX(0)"},{transform:e.style.transform||"none"}],{duration:_.slow,easing:E.out,delay:r*B.list,fill:"backwards"})}))}static{this.styles=[...ee,...ae]}clock(){try{return this.store.value.now()}catch{return Date.now()}}lastAnswer(){const t=this.store.value.state.frames.flatMap(e=>e.status?[Date.parse(e.status.observed_at)]:[]);return t.length?Math.max(...t):null}renderConnection(){const t=this.store.value.state,e=!t.connected,r=t.isAdmin&&t.appConnection==="needs_login",n=!e&&!r,i=e?a("set.conn.lostShort"):r?a("set.conn.appFailed"):a("set.conn.ok"),o=this.lastAnswer();return s`<section aria-label=${a("set.conn.title")}>
      ${e&&o?s`<af-empty tier="section" headline=${a("set.conn.lost.text",{time:V(o)})}></af-empty>`:c}
      <div class="group">
        <af-list-item expandable wrap>
          <span slot="leading" class="swatch" style="--swatch:var(${n?"--af-success":"--af-warning"})"></span>
          <b>${i}</b>
          <span slot="trailing">${a("action.details")}</span>
          <div slot="detail">
            <div class="fact">
              <span>${a("set.conn.cloud")}</span>
              <span class="r"
                >${e?a("set.conn.lostShort"):o?a("set.conn.lastAnswer",{age:H(Math.max(0,this.tick-o))}):a("set.conn.connected")}${e?s`<af-help topic="help.error.cannotConnect" about=${a("set.conn.cloud")}></af-help>`:c}</span
              >
            </div>
            ${this.renderReachable()} ${t.isAdmin?this.renderAppAccount(t.appConnection):c}
          </div>
        </af-list-item>
      </div>
    </section>`}renderAppAccount(t){const e=t==="needs_login"?s`${a("set.conn.signedOut")} <a href=${Et}>${a("banner.appAuthAction")}</a>`:t==="none"?s`${a("set.conn.appNone")} <a href=${O}>${a("set.conn.appConnect")}</a>`:a("set.conn.connected"),r=t==="needs_login"?"help.error.appLoginExpired":t==="none"?"help.setup.appAccount":"help.options.app";return s`<div class="fact">
      <span>${a("set.conn.app")}</span>
      <span class="r ${t==="needs_login"?"warn":""}"><span>${e}</span><af-help topic=${r} about=${a("set.conn.app")}></af-help></span>
    </div>`}renderReachable(){const t=this.store.value.state.frames.filter(r=>X(r.info,"online_status")&&typeof r.status?.online=="boolean");if(!t.length)return c;const e=t.filter(r=>r.status?.online===true).length;return s`<div class="fact">
      <span>${a("set.conn.frames")}</span>
      <span class="r ${e<t.length?"warn":""}">${a("set.conn.framesOf",{n:f(e),total:f(t.length)})}</span>
    </div>`}perFrame(){const{usage:t,rotations:e,places:r,frames:n}=this.store.value.state;return zt(t,e,r,n)}registerParts(){const{usage:t}=this.store.value.state;return[...t.by_kind?["used","confirm","command"]:["used"],"reserve",...t.app_calls!==void 0?[null]:[]]}onMeterRead(t){const e=t.detail===null?-1:this.registerParts().indexOf(t.detail);this.regScrub.set(e<0?null:e)}budgetReadout(t){const e=this.regScrub.active;if(e===null)return qt(t.used_today,t.share,t.reserve);const r=this.registerParts()[e],n=t.by_kind;if(r===void 0)return"";if(r===null)return a("set.read.app",{label:a("set.reg.appLabel"),n:f(t.app_calls??0),hint:a("set.reg.app")});const[i,o,p]={used:[n?"budget.seg.used":"set.budget.used",n?n.status:t.used_today,"set.reg.status"],confirm:["budget.seg.confirm",n?.confirm??0,"set.reg.confirm"],command:["budget.seg.command",n?.command??0,"set.reg.command"],reserve:["set.budget.reserve",t.reserve,"set.reg.reserve"]}[r]??["",0,""];return a("set.reg.tip",{label:a(i),n:f(o),hint:a(p)})}renderRegister(t){const e=t.by_kind,r=this.regScrub.active;let n=0;const i=(p,l,d,v,g="",k)=>{const w=n++;return s`<li
        class="${g} ${w===r?"on":""}"
        @pointerenter=${b=>this.regScrub.pointer(b,w)}
        @pointerdown=${b=>this.regScrub.pointer(b,w)}
        @pointerleave=${b=>this.regScrub.leave(b)}
      >
        ${p}<span class="lab"><span>${l}${k?s`<af-help topic=${k} about=${l}></af-help>`:c}</span>${d?s`<small>${d}</small>`:c}</span
        ><b>${f(v)}</b>
      </li>`},o=p=>s`<span class="swatch ${p}" style="--swatch:var(${W[p]})"></span>`;return s`<ul class="register ${r===null?"":"reading"}" aria-label=${a("set.budget.legend")}>
      ${e?s`${i(o("status"),a("budget.seg.used"),a("set.reg.status"),e.status,"","help.budget.counts")}${i(o("confirm"),a("budget.seg.confirm"),a("set.reg.confirm"),e.confirm)}${i(o("command"),a("budget.seg.command"),a("set.reg.command"),e.command)}`:i(o("status"),a("set.budget.used"),"",t.used_today,"","help.budget.counts")}
      ${i(s`<span class="swatch reserve"></span>`,a("set.budget.reserve"),a("set.reg.reserveRow"),t.reserve,"apart","help.budget.share")}
      ${t.app_calls!==void 0?i(s`<span class="swatch own"></span>`,a("set.reg.appLabel"),a("set.reg.app"),t.app_calls,"apart"):c}
    </ul>`}renderBudget(){const t=this.store.value,{usage:e,isAdmin:r}=t.state;if(e.share<=0)return s`<section class="budget">
        <h2>${a("set.budget.title")}</h2>
        <af-inline-error headline=${a("set.budget.unavailable")} message=${a("set.budget.unavailable.text")} @af-retry=${()=>{t.retry()}}></af-inline-error>
      </section>`;const n=new Date(this.tick),i=t.usageFraction(),o=t.budgetExhausted(),p=o||Nt(e.used_today,e.share)==="over"?"over":i>=.85?"tight":"ok",l=Ht(e.used_today,e.share,e.projected,n),d=l?l.over&&l.runOut?a("set.budget.runOut",{time:V(l.runOut)}):l.over?a("set.budget.overShare",{n:f(l.value)}):a("set.budget.projected",{n:f(l.value)}):"",v=o?null:Pt(i),{rows:g,total:k,counted:w}=this.perFrame(),b=g.reduce((y,dt)=>y+dt.calls,0),ct=Tt(n),L=Xt(e.by_kind);return s`<section class="budget">
      <h2>${a("set.budget.title")} <af-help topic="help.budget" about=${a("term.budget")}></af-help></h2>
      ${o?s`<af-empty tier="section" headline=${a("sched.exhausted.text",{left:Ft(n)})}>
              ${r?s`<af-button variant="quiet" trailing-icon="external" href=${O}>${a("sched.exhausted.action")}</af-button>`:c}
              <af-help slot="help" text topic="help.repair.budgetExhausted" about=${a("term.budgetExhausted")}></af-help>
            </af-empty>`:c}
      <div class="instrument">
        <div class="hero">
          <div class="big">
            <af-rolling-number count-in .value=${e.used_today} level=${p}></af-rolling-number>
            <span>${a("set.budget.of",{share:f(e.share),pct:jt(e.used_today,e.share)})}</span>
          </div>
          ${o?c:s`<div class="countdown">${a("set.budget.newDayLead")} <b>${ct}</b></div>`}
        </div>
        ${e.used_today===0?s`<p class="calm">${a("set.budget.none")}</p>`:c}
        <af-budget-meter
          scale
          .used=${e.used_today}
          .share=${e.share}
          .reserve=${e.reserve}
          .projected=${l?l.at:null}
          projection-label=${d}
          ?projection-over=${l?.over??false}
          .kinds=${e.by_kind??null}
          level=${p}
          .highlight=${this.regScrub.active===null?null:this.registerParts()[this.regScrub.active]??null}
          @af-read=${y=>this.onMeterRead(y)}
          @pointerdown=${y=>this.regScrub.pointer(y,null)}
          readout
        ></af-budget-meter>
        <p class="readout meter-read ${this.regScrub.active===null?"":"on"}" aria-live="polite">${this.budgetReadout(e)}</p>
        ${this.renderRegister(e)}
        ${e.hourly?.length===24?s`<div class="block">
                <h3>${a("set.curve.title")}</h3>
                <af-day-curve kind=${L} .hourly=${e.hourly} .share=${e.share} .hour=${Math.floor(G(n)/60)} .minute=${G(n)%60}></af-day-curve>
              </div>`:c}
        ${e.history?.length?s`<div class="block">
                <h3>${a("set.week.title")}</h3>
                <af-week-strip kind=${L} .history=${e.history} .today=${st(n)}></af-week-strip>
              </div>`:c}
        ${g.length?this.renderPerFrame(g,k,w,b,L):c}
        <div class="takt block">
          <p>${a(o?"set.takt.now.exhausted":`set.takt.now.${v}`,{n:J.find(y=>y.id===v)?.minutes??0})} <af-help topic="help.budget.polling"></af-help></p>
          <div class="tiers">${J.map(y=>s`<span class=${y.id===v?"on":""}>${a(`set.takt.tier.${y.id}`,{n:y.minutes})}</span>`)}</div>
        </div>
        <div class="block">
          <af-budget-share .share=${e.share} ?admin=${r}></af-budget-share>
        </div>
      </div>
    </section>`}renderPerFrame(t,e,r,n,i){const o=this.frameUses(t),p=this.pfScrub.active,l=Ot(o,p,r),d=a(r?"set.perFrame.today":"set.perFrame",{n}),v=r?this.store.value.state.usage.used_today-n:0;return s`<div class="block" style="--kind:var(${W[i]})">
      <h3>${d} <af-help topic="help.budget.example"></af-help></h3>
      <p class="readout ${p===null?"":"on"}" aria-live="polite">${l}</p>
      <div
        class="pfs ${p===null?"":"reading"} ${this.pfSight.waiting?"wait":""}"
        role="slider"
        tabindex="0"
        aria-label=${d}
        aria-orientation="vertical"
        aria-valuemin="0"
        aria-valuemax=${t.length-1}
        aria-valuenow=${p??0}
        aria-valuetext=${l||d}
        @keydown=${g=>this.pfScrub.key(g)}
        @focus=${g=>this.pfScrub.focus(g)}
        @blur=${()=>this.pfScrub.blur()}
        @pointerleave=${g=>this.pfScrub.leave(g)}
      >
        ${t.map(({f:g,calls:k},w)=>s`<div class="pf ${w===p?"on":""}" @pointerenter=${b=>this.pfScrub.pointer(b,w)} @pointerdown=${b=>this.pfScrub.pointer(b,w)}>
              ${this.frameMini(g,se)}
              <span class="name">${g.info.name}</span>
              <span class="bar" aria-hidden="true"><i style="transform:scaleX(${Math.min(1,k/e)})"></i></span>
              <span class="n">${f(k)}</span>
            </div>`)}
      </div>
      ${v>0?s`<p class="calm apart-calls">${a("set.perFrame.apart",{n:v,total:f(n+v)})}</p>`:c}
    </div>`}frameUses(t){return t.map(({f:e,calls:r})=>({key:e.info.device_id,name:e.info.name,calls:r,last:e.status?Date.parse(e.status.observed_at):null}))}storageParts(){const t=this.store.value.state.system?.storage;if(!t)return[];const e=t.counts;return[{label:a("set.storage.originals"),bytes:t.originals,count:e?.originals,unit:"pictures"},{label:a("set.storage.variants"),bytes:t.variants,count:e?.variants,unit:"files"},{label:a("set.storage.thumbs"),bytes:t.thumbs,count:e?.thumbs,unit:"files"},{label:a("set.storage.trash"),bytes:t.trash,count:e?.trash,unit:"pictures"}]}async copyPath(t){await Dt(t)?this.store.value.toast(a("set.storage.copied")):this.store.value.toast(a("set.storage.copyFailed"),{tone:"red"})}downloadZip(t){const e=document.createElement("a");e.href=t,e.rel="noopener",e.click()}renderStorage(){const{system:t,isAdmin:e,albums:r}=this.store.value.state,n=t?.storage;if(!n)return c;const i=this.storageParts(),o=this.storeScrub.active,p=Lt(i,o,n.total);return s`<section>
      <h2>${a("set.storage.title")} <af-help topic="help.library.disk" about=${a("set.storage.title")}></af-help></h2>
      <div class="group">
        <div class="store">
          <div class="store-head">
            <b><af-rolling-number count-in .value=${n.total} .format=${U}></af-rolling-number></b><span>${a("set.storage.total")}</span>
          </div>
          <div
            class="store-scrub"
            role="slider"
            tabindex="0"
            aria-label=${a("set.storage.split")}
            aria-orientation="vertical"
            aria-valuemin="0"
            aria-valuemax=${i.length-1}
            aria-valuenow=${o??0}
            aria-valuetext=${p||a("set.storage.split")}
            @keydown=${l=>this.storeScrub.key(l)}
            @focus=${l=>this.storeScrub.focus(l)}
            @blur=${()=>this.storeScrub.blur()}
            @pointerleave=${l=>this.storeScrub.leave(l)}
          >
            <ul class="store-legend ${o===null?"":"reading"}">
              ${i.map((l,d)=>s`<li class=${d===o?"on":""} @pointerenter=${v=>this.storeScrub.pointer(v,d)} @pointerdown=${v=>this.storeScrub.pointer(v,d)}>
                    <span>${l.label}</span><b>${U(l.bytes)}</b>
                  </li>`)}
            </ul>
          </div>
          ${p?s`<p class="readout ${o===null?"":"on"}" aria-live="polite">${p}</p>`:c}
          <p class="store-backup">${a("set.storage.backup")} <af-help topic="help.library.backup"></af-help></p>
        </div>
        <div class="rowx">
          <span>${a("set.storage.free")}</span>
          <span class="free">${n.free<5e9?s`<span class="swatch low"></span>`:c}<b>${U(n.free)}</b></span>
        </div>
        <div class="rowx pathrow">
          <span>${a("set.storage.path")}</span>
          <span class="path"
            ><code>${n.path}</code
            >${e?s`<af-icon-button icon="copy" size="sm" label=${a("set.storage.copy")} @click=${()=>{this.copyPath(n.path)}}></af-icon-button>`:c}</span
          >
        </div>
        ${e&&t.zip_url&&r.length?s`<af-menu
                label=${a("set.storage.zip")}
                .items=${r.map(l=>({id:l.id,label:`${l.name} (${l.image_ids.length})`}))}
                @af-select=${l=>this.downloadZip(t.zip_urls?.[l.detail.id]??`${t.zip_url}/${encodeURIComponent(l.detail.id)}`)}
              >
                <af-list-item slot="trigger">${a("set.storage.zip")}<af-icon slot="trailing" name="download"></af-icon></af-list-item>
              </af-menu>`:c}
        ${Q("help.library.download",a("set.storage.downloadHelp"))}${Q("help.library.mediaBrowser",a("set.storage.mediaHelp"))}
      </div>
    </section>`}frameMini(t,e){const r=_t(t.info);return s`<af-frame
      gen=${r.gen}
      size=${r.size}
      color=${r.color}
      orientation=${r.orientation}
      .scale=${St(r,e,Ct(this.store.value.state.frames))}
      src=${t.current_url??""}
      avg-color=${t.avg_color??""}
      .arrival=${kt(this.store.value.lastDelivery(t.info.device_id),t.confirm_stats,Date.now())}
    ></af-frame>`}seen(t){const e=Math.max(0,this.tick-t);return e<6e4?a("set.frames.seenNow"):a("set.frames.seen",{age:H(e)})}renderFrames(){const{frames:t}=this.store.value.state;return t.length?s`<section>
      <h2>${a("nav.frames")}</h2>
      <div class="group">
        ${t.map(e=>s`<af-list-item class="frame-row" @af-activate=${()=>xt(this,"af-navigate",`${this.basePath}/frames/${e.info.device_id}`)}>
              <span slot="leading" class="mini">${this.frameMini(e,ie)}</span>
              ${e.info.name}
              ${q(e)||e.status?s`<span slot="meta"
                      >${q(e)?s`<span class="facts">${q(e)}</span>`:c}${e.status?s`<span class="seen">${this.seen(Date.parse(e.status.observed_at))}</span>`:c}</span
                    >`:c}
              <af-icon slot="trailing" name="next"></af-icon>
            </af-list-item>`)}
      </div>
    </section>`:c}render(){const t=this.store.value.state;if(this.toggleAttribute("narrow",this.size.value==="narrow"),t.status!=="ready")return s`<div class="col">
        <af-page-header heading=${a("nav.settings")}></af-page-header>
        <div class="grid">
          <div class="main">
            <af-skeleton style="--af-skeleton-h:var(--af-row-h)"></af-skeleton>
            <af-skeleton style="--af-skeleton-h:calc(var(--af-chart-h) * 3.5)"></af-skeleton>
          </div>
        </div>
      </div>`;const e=this.store.value.state.usage.share<=0;return s`<div class="col">
      <af-page-header heading=${a("nav.settings")}></af-page-header>
      <div class="grid">
        <div class="main">${this.renderConnection()} ${this.renderBudget()} ${e?this.renderFrames():c}</div>
        <div class="side">${this.renderStorage()} ${e?c:this.renderFrames()} ${re(this.store.value.state.isAdmin,this.store.value.state.system)}</div>
      </div>
    </div>`}};u([m({attribute:false})],T.prototype,"route",void 0);u([m()],T.prototype,"basePath",void 0);u([R()],T.prototype,"tick",void 0);T=u([F("af-view-settings")],T);export{T as AfViewSettings,_e as STORAGE_WARN_FREE_BYTES,q as frameFacts};
