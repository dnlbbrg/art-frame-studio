import{A as e,Dn as r,Mn as l,Sn as p,Tn as i,Zt as f,_t as h,kn as a,vt as d,wn as c,yt as s}from"./roving-BhZb0WTR.js";import"./af-fields-Cg3kvUfk.js";import"./af-hold-button-BgnRtlfu.js";var t=class extends h{constructor(...o){super(...o),this.open=false,this.heading="",this.text="",this.confirmLabel="",this.cancelLabel="",this.typed="",this.busy=false,this.irreversible=false,this.plain=false,this.about="",this.entry="",this.confirm=n=>{n.stopPropagation(),this.ready()&&s(this,"af-confirm")}}static{this.styles=[d,l`p{margin: 0;color: var(--af-text-2);text-wrap: pretty;}af-field{margin-top: var(--af-space-4);}`]}ready(){return!this.typed||this.entry.trim()===this.typed}render(){return a`<af-dialog
      heading=${this.heading}
      ?open=${this.open}
      @af-close=${o=>{o.stopPropagation(),s(this,"af-cancel")}}
    >
      ${this.text?a`<p>${this.text}</p>`:r}
      <slot></slot>
      ${this.typed?a`<af-field label=${this.typed} .value=${this.entry} @af-input=${o=>this.entry=o.detail}></af-field>`:r}
      <af-button slot="footer" variant="quiet" @click=${()=>s(this,"af-cancel")} autofocus>${this.cancelLabel||f("action.cancel")}</af-button>
      ${this.plain?a`<af-button slot="footer" variant="destructive" ?disabled=${!this.ready()} ?loading=${this.busy} @click=${this.confirm}>${this.confirmLabel}</af-button>`:a`<af-hold-button slot="footer" about=${this.about} ?irreversible=${this.irreversible} ?disabled=${!this.ready()} ?loading=${this.busy} @af-hold=${this.confirm}
              >${this.confirmLabel}</af-hold-button
            >`}
    </af-dialog>`}};e([i({type:Boolean})],t.prototype,"open",void 0);e([i()],t.prototype,"heading",void 0);e([i()],t.prototype,"text",void 0);e([i({attribute:"confirm-label"})],t.prototype,"confirmLabel",void 0);e([i({attribute:"cancel-label"})],t.prototype,"cancelLabel",void 0);e([i()],t.prototype,"typed",void 0);e([i({type:Boolean})],t.prototype,"busy",void 0);e([i({type:Boolean})],t.prototype,"irreversible",void 0);e([i({type:Boolean})],t.prototype,"plain",void 0);e([i()],t.prototype,"about",void 0);e([c()],t.prototype,"entry",void 0);t=e([p("af-confirm")],t);
