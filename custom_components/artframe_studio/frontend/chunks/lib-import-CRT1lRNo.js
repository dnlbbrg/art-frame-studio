import{Bt as a,cn as s,ct as y,dn as $,in as m,lt as b,on as d,rn as h,st as w,tn as _,x as c}from"./roving-BsrKEPd7.js";import"./af-thumb-D2ky__8c.js";import"./af-empty-Cr2GFSW3.js";import"./af-menu-B4yOm00h.js";import"./af-list-item-D4MinNwa.js";import"./af-progress-line-DvQfnwwq.js";import{a as x,i as z,n as f,r as u}from"./library-view-WnioU9-L.js";import{n as v}from"./fit-title-Bounec81.js";import{y as I}from"./logic-DPpxteYc.js";function k(g){return g.replace(/\.[^.]+$/,"")}var l=class extends w{constructor(...t){super(...t),this.open=false,this.albums=[],this.albumId="",this.stack=[],this.node=null,this.loading=false,this.error="",this.picked=[],this.thumbs=new Map,this.target="",this.anchor="",this.shiftDown=false,this.token=0,this.onResize=()=>v(this.renderRoot),this.wasStatement=false}static{this.styles=[y,$`:host{display: contents;}.crumbs{position: sticky;top: 0;z-index: var(--af-z-local-2);display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-1);padding: var(--af-space-2) var(--af-space-6);background: var(--af-surface-raised);font: var(--af-type-meta);color: var(--af-text-2);}.crumbs .here{color: var(--af-text);font-weight: var(--af-weight-strong);}.crumbs .sep{color: var(--af-text-3);}.crumbs .all{margin-left: auto;}.pane{padding: var(--af-space-2) var(--af-space-6) var(--af-space-6);animation: pane-in var(--af-dur-base) var(--af-ease-out) both;}@keyframes pane-in{from{opacity: 0;transform: translateY(var(--af-space-1));}}.other{margin: 0 0 var(--af-space-3) calc(var(--af-mark) + var(--af-space-3));}.glyph{display: grid;place-items: center;width: var(--af-thumb-xs);height: var(--af-thumb-xs);flex: none;overflow: hidden;border-radius: var(--af-radius-xs);background: var(--af-surface-sunken);color: var(--af-text-2);}.glyph img{width: 100%;height: 100%;object-fit: cover;}af-list-item[disabled]{color: var(--af-text-3);}.pane > af-list-item{margin-inline: calc(-1 * var(--af-row-inset));}.grid{display: grid;grid-template-columns: repeat(5, minmax(0, 1fr));gap: var(--af-space-3) var(--af-space-2);margin-top: var(--af-space-2);}af-thumb{min-width: 0;--af-check-size: var(--af-space-5);}af-thumb img{display: block;width: 100%;height: 100%;object-fit: cover;}.cap{display: block;height: 2lh;font: var(--af-type-picture);overflow: hidden;overflow-wrap: normal;hyphens: auto;hyphenate-limit-chars: 14 4 4;}.target{display: flex;align-items: center;gap: var(--af-space-2);margin-right: auto;font: var(--af-type-meta);color: var(--af-text-2);}.pick-hint{color: var(--af-text-2);font: var(--af-type-meta);}:host([narrow]) .grid, .narrow .grid{grid-template-columns: repeat(3, minmax(0, 1fr));}@media (width < 600px){.target, .pick-hint{flex: 1 1 100%;}.confirm{display: flex;width: 100%;}.grid{grid-template-columns: repeat(3, minmax(0, 1fr));}.crumbs, .pane{padding-left: var(--af-space-4);padding-right: var(--af-space-4);}}@media (prefers-reduced-motion: reduce){.pane{animation: none;}}`]}connectedCallback(){super.connectedCallback(),window.addEventListener("resize",this.onResize)}disconnectedCallback(){super.disconnectedCallback(),window.removeEventListener("resize",this.onResize)}updated(){v(this.renderRoot);for(const t of this.renderRoot.querySelectorAll("af-thumb[data-id]"))t.selected=this.isPicked(t.dataset.id??"")}willUpdate(t){t.has("open")&&this.open&&(this.picked=[],this.target=this.albumId,this.stack=[{title:a("lib.import.root"),id:void 0}],this.load(void 0))}async load(t){const e=++this.token;this.loading=true,this.error="",this.node=null;try{const o=await this.browse?.(t);if(e!==this.token||!o)return;const r=new Map;if(await Promise.all((o.children??[]).filter(i=>i.thumbnail).slice(0,150).map(async i=>r.set(i.media_content_id,await x(this.hass,i.thumbnail)))),e!==this.token)return;this.thumbs=r,this.node=o}catch(o){e===this.token&&(this.error=o instanceof Error?o.message:String(o))}finally{e===this.token&&(this.loading=false)}}enter(t){this.stack=[...this.stack,{title:t.title,id:t.media_content_id}],this.anchor="",this.load(t.media_content_id)}goto(t){const e=this.stack[t];!e||t===this.stack.length-1||(this.stack=this.stack.slice(0,t+1),this.anchor="",this.load(e.id))}images(){return(this.node?.children??[]).filter(z)}isPicked(t){return this.picked.some(e=>e.id===t)}pick(t){return{id:t.media_content_id,title:k(t.title),thumb:this.thumbs.get(t.media_content_id)??""}}onThumb(t){const e=t.media_content_id,o=this.shiftDown;if(this.shiftDown=false,o&&this.anchor){const r=I(this.images().map(n=>n.media_content_id),this.anchor,e),i=this.images().filter(n=>r.includes(n.media_content_id)&&!this.isPicked(n.media_content_id)).map(n=>this.pick(n));this.picked=[...this.picked,...i]}else this.picked=this.isPicked(e)?this.picked.filter(r=>r.id!==e):[...this.picked,this.pick(t)];this.anchor=e}toggleAll(){const t=this.images(),e=t.every(r=>this.isPicked(r.media_content_id)),o=new Set(t.map(r=>r.media_content_id));this.picked=e?this.picked.filter(r=>!o.has(r.id)):[...this.picked,...t.filter(r=>!this.isPicked(r.media_content_id)).map(r=>this.pick(r))]}albumItems(){return[{id:"",label:a("lib.import.noAlbum"),checked:this.target===""},...this.albums.map(t=>({id:t.id,label:t.name,checked:this.target===t.id}))]}get statement(){if(this.loading)return this.wasStatement;const t=(this.node?.children??[]).filter(u),e=!this.images().length;return!!this.error||e&&(!t.length||t.every(o=>!f(o)))}renderBody(){if(this.loading)return s`<div class="pane"><af-progress-line text=${a("load.library")}></af-progress-line></div>`;if(this.error)return s`<div class="pane">
        <af-inline-error message=${a("lib.import.error")} detail=${a("lib.import.errorText")} @af-retry=${()=>{this.load(this.stack[this.stack.length-1]?.id)}}></af-inline-error>
      </div>`;const t=(this.node?.children??[]).filter(u),e=this.images();if(!t.length&&!e.length){const i=this.stack[this.stack.length-1]?.title??"";return this.stack.length<=1?s`<div class="pane">
            <af-empty headline=${a("lib.import.empty")} text=${a("lib.import.emptyText")}>
              <af-button variant="primary" trailing-icon="external" href="/media-browser">${a("lib.import.emptyAction")}</af-button>
              <af-help slot="help" text topic="help.library.mediaSource"></af-help>
            </af-empty>
          </div>`:s`<div class="pane">
            <af-empty headline=${a("lib.import.folderEmpty",{folder:i})} text=${a("lib.import.folderEmptyText")}>
              <af-button icon="chevron-up" @click=${()=>this.goto(this.stack.length-2)}>${a("lib.import.folderEmptyAction")}</af-button>
            </af-empty>
          </div>`}const o=!e.length&&t.every(i=>!f(i)),r=o?s`<af-inline-error message=${a("lib.import.noBytes")} detail=${a("lib.import.noBytesText")} retry-label=""></af-inline-error>
          <af-button class="other" size="sm" icon="back" @click=${()=>this.stack.length>1?this.goto(0):void this.load(void 0)}>${a("lib.import.noBytesAction")}</af-button>`:d;return s`<div class="pane" role="group" aria-label=${this.stack[this.stack.length-1]?.title??""}>
      ${r}
      ${t.map(i=>{const n=f(i),p=this.thumbs.get(i.media_content_id);return s`<af-list-item ?disabled=${!n} @af-activate=${()=>n&&this.enter(i)}>
          <span slot="leading" class="glyph">${p?s`<img src=${p} alt="" />`:s`<af-icon name="album"></af-icon>`}</span>
          ${i.title} ${n?s`<af-icon slot="trailing" name="next"></af-icon>`:o?d:s`<span slot="trailing">${a("lib.import.noBytes")}</span>`}
        </af-list-item>`})}
      ${e.length?s`<div class="grid" role="group" @keydown=${{handleEvent:i=>this.shiftDown=i.shiftKey&&(i.key==="Enter"||i.key===" "),capture:true}}>
              ${e.map(i=>{const n=this.isPicked(i.media_content_id);return s`<af-thumb
                  selectable
                  selecting
                  ?selected=${n}
                  label=${i.title}
                  title=${i.title}
                  data-id=${i.media_content_id}
                  @pointerdown=${p=>this.shiftDown=p.shiftKey}
                  @af-toggle=${()=>this.onThumb(i)}
                  ><img slot="media" src=${this.thumbs.get(i.media_content_id)??""} alt="" loading="lazy" decoding="async" /><span
                    slot="caption"
                    class="cap"
                    aria-hidden="true"
                    data-title=${k(i.title)}
                  ></span
                ></af-thumb>`})}
            </div>`:d}
    </div>`}render(){const t=this.statement;this.loading||(this.wasStatement=t);const e=this.images(),o=e.length>0&&e.every(i=>this.isPicked(i.media_content_id)),r=this.albums.find(i=>i.id===this.target);return s`<af-dialog size=${t?"lg":"xl"} detent=${t?"fit":""} ?open=${this.open} heading=${a("lib.import.title")} @af-close=${()=>b(this,"lib-close")}>
      <af-help slot="header-actions" topic="help.library.import" about=${a("lib.import.title")}></af-help>
      ${t&&this.stack.length<=1&&!this.node?.children?.length?d:s`<nav class="crumbs" aria-label=${a("lib.import.path")}>
              ${this.stack.map((i,n)=>{const p=n===this.stack.length-1;return s`${n?s`<span class="sep" aria-hidden="true">/</span>`:d}${p?s`<span class="here" aria-current="page">${i.title}</span>`:s`<af-button variant="link" @click=${()=>this.goto(n)}>${i.title}</af-button>`}`})}
              ${e.length?s`<af-button class="all" variant="quiet" size="sm" @click=${()=>this.toggleAll()}>${o?a("lib.import.noneInFolder"):a("lib.import.allInFolder")}</af-button>`:d}
            </nav>`}
      ${this.renderBody()}
      ${t?d:s`<div slot="footer" class="target">
                <span>${a("lib.import.into")}</span>
                <af-menu .items=${this.albumItems()} label=${a("lib.import.into")} @af-select=${i=>this.target=i.detail.id}>
                  <af-button slot="trigger" variant="quiet" icon="album" trailing-icon="chevron-down">${r?.name??a("lib.import.noAlbum")}</af-button>
                </af-menu>
              </div>
              ${this.picked.length?d:s`<span slot="footer" class="pick-hint">${a("lib.import.pickHint")}</span>`}
              <af-button
                slot="footer"
                class="confirm"
                variant="primary"
                ?disabled=${this.picked.length===0}
                disabled-reason=${a("lib.import.pickHint")}
                @click=${()=>b(this,"lib-import",{items:this.picked,albumId:this.target||null})}
              >
                ${this.picked.length?a("lib.import.confirm",{n:this.picked.length}):a("lib.import.confirmNone")}
              </af-button>`}
    </af-dialog>`}};c([m({type:Boolean})],l.prototype,"open",void 0);c([m({attribute:false})],l.prototype,"browse",void 0);c([m({attribute:false})],l.prototype,"hass",void 0);c([m({attribute:false})],l.prototype,"albums",void 0);c([m()],l.prototype,"albumId",void 0);c([h()],l.prototype,"stack",void 0);c([h()],l.prototype,"node",void 0);c([h()],l.prototype,"loading",void 0);c([h()],l.prototype,"error",void 0);c([h()],l.prototype,"picked",void 0);c([h()],l.prototype,"thumbs",void 0);c([h()],l.prototype,"target",void 0);l=c([_("lib-import")],l);export{l as LibImport};
