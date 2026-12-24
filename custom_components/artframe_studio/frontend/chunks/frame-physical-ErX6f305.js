import{A as c,Dn as o,Mn as w,Sn as S,St as _,Tn as m,Wt as u,Zt as a,_t as x,kn as n,vt as A,yt as k}from"./roving-BhZb0WTR.js";import{t as b}from"./live-Bxt9spKb.js";import{Ct as F,St as d,bt as E,kt as R,vt as z,xt as L,yt as O}from"./store-gaRpRXnZ.js";import"./af-segmented-6ju87A1Q.js";import"./strings-CelC4Z9x.js";function f(t){return a("frames.size.value",{size:u(Number(t),{minimumFractionDigits:1})})}function C(t,e){const s=a(`frames.color.${e}`);return e===z[t]?a("frames.color.factory",{color:s}):s}var p=t=>u(t/10,{maximumFractionDigits:1});function Z(t){return a("frames.physical.summary",{model:t.model,size:f(d(t).size)})}function W(t){const e=d(t);if(e.color==="other")return null;const s=L(e.gen,e.size,e.orientation);return a("frames.size.outer",{w:p(s.w),h:p(s.h)})}var l=class extends x{constructor(...e){super(...e),this.readonly=false,this.scaleRaised=false,this.wanted={}}static{this.styles=[A,_,w`:host{display: flex;flex-direction: column;gap: var(--af-info-flow);}.value{font: var(--af-type-ui);font-weight: var(--af-weight-regular);color: var(--af-text);text-wrap: pretty;}.helper{font: var(--af-type-meta);color: var(--af-text-2);text-wrap: pretty;}`]}patch(e){k(this,"af-patch",e)}render(){const e=this.info;if(!e)return o;const s=d(e),i=F(s),h={w:p(i.windowW),h:p(i.windowH)},$=s.gen===2?a("frames.mat.gen2"):i.board?a("frames.mat.gen1",h):a("frames.mat.other",h),g=W(e),v=n`${g?n`<span class="helper">${g}</span>`:o}${this.scaleRaised?n`<span class="helper">${a("frames.scaleRaisedOne")}</span>`:o}`,y=e.mat_percent>0?n`<span class="helper">${a("frames.mat.digital",{percent:u(e.mat_percent)})}</span>`:o;return this.readonly?n`<div class="sub-group">
          <span class="sub-heading">${a("frames.size")}</span>
          <span class="value">${f(s.size)}${s.sizeAssumed?`, ${a("frames.sizeAssumedShort")}`:""}</span>
          ${v}
        </div>
        <div class="sub-group">
          <span class="sub-heading">${a("frames.frame")}</span>
          <span class="value">${C(s.gen,s.color)}</span>
        </div>
        <div class="sub-group">
          <span class="sub-heading">${a("frames.mat")}</span>
          <span class="value">${$}</span>
          ${y}
        </div>`:n`<div class="sub-group">
        <span class="sub-heading">${a("frames.size")}</span>
        <af-segmented
          label=${a("frames.size")}
          .options=${O[s.gen].map(r=>({id:r,label:f(r)}))}
          .value=${b(this.wanted.size_class??s.size)}
          @af-change=${r=>this.patch({size_class:r.detail})}
        ></af-segmented>
        ${v}
        <span class="helper">${a("frames.size.helper")}</span>
        ${R(s.size)?o:n`<span class="helper">${a("frames.size.unverified")}</span>`}
      </div>
      <div class="sub-group">
        <span class="sub-heading">${a("frames.frame")}</span>
        <af-segmented
          label=${a("frames.frame")}
          .options=${E(s.gen).map(r=>({id:r,label:a(`frames.color.${r}`)}))}
          .value=${b(this.wanted.frame_color??s.color)}
          @af-change=${r=>this.patch({frame_color:r.detail})}
        ></af-segmented>
        <!-- the factory state as its own line: in a segment "Walnuss (Werkszustand)" is cut off on a phone -->
        <span class="helper">${a("frames.frame.factory",{color:a(`frames.color.${z[s.gen]}`)})}</span>
        ${s.color==="other"?n`<span class="helper">${a("frames.frame.helper")}</span>`:o}
      </div>
      <div class="sub-group">
        <span class="sub-heading">${a("frames.mat")}</span>
        <span class="value">${$}</span>
        ${y} ${i.faceEstimated&&i.board?n`<span class="helper">${a("frames.mat.faceEstimated",{face:i.face})}</span>`:o}
      </div>`}};c([m({attribute:false})],l.prototype,"info",void 0);c([m({type:Boolean,reflect:true})],l.prototype,"readonly",void 0);c([m({type:Boolean,attribute:"scale-raised"})],l.prototype,"scaleRaised",void 0);c([m({attribute:false})],l.prototype,"wanted",void 0);l=c([S("af-frame-physical")],l);export{Z as n,f as r,C as t};
