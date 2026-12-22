import{Qt as r,cn as i,ct as l,dn as d,in as a,mt as p,on as n,rn as h,st as c,tn as f,x as e}from"./roving-BsrKEPd7.js";var t=class extends c{constructor(...s){super(...s),this.tone="neutral",this.text="",this.detail="",this.help="",this.rule=false,this.size=new r(this),this.hasAction=false}static{this.styles=[l,p,d`:host{--tone: var(--af-text-2);display: flex;align-items: flex-start;gap: var(--af-space-3);padding: var(--af-space-3) 0;}:host([tone="danger"]){--tone: var(--af-danger);}:host([tone="warning"]){--tone: var(--af-warning);}:host([tone="ok"]){--tone: var(--af-success);}:host([tone="neutral"]){--tone: var(--af-offline);}:host([rule]){border-top: var(--af-rule-w) solid var(--af-danger);padding-top: var(--af-space-4);}.swatch{--swatch: var(--tone);margin-top: var(--af-space-2);}.body{flex: 1;min-width: 0;display: flex;flex-wrap: wrap;align-items: flex-start;gap: var(--af-space-2) var(--af-space-3);}.text{flex: 1 1 var(--af-wrap-basis);min-width: 0;}.sentence{font: var(--af-type-ui);text-wrap: pretty;}.detail{margin-top: var(--af-space-1);font: var(--af-type-meta);color: var(--af-text-2);}.action{flex: none;}.action[hidden]{display: none;}:host([size="narrow"]) .action{flex-basis: 100%;}`]}render(){return this.setAttribute("size",this.size.value),i`<span class="swatch" aria-hidden="true"></span>
      <div class="body">
        <div class="text" role=${this.tone==="danger"?"alert":"status"}>
          <div class="sentence">${this.text}${this.help?i`  <af-help topic=${this.help}></af-help>`:n}</div>
          ${this.detail?i`<div class="detail">${this.detail}</div>`:n}
        </div>
        <div class="action" ?hidden=${!this.hasAction}>
          <slot
            @slotchange=${s=>this.hasAction=s.target.assignedNodes({flatten:true}).some(o=>o.nodeType===Node.ELEMENT_NODE||(o.textContent??"").trim()!=="")}
          ></slot>
        </div>
      </div>`}};e([a({reflect:true})],t.prototype,"tone",void 0);e([a()],t.prototype,"text",void 0);e([a()],t.prototype,"detail",void 0);e([a()],t.prototype,"help",void 0);e([a({type:Boolean,reflect:true})],t.prototype,"rule",void 0);e([h()],t.prototype,"hasAction",void 0);t=e([f("af-notice")],t);
