import{Bt as a,Qt as D,V as W,cn as i,ct as K,dn as S,in as y,lt as $,nn as z,on as p,rn as f,st as H,tn as M,x as n}from"./roving-BsrKEPd7.js";import{o as Y}from"./return-path-C50UC-RX.js";import{_t as Z,i as Q,s as J,u as X,vt as ee,yt as te}from"./store-Gng0Y-57.js";import{s as ae}from"./drag-landing-D-2ar-wV.js";import{n as ie}from"./af-ticket-C7Ij1yMh.js";import{n as B}from"./fit-title-Bounec81.js";import"./af-empty-Cr2GFSW3.js";import"./af-fields-CzTNRqq6.js";import"./af-filter-register-C07GuutD.js";import"./af-frame-DtsWthIZ.js";import"./af-segmented-VCNmXJEF.js";import"./af-send-button-DpQmGqxo.js";import"./af-skeleton-DD2G4Urp.js";import"./af-thumb-D2ky__8c.js";import"./strings-xcWD6_aH.js";var se=S`.cap{display: grid;gap: var(--af-space-0);min-width: 0;}.cap .picture-title{display: block;height: 2lh;overflow: hidden;overflow-wrap: normal;hyphens: auto;hyphenate-limit-chars: 14 4 4;font: var(--af-type-ui);color: var(--af-text);}.cap .state{display: block;height: 1lh;overflow: hidden;overflow-wrap: normal;color: var(--af-text-2);font: var(--af-type-meta);}`;ie({"picker.sub.portrait":["F\xFCr {frame}, h\xE4ngt im Hochformat","For {frame}, hangs in portrait"],"picker.sub.landscape":["F\xFCr {frame}, h\xE4ngt im Querformat","For {frame}, hangs in landscape"],"picker.help.cover.portrait":["F\xFCllt den Rahmen im Hochformat, die R\xE4nder werden beschnitten.","Fills the frame in portrait, the edges are cropped."],"picker.help.cover.landscape":["F\xFCllt den Rahmen im Querformat, die R\xE4nder werden beschnitten.","Fills the frame in landscape, the edges are cropped."],"picker.help.contain.portrait":["Zeigt das ganze Bild im Hochformat, freie Fl\xE4chen bleiben einfarbig.","Shows the whole picture in portrait, free space stays plain."],"picker.help.contain.landscape":["Zeigt das ganze Bild im Querformat, freie Fl\xE4chen bleiben einfarbig.","Shows the whole picture in landscape, free space stays plain."],"picker.caption.shown":["Wird gerade angezeigt","Showing now"],"picker.caption.onFrame":["Auf dem Rahmen","On the frame"],"picker.summary.cover":["{title}, f\xFCllend.","{title}, filling the frame."],"picker.summary.contain":["{title}, eingepasst.","{title}, fitted."],"picker.usually":["Meist {min} bis {max} s.","Usually {min} to {max} s."],"picker.preview":["Vorschau auf {frame}","Preview on {frame}"],"picker.uploading":["L\xE4dt hoch \u2026","Uploading \u2026"],"picker.drop":["Oder Bilder hierher ziehen.","Or drag pictures here."],"picker.dropNow":["Loslassen zum Hochladen","Release to upload"]});function V(c){return c.filter(t=>t.type.startsWith("image/")||/\.(heic|heif)$/i.test(t.name))}async function re(c,t,e){const s=[];let r="";for(const h of V(t))try{s.push(await c.actions.upload(h,{albumId:e}))}catch(v){r=ae(v)}return s.length&&c.toast(a("toast.uploaded",{n:s.length}),{tone:"green"}),r&&c.toast(a("toast.uploadFailed",{reason:r}),{tone:"red"}),s}function oe(c){return c.info.orientation??(c.info.mounting%180===90?"landscape":"portrait")}function ne(c,t,e){return c===t?"shown":e.has(c)?"onFrame":""}var d=class extends H{constructor(...t){super(...t),this.deviceId="",this.open=false,this.temporary=false,this.album="all",this.search="",this.selected="",this.fit="cover",this.temp=false,this.sending=false,this.tiles=0,this.store=new Q(this),this.size=new D(this),this.titleFit=new ResizeObserver(()=>B(this.renderRoot)),this.searchTimer=0,this.tilesTimer=0,this.idle=0,this.lastKey="",this.onUploaded=e=>{e.detail.length===1&&(this.selected=e.detail[0]?.id??""),window.clearTimeout(this.searchTimer),this.search="",this.store.value.invalidateLibrary(this.query),this.lastKey="",this.requestUpdate()},this.clearSearch=()=>{window.clearTimeout(this.searchTimer),this.search=""}}static{this.styles=[K,S`:host{display: contents;}.layout{display: grid;grid-template-columns: var(--af-rail) minmax(0, 1fr) var(--af-picker-side-w);height: 100%;min-height: 0;border-top: var(--af-border);}.layout.medium{grid-template-columns: minmax(0, 1fr) var(--af-picker-side-w-medium);}.layout.bare{grid-template-columns: var(--af-rail) minmax(0, 1fr);}.layout.bare.medium, .layout.none{grid-template-columns: minmax(0, 1fr);}.layout.bare .main{display: flex;flex-direction: column;}.layout.bare .main > .gate > *{flex: 1 1 auto;min-height: 0;}.rail{min-height: 0;overflow: auto;padding: var(--af-space-4) var(--af-space-3) var(--af-space-4) var(--af-sheet-inset);border-right: var(--af-border);}.main{min-height: 0;overflow: auto;overscroll-behavior: contain;padding: var(--af-space-4) var(--af-sheet-inset) var(--af-space-6);}.side{display: flex;flex-direction: column;align-items: center;gap: var(--af-space-4);min-height: 0;overflow: auto;padding: var(--af-space-8) var(--af-space-6) var(--af-space-6);background: var(--af-surface-sunken);border-left: var(--af-border);text-align: center;}.side af-frame{--af-frame-w: calc(var(--af-frame-scale-home) * var(--_w) / var(--_l));max-width: 100%;}.help{margin: 0;max-width: var(--af-measure-help);color: var(--af-text-2);font: var(--af-type-meta);text-wrap: pretty;}.tools{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-3) var(--af-space-6);margin-bottom: var(--af-space-4);}.tools af-filter-register{flex: 1 1 var(--af-toolbar-field-w);min-width: 0;}.tools af-field{flex: 0 1 var(--af-toolbar-field-w);min-width: var(--af-tile-min);}.grid{display: grid;grid-template-columns: repeat(auto-fill, minmax(var(--af-tile-min), 1fr));gap: var(--af-space-5) var(--af-space-4);align-items: start;}.tile{min-width: 0;}.skeleton{--af-skeleton-ratio: 3 / 4;--af-skeleton-h: auto;}.sentinel{height: var(--af-line-w);}.gate{display: contents;}.foot{display: flex;flex: 1;flex-wrap: wrap;align-items: center;justify-content: flex-end;gap: var(--af-space-3);min-width: 0;}.summary{flex: 1 1 var(--af-toolbar-field-w);margin: 0;min-width: 0;color: var(--af-text-2);font: var(--af-type-meta);text-wrap: pretty;}.summary.reason{color: var(--af-danger-text);}.nbody{display: grid;gap: var(--af-space-3);}.nbody .grid{grid-template-columns: repeat(2, minmax(0, 1fr));gap: var(--af-space-4) var(--af-space-3);}.dock{display: grid;grid-template-columns: var(--af-thumb-lg) minmax(0, 1fr);align-items: start;gap: var(--af-space-2) var(--af-space-4);width: 100%;}.dock af-frame{--af-frame-w: calc(var(--af-frame-scale-dock) * var(--_w) / var(--_l));}.dock .opts{display: grid;gap: var(--af-space-2);min-width: 0;}.dock .help{max-width: none;}.nfoot{display: grid;gap: var(--af-space-3);width: 100%;}.nfoot .actions{display: grid;grid-template-columns: repeat(2, minmax(0, 1fr));gap: var(--af-space-3);}.nfoot .summary.reason{flex: none;}`,se]}get query(){return{view:"all",album:this.album==="all"?null:this.album,query:this.search}}connectedCallback(){super.connectedCallback();const t=()=>{this.idle=0,!(this.open||!this.isConnected||!this.deviceId)&&this.store.value.loadLibrary(this.query).then(()=>{this.tiles<12&&(this.tiles=12)}).catch(()=>{})};this.idle=typeof requestIdleCallback=="function"?requestIdleCallback(t,{timeout:1500}):window.setTimeout(t,600)}willUpdate(t){t.has("open")&&this.open&&(this.temp=this.temporary,this.selected="",this.fit="cover",this.tiles<12&&(this.tiles=12),window.clearTimeout(this.tilesTimer),this.tilesTimer=window.setTimeout(()=>this.tiles=Number.POSITIVE_INFINITY,W.slow+160))}updated(){if(B(this.renderRoot),this.grid&&this.titleFit.observe(this.grid),!this.open)return;const t=JSON.stringify(this.query);(t!==this.lastKey||this.store.value.libraryDropped(this.query))&&(this.lastKey=t,this.store.value.loadLibrary(this.query)),this.observer?.disconnect();const e=this.sentinel;e&&typeof IntersectionObserver=="function"&&(this.observer=new IntersectionObserver(s=>{const r=this.store.value.library(this.query);s.some(h=>h.isIntersecting)&&r&&!r.done&&!r.loading&&this.store.value.loadLibrary(this.query,true)}),this.observer.observe(e))}disconnectedCallback(){super.disconnectedCallback(),this.observer?.disconnect(),this.titleFit.disconnect(),window.clearTimeout(this.searchTimer),window.clearTimeout(this.tilesTimer),this.idle&&typeof cancelIdleCallback=="function"?cancelIdleCallback(this.idle):window.clearTimeout(this.idle),this.idle=0}async send(){const t=this.store.value;if(!(!this.selected||this.sending)){this.sending=true;try{await t.actions.send({image_ids:[this.selected],targets:[this.deviceId],fit:this.fit,temporary_seconds:this.temp?3600:null}),$(this,"af-close")}catch(e){const s=e instanceof X&&e.code==="budget_exhausted"?a("term.budgetExhausted"):J(e);t.toast(a("frames.sendFailed",{reason:s}),{tone:"red"})}finally{this.sending=false}}}renderEmpty(t){if(this.search)return i`<af-empty headline=${a("frames.picker.empty.title",{query:this.search})} text=${a("frames.picker.empty.text")}>
        <af-button icon="close" @click=${this.clearSearch}>${a("frames.picker.empty.action")}</af-button>
      </af-empty>`;const e=this.store.value.state.albums.find(h=>h.id===this.album),[s,r]=e?[a("picker.empty.album.title",{album:e.name}),a("picker.empty.album.text")]:[a("picker.empty.library.title"),a("picker.empty.library.text",{frame:t})];return i`<af-picker-upload album-id=${e?.id??""} headline=${s} text=${r} @af-uploaded=${this.onUploaded}></af-picker-upload>`}renderGrid(t,e){const s=this.store.value.library(this.query),r=!s||s.loading&&s.images.length===0;return i`<af-skeleton-gate class="gate" ?loading=${r}>
      <div slot="skeleton" class="grid" style="--_ratio:${e}">${Array.from({length:12},()=>i`<af-skeleton class="skeleton"></af-skeleton>`)}</div>
      ${r||!s?p:this.renderLoaded(t,e,s)}
    </af-skeleton-gate>`}renderLoaded(t,e,s){const r=this.store.value;if(s.error&&s.images.length===0)return i`<af-inline-error
        message=${a("frames.picker.failed")}
        detail=${s.error}
        @af-retry=${()=>{r.invalidateLibrary(this.query),this.lastKey="",this.requestUpdate()}}
      ></af-inline-error>`;if(s.images.length===0)return this.renderEmpty(this.store.value.frameName(t.info.device_id));const h=r.budgetExhausted(),v=r.state.deliveries.filter(o=>o.device_id===t.info.device_id),_=v.find(o=>o.phase==="shown")?.image_id??null,g=new Set(v.filter(o=>o.phase==="shown"||o.phase==="replaced").map(o=>o.image_id)),w=r.state.albums;return i`<div class="grid" role="radiogroup" aria-label=${a("frames.picker.title")} style="--_ratio:${e}">
        ${Y(s.images.slice(0,this.tiles),o=>o.id,o=>{const m=ne(o.id,_,g),b=m==="shown"?a("picker.caption.shown"):m==="onFrame"?a("picker.caption.onFrame"):w.find(k=>o.albums.includes(k.id))?.name??"";return i`<af-thumb
              class="tile"
              radio
              .image=${o}
              ratio=${e}
              ?selected=${this.selected===o.id}
              data-id=${o.id}
              @click=${()=>this.selected=o.id}
              @dblclick=${()=>{this.selected=o.id,h||this.send()}}
            >
              <span slot="caption" class="cap">
                <span class="picture-title" data-title=${o.title??a("common.untitled")}></span>
                <span class="state" data-title=${b}></span>
              </span>
            </af-thumb>`})}
      </div>
      ${this.tiles===Number.POSITIVE_INFINITY?i`<div class="sentinel"></div>`:p}`}render(){const t=this.store.value,e=t.frame(this.deviceId);if(!e)return p;const s=t.frameName(e.info.device_id),r=oe(e),h=r==="landscape"?"4 / 3":"3 / 4",v=this.size.value,_=v==="narrow",g=t.budgetExhausted(),w=t.library({view:"all",album:null,query:""})?.total,o=[{id:"all",label:a("frames.picker.all"),...w!=null?{count:w}:{}},...t.state.albums.map(l=>({id:l.id,label:l.name,count:l.image_ids.length}))],m=t.library(this.query)?.images.find(l=>l.id===this.selected)??t.image(this.selected),b=l=>i`<af-filter-register
        variant=${l}
        label=${a("frames.picker.albums")}
        .options=${o}
        value=${this.album}
        @af-change=${j=>{this.album=j.detail,this.selected=""}}
      ></af-filter-register>`,k=i`<af-field
      variant="search"
      label=${a("frames.picker.search")}
      placeholder=${a("frames.picker.search")}
      .value=${this.search}
      @af-input=${l=>{window.clearTimeout(this.searchTimer),this.searchTimer=window.setTimeout(()=>this.search=l.detail,250)}}
    ></af-field>`,x=Z(e.info),L=i`<af-frame
      orientation=${r}
      gen=${x.gen}
      size=${x.size}
      color=${x.color}
      style=${`--_w:${ee(x).w};--_l:${te(t.state.frames)}`}
      fit=${this.fit}
      src=${m?.image_url??""}
      avg-color=${m?.avg_color??""}
      .focal=${m?.focal??[.5,.5]}
      mat-color=${this.fit==="contain"?e.info.contain_background:""}
      alt=${a("picker.preview",{frame:s})}
      .sweep=${false}
      shadow
    ></af-frame>`,O=i`<af-segmented
      label=${a("frames.picker.fit")}
      .options=${[{id:"cover",label:a("term.fit.cover")},{id:"contain",label:a("term.fit.contain")}]}
      value=${this.fit}
      @af-change=${l=>this.fit=l.detail}
    ></af-segmented>`,A=i`<p class="help">${a(`picker.help.${this.fit}.${r}`)}</p>`,C=i`<af-checkbox label=${a("term.temporary")} ?checked=${this.temp} @af-change=${l=>this.temp=l.detail}></af-checkbox>`,F=e.confirm_stats,N=g?i`<p class="summary reason">${a("term.budgetExhausted")}</p>`:m?i`<p class="summary">
            ${a(`picker.summary.${this.fit}`,{title:m.title??a("common.untitled")})}
            ${F?a("picker.usually",{min:Math.round(F.median_s),max:Math.round(F.p90_s)}):p}
          </p>`:i`<p class="summary">${a("frames.picker.pickFirst")}</p>`,G=i`<af-button @click=${()=>$(this,"af-close")}>${a("action.cancel")}</af-button>`,R=(l=false)=>i`<af-send-button
        class="send"
        single
        ?narrow=${l}
        .targets=${[{id:e.info.device_id,name:s,orientation:r}]}
        ?busy=${this.sending}
        ?disabled=${!this.selected||g}
        disabled-reason=${g?a("term.budgetExhausted"):a("frames.picker.pickFirst")}
        @af-send=${()=>{this.send()}}
      ></af-send-button>`,U=a(`picker.sub.${r}`,{frame:s}),P=l=>{l.stopPropagation(),$(this,"af-close")};if(_)return i`<af-sheet ?open=${this.open} focus-title detent="full" heading=${a("frames.picker.title")} sub=${U} @af-close=${P}>
        <div class="nbody">${b("inline")}${k}${this.renderGrid(e,h)}</div>
        <div class="nfoot" slot="footer">
          ${this.selected?i`<div class="dock">
                  ${L}
                  <div class="opts">${O}${A}${C}</div>
                </div>`:p}
          ${g||!this.selected?N:p}
          <div class="actions">
            <af-button block @click=${()=>$(this,"af-close")}>${a("action.cancel")}</af-button>
            ${R(true)}
          </div>
        </div>
      </af-sheet>`;const I=v==="medium",T=t.library(this.query),q=!!T&&!T.loading&&!T.error&&T.images.length===0,E=q&&this.album==="all"&&!this.search;return i`<af-dialog size="xl" ?open=${this.open} focus-title heading=${a("frames.picker.title")} sub=${U} @af-close=${P}>
      <div class="layout ${I?"medium":""} ${q?"bare":""} ${E?"none":""}">
        ${I||E?p:i`<nav class="rail">${b("list")}</nav>`}
        <div class="main">${E?p:i`<div class="tools">${I?b("inline"):p}${k}</div>`} ${this.renderGrid(e,h)}</div>
        ${q?p:i`<div class="side">${L}${O}${A}${C}</div>`}
      </div>
      <div class="foot" slot="footer">${N}${G}${R()}</div>
    </af-dialog>`}};n([y({attribute:"device-id"})],d.prototype,"deviceId",void 0);n([y({type:Boolean,reflect:true})],d.prototype,"open",void 0);n([y({type:Boolean})],d.prototype,"temporary",void 0);n([f()],d.prototype,"album",void 0);n([f()],d.prototype,"search",void 0);n([f()],d.prototype,"selected",void 0);n([f()],d.prototype,"fit",void 0);n([f()],d.prototype,"temp",void 0);n([f()],d.prototype,"sending",void 0);n([f()],d.prototype,"tiles",void 0);n([z(".sentinel")],d.prototype,"sentinel",void 0);n([z(".grid")],d.prototype,"grid",void 0);d=n([M("af-frame-picker")],d);var u=class extends H{constructor(...t){super(...t),this.headline="",this.text="",this.albumId="",this.uploading=false,this.over=false,this.store=new Q(this),this.size=new D(this),this.onOver=e=>{this.files(e)&&(e.preventDefault(),e.dataTransfer&&(e.dataTransfer.dropEffect="copy"),this.over=true)},this.onLeave=e=>{e.currentTarget.contains(e.relatedTarget)||(this.over=false)},this.onDrop=e=>{this.files(e)&&(e.preventDefault(),e.stopPropagation(),this.over=false,this.upload([...e.dataTransfer?.files??[]]),this.dispatchEvent(new Event("drop",{bubbles:true,composed:true})))}}static{this.styles=[K,S`:host{display: flex;flex-direction: column;}.drop{margin-block: auto;margin-inline: calc(-1 * var(--af-space-4));padding: 0 var(--af-space-4) var(--af-space-4);}.drop.over{outline: var(--af-border-drop);outline-offset: calc(-1 * var(--af-rule-w));}af-empty{padding-bottom: 0;}.hint{width: var(--af-statement-max);max-width: 100%;margin: var(--af-space-3) auto 0;text-align: center;color: var(--af-text-2);font: var(--af-type-meta);}`]}async upload(t){if(!this.store.value.state.isAdmin||!V(t).length||this.uploading)return;this.uploading=true;const e=await re(this.store.value,t,this.albumId||null);this.uploading=false,e.length&&$(this,"af-uploaded",e)}files(t){return[...t.dataTransfer?.types??[]].includes("Files")}render(){return this.store.value.state.isAdmin?i`<div class="drop ${this.over?"over":""}" @dragenter=${this.onOver} @dragover=${this.onOver} @dragleave=${this.onLeave} @drop=${this.onDrop}>
      <af-empty headline=${this.headline} text=${this.text}>
        <af-button variant="primary" icon="upload" ?loading=${this.uploading} loading-label=${a("picker.uploading")} @click=${()=>this.input?.click()}>${a("picker.empty.library.action")}</af-button>
      </af-empty>
      ${this.size.value==="narrow"?p:i`<p class="hint" aria-hidden="true">${this.over?a("picker.dropNow"):a("picker.drop")}</p>`}
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        hidden
        @change=${t=>{const e=t.target;this.upload([...e.files??[]]),e.value=""}}
      />
    </div>`:i`<af-empty headline=${this.headline}></af-empty>`}};n([y()],u.prototype,"headline",void 0);n([y()],u.prototype,"text",void 0);n([y({attribute:"album-id"})],u.prototype,"albumId",void 0);n([f()],u.prototype,"uploading",void 0);n([f()],u.prototype,"over",void 0);n([z("input[type=file]")],u.prototype,"input",void 0);u=n([M("af-picker-upload")],u);export{re as n,V as r,oe as t};
