import{A as d,Dn as c,Mn as y,Sn as $,Tn as m,Zt as a,_t as w,kn as s,o as _,vt as x,wn as h,yt as g}from"./roving-BhZb0WTR.js";import"./af-thumb-BCzLvsCL.js";import"./af-empty-TJfcP-9F.js";import"./af-menu-DvXtNwUN.js";import"./af-list-item-uqj8wFM1.js";import"./af-progress-line-BHiZBgCH.js";import{a as E,i as R,n as f,r as b}from"./library-view-CfM-71j3.js";import{n as v}from"./fit-title-Bounec81.js";import{y as S}from"./logic-D49CWRpS.js";var z=y`:host{display: contents;}.crumbs{position: sticky;top: 0;z-index: var(--af-z-local-2);display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-1);padding: var(--af-space-2) var(--af-space-6);background: var(--af-surface-raised);font: var(--af-type-meta);color: var(--af-text-2);}.crumbs .here{color: var(--af-text);font-weight: var(--af-weight-strong);}.crumbs .sep{color: var(--af-text-3);}.crumbs .all{margin-left: auto;}.pane{padding: var(--af-space-2) var(--af-space-6) var(--af-space-6);animation: pane-in var(--af-dur-base) var(--af-ease-out) both;}@keyframes pane-in{from{opacity: 0;transform: translateY(var(--af-space-1));}}.other{margin: 0 0 var(--af-space-3) calc(var(--af-mark) + var(--af-space-3));}.glyph{display: grid;place-items: center;width: var(--af-thumb-xs);height: var(--af-thumb-xs);flex: none;overflow: hidden;border-radius: var(--af-radius-xs);background: var(--af-surface-sunken);color: var(--af-text-2);}.glyph img{width: 100%;height: 100%;object-fit: cover;}af-list-item[disabled]{color: var(--af-text-3);}.pane > af-list-item{margin-inline: calc(-1 * var(--af-row-inset));}.grid{display: grid;grid-template-columns: repeat(5, minmax(0, 1fr));gap: var(--af-space-3) var(--af-space-2);margin-top: var(--af-space-2);}af-thumb{min-width: 0;--af-check-size: var(--af-space-5);}af-thumb img{display: block;width: 100%;height: 100%;object-fit: cover;}.cap{display: block;height: 2lh;font: var(--af-type-picture);overflow: hidden;overflow-wrap: normal;hyphens: auto;hyphenate-limit-chars: 14 4 4;}.target{display: flex;align-items: center;gap: var(--af-space-2);margin-right: auto;font: var(--af-type-meta);color: var(--af-text-2);}.pick-hint{color: var(--af-text-2);font: var(--af-type-meta);}:host([narrow]) .grid, .narrow .grid{grid-template-columns: repeat(3, minmax(0, 1fr));}@media (width < 600px){.target, .pick-hint{flex: 1 1 100%;}.confirm{display: flex;width: 100%;}.grid{grid-template-columns: repeat(3, minmax(0, 1fr));}.crumbs, .pane{padding-left: var(--af-space-4);padding-right: var(--af-space-4);}}@media (prefers-reduced-motion: reduce){.pane{animation: none;}}`;function k(u){return u.replace(/\.[^.]+$/,"")}var l=class extends w{constructor(...t){super(...t),this.open=false,this.albums=[],this.albumId="",this.stack=[],this.node=null,this.loading=false,this.error="",this.picked=[],this.thumbs=new Map,this.target="",this.anchor="",this.shiftDown=false,this.token=0,this.onResize=()=>v(this.renderRoot),this.refocus=false,this.wasStatement=false}static{this.styles=[x,z]}connectedCallback(){super.connectedCallback(),window.addEventListener("resize",this.onResize)}disconnectedCallback(){super.disconnectedCallback(),window.removeEventListener("resize",this.onResize)}update(t){const i=this.open&&this.hasUpdated?this.shadowRoot?.activeElement:null;super.update(t),i&&!i.isConnected&&(this.refocus=true,this.renderRoot.querySelector("af-dialog")?.focusHeading())}focusEntry(){if(!this.refocus||this.loading)return;this.refocus=false;const t=this.renderRoot.querySelector("af-dialog");if(this.shadowRoot?.activeElement!==t)return;const i=this.renderRoot.querySelector(".pane af-list-item:not([disabled]), .pane af-thumb, .pane af-button");i?.updateComplete?.then(()=>(_(i.shadowRoot??i)[0]??i).focus())}updated(){this.focusEntry(),v(this.renderRoot);for(const t of this.renderRoot.querySelectorAll("af-thumb[data-id]"))t.selected=this.isPicked(t.dataset.id??"")}willUpdate(t){t.has("open")&&this.open&&(this.picked=[],this.target=this.albumId,this.stack=[{title:a("lib.import.root"),id:void 0}],this.load(void 0))}async load(t){const i=++this.token;this.loading=true,this.error="",this.node=null;try{const r=await this.browse?.(t);if(i!==this.token||!r)return;const o=new Map;if(await Promise.all((r.children??[]).filter(e=>e.thumbnail).slice(0,150).map(async e=>o.set(e.media_content_id,await E(this.hass,e.thumbnail)))),i!==this.token)return;this.thumbs=o,this.node=r}catch(r){i===this.token&&(this.error=r instanceof Error?r.message:String(r))}finally{i===this.token&&(this.loading=false)}}enter(t){this.stack=[...this.stack,{title:t.title,id:t.media_content_id}],this.anchor="",this.load(t.media_content_id)}goto(t){const i=this.stack[t];!i||t===this.stack.length-1||(this.stack=this.stack.slice(0,t+1),this.anchor="",this.load(i.id))}images(){return(this.node?.children??[]).filter(R)}isPicked(t){return this.picked.some(i=>i.id===t)}pick(t){return{id:t.media_content_id,title:k(t.title),thumb:this.thumbs.get(t.media_content_id)??""}}onThumb(t){const i=t.media_content_id,r=this.shiftDown;if(this.shiftDown=false,r&&this.anchor){const o=S(this.images().map(n=>n.media_content_id),this.anchor,i),e=this.images().filter(n=>o.includes(n.media_content_id)&&!this.isPicked(n.media_content_id)).map(n=>this.pick(n));this.picked=[...this.picked,...e]}else this.picked=this.isPicked(i)?this.picked.filter(o=>o.id!==i):[...this.picked,this.pick(t)];this.anchor=i}toggleAll(){const t=this.images(),i=t.every(o=>this.isPicked(o.media_content_id)),r=new Set(t.map(o=>o.media_content_id));this.picked=i?this.picked.filter(o=>!r.has(o.id)):[...this.picked,...t.filter(o=>!this.isPicked(o.media_content_id)).map(o=>this.pick(o))]}albumItems(){return[{id:"",label:a("lib.import.noAlbum"),checked:this.target===""},...this.albums.map(t=>({id:t.id,label:t.name,checked:this.target===t.id}))]}get statement(){if(this.loading)return this.wasStatement;const t=(this.node?.children??[]).filter(b),i=!this.images().length;return!!this.error||i&&(!t.length||t.every(r=>!f(r)))}renderBody(){if(this.loading)return s`<div class="pane"><af-progress-line text=${a("load.library")}></af-progress-line></div>`;if(this.error)return s`<div class="pane">
        <af-inline-error message=${a("lib.import.error")} detail=${a("lib.import.errorText")} @af-retry=${()=>{this.load(this.stack[this.stack.length-1]?.id)}}></af-inline-error>
      </div>`;const t=(this.node?.children??[]).filter(b),i=this.images();if(!t.length&&!i.length){const e=this.stack[this.stack.length-1]?.title??"";return this.stack.length<=1?s`<div class="pane">
            <af-empty headline=${a("lib.import.empty")} text=${a("lib.import.emptyText")}>
              <af-button variant="primary" trailing-icon="external" href="/media-browser">${a("lib.import.emptyAction")}</af-button>
              <af-help slot="help" text topic="help.library.mediaSource"></af-help>
            </af-empty>
          </div>`:s`<div class="pane">
            <af-empty headline=${a("lib.import.folderEmpty",{folder:e})} text=${a("lib.import.folderEmptyText")}>
              <af-button icon="chevron-up" @click=${()=>this.goto(this.stack.length-2)}>${a("lib.import.folderEmptyAction")}</af-button>
            </af-empty>
          </div>`}const r=!i.length&&t.every(e=>!f(e)),o=r?s`<af-inline-error message=${a("lib.import.noBytes")} detail=${a("lib.import.noBytesText")} retry-label=""></af-inline-error>
          <af-button class="other" size="sm" icon="back" @click=${()=>this.stack.length>1?this.goto(0):void this.load(void 0)}>${a("lib.import.noBytesAction")}</af-button>`:c;return s`<div class="pane" role="group" aria-label=${this.stack[this.stack.length-1]?.title??""}>
      ${o}
      ${t.map(e=>{const n=f(e),p=this.thumbs.get(e.media_content_id);return s`<af-list-item ?disabled=${!n} @af-activate=${()=>n&&this.enter(e)}>
          <span slot="leading" class="glyph">${p?s`<img src=${p} alt="" />`:s`<af-icon name="album"></af-icon>`}</span>
          ${e.title} ${n?s`<af-icon slot="trailing" name="next"></af-icon>`:r?c:s`<span slot="trailing">${a("lib.import.noBytes")}</span>`}
        </af-list-item>`})}
      ${i.length?s`<div class="grid" role="group" @keydown=${{handleEvent:e=>this.shiftDown=e.shiftKey&&(e.key==="Enter"||e.key===" "),capture:true}}>
              ${i.map(e=>{const n=this.isPicked(e.media_content_id);return s`<af-thumb
                  selectable
                  selecting
                  ?selected=${n}
                  label=${e.title}
                  title=${e.title}
                  data-id=${e.media_content_id}
                  @pointerdown=${p=>this.shiftDown=p.shiftKey}
                  @af-toggle=${()=>this.onThumb(e)}
                  ><img slot="media" src=${this.thumbs.get(e.media_content_id)??""} alt="" loading="lazy" decoding="async" /><span
                    slot="caption"
                    class="cap"
                    aria-hidden="true"
                    data-title=${k(e.title)}
                  ></span
                ></af-thumb>`})}
            </div>`:c}
    </div>`}render(){const t=this.statement;this.loading||(this.wasStatement=t);const i=this.images(),r=i.length>0&&i.every(e=>this.isPicked(e.media_content_id)),o=this.albums.find(e=>e.id===this.target);return s`<af-dialog size=${t?"lg":"xl"} detent=${t?"fit":""} ?open=${this.open} heading=${a("lib.import.title")} @af-close=${()=>g(this,"lib-close")}>
      <af-help slot="header-actions" topic="help.library.import" about=${a("lib.import.title")}></af-help>
      ${t&&this.stack.length<=1&&!this.node?.children?.length?c:s`<nav class="crumbs" aria-label=${a("lib.import.path")}>
              ${this.stack.map((e,n)=>{const p=n===this.stack.length-1;return s`${n?s`<span class="sep" aria-hidden="true">/</span>`:c}${p?s`<span class="here" aria-current="page">${e.title}</span>`:s`<af-button variant="link" @click=${()=>this.goto(n)}>${e.title}</af-button>`}`})}
              ${i.length?s`<af-button class="all" variant="quiet" size="sm" @click=${()=>this.toggleAll()}>${r?a("lib.import.noneInFolder"):a("lib.import.allInFolder")}</af-button>`:c}
            </nav>`}
      ${this.renderBody()}
      ${t?c:s`<div slot="footer" class="target">
                <span>${a("lib.import.into")}</span>
                <af-menu .items=${this.albumItems()} label=${a("lib.import.into")} @af-select=${e=>this.target=e.detail.id}>
                  <af-button slot="trigger" variant="quiet" icon="album" trailing-icon="chevron-down">${o?.name??a("lib.import.noAlbum")}</af-button>
                </af-menu>
              </div>
              ${this.picked.length?c:s`<span slot="footer" class="pick-hint">${a("lib.import.pickHint")}</span>`}
              <af-button
                slot="footer"
                class="confirm"
                variant="primary"
                ?disabled=${this.picked.length===0}
                disabled-reason=${a("lib.import.pickHint")}
                @click=${()=>g(this,"lib-import",{items:this.picked,albumId:o?.id??null})}
              >
                ${this.picked.length?a("lib.import.confirm",{n:this.picked.length}):a("lib.import.confirmNone")}
              </af-button>`}
    </af-dialog>`}};d([m({type:Boolean})],l.prototype,"open",void 0);d([m({attribute:false})],l.prototype,"browse",void 0);d([m({attribute:false})],l.prototype,"hass",void 0);d([m({attribute:false})],l.prototype,"albums",void 0);d([m()],l.prototype,"albumId",void 0);d([h()],l.prototype,"stack",void 0);d([h()],l.prototype,"node",void 0);d([h()],l.prototype,"loading",void 0);d([h()],l.prototype,"error",void 0);d([h()],l.prototype,"picked",void 0);d([h()],l.prototype,"thumbs",void 0);d([h()],l.prototype,"target",void 0);l=d([$("lib-import")],l);export{l as LibImport};
