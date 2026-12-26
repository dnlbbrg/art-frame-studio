import{A as s,Cn as L,Dn as w,Mn as k,Sn as z,Zt as y,_t as B,kn as i,vt as A,wn as l}from"./roving-BhZb0WTR.js";import{Et as O,gt as W,ht as D,i as F,vt as G}from"./store-DC3FA9-B.js";import{l as _}from"./return-path-xLHNqixb.js";import"./af-chip-DVA1_K4W.js";import"./af-disclosure-O1iA8q1z.js";import"./af-list-item-uqj8wFM1.js";import"./af-thumb-BCzLvsCL.js";import"./af-bottom-nav-BNftLBGg.js";import"./af-tool-group-BslQyHeP.js";import"./af-delivery-progress-x9lT6Vdg.js";import"./af-empty-TJfcP-9F.js";import"./af-notice-DhrPjg2N.js";import"./af-progress-line-BHiZBgCH.js";import"./af-fields-Cg3kvUfk.js";import"./af-filter-register-J0ci8NgF.js";import"./af-frame-bnvx5uxY.js";import{r as M}from"./frame-physical-4bTgmWZ5.js";import"./af-resize-handle-D0_s5cfk.js";import"./af-menu-DvXtNwUN.js";import"./af-page-header-BhCKjJVa.js";import"./af-segmented-6ju87A1Q.js";import"./af-send-button-DHwYTHQF.js";import"./af-segmented-nav-CjZEz3Wu.js";import"./af-skeleton-i3Cq3VnG.js";import"./af-ticket-WTIseYq1.js";import"./frame-unit-tf9Ou2Cv.js";import"./af-choice-panel-BAI0BBE-.js";import"./af-confirm-4g7pHNlj.js";import"./af-hold-button-BgnRtlfu.js";import"./af-checkbox-BHvR9F4n.js";import"./wall-tabs-DDHSrt_e.js";var N=[{id:"rest",label:"Ruhe"},{id:"hover",label:"Hover"},{id:"pressed",label:"Gedr\xFCckt"},{id:"focus",label:"Fokus"},{id:"selected",label:"Gew\xE4hlt"},{id:"disabled",label:"Gesperrt"},{id:"loading",label:"L\xE4dt"}],r=t=>t==="hover"||t==="pressed"||t==="focus"?t:w,m=t=>new Promise(n=>setTimeout(n,t)),$=["Wohnzimmer","Esszimmer","B\xFCro","Flur","Dachboden","Schlafzimmer","K\xFCche"],u=class extends B{constructor(...n){super(...n),this.confirmOpen=false,this.on=false,this.room=$[0],this.panelOpen=false,this.loading=false,this.share=null,this.gone=""}static{this.styles=[A,k`:host{display: block;}section{margin-bottom: var(--af-space-10);}h2{margin: 0 0 var(--af-space-4);font: var(--af-type-title);}p{margin: 0 0 var(--af-space-3);color: var(--af-text-2);font: var(--af-type-meta);}.row{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-3);margin-bottom: var(--af-space-4);}.narrow{max-width: var(--af-measure);}.lines{display: grid;gap: var(--af-space-2);font: var(--af-type-ui);}.lines af-skeleton{--af-skeleton-line: 1lh;margin: 0;}af-filter-register{margin-bottom: var(--af-space-4);}`]}async load(n){this.loading=true,await m(n),this.loading=false}async upload(){for(let n=0;n<=10;n++)this.share=n/10,await m(200);return this.share=null,true}renderHold(){const n=o=>()=>{this.gone=`${o} gel\xF6scht`};return i`<section id="hold">
      <h2>Halten statt Rückfrage</h2>
      <p role="status">${this.gone||"Ein kurzer Tipp l\xF6scht nichts."}</p>
      <div class="row">
        <af-hold-button variant="destructive" @af-hold=${n("Album")}>Album löschen</af-hold-button>
        <af-hold-button variant="destructive" irreversible @af-hold=${n("Foto")}>Endgültig löschen</af-hold-button>
        <af-hold-button variant="destructive-quiet" icon="trash" @af-hold=${n("Wand")}>Wand löschen</af-hold-button>
        <af-hold-button variant="destructive" disabled>Gesperrt</af-hold-button>
      </div>
      <div class="row">
        <af-menu
          label="Aktionen"
          .items=${[{id:"a",label:"Umbenennen",icon:"edit"},{id:"b",label:"L\xF6schen",icon:"trash",destructive:true,hold:"short",hint:"Die Diashow dieser Wand geht mit."}]}
          @af-select=${o=>this.gone=o.detail.id==="b"?"\xDCber das Men\xFC gel\xF6scht":"Umbenannt"}
        >
          <af-button slot="trigger">Menü</af-button>
        </af-menu>
        <af-button @click=${()=>this.confirmOpen=true}>Mit Bild und Frage</af-button>
        <af-confirm
          ?open=${this.confirmOpen}
          heading="Wirklich löschen?"
          text="Das lässt sich nicht rückgängig machen."
          confirm-label="Endgültig löschen"
          irreversible
          @af-cancel=${()=>this.confirmOpen=false}
          @af-confirm=${()=>this.confirmOpen=false}
        ></af-confirm>
      </div>
    </section>`}renderWork(){return i`<section id="work">
      <h2>Buttons, die ihre Arbeit melden</h2>
      <div class="row">
        <af-button variant="primary" loading-label="Speichert …" .action=${()=>m(1500).then(()=>true)}>Speichern</af-button>
        <af-button .action=${()=>m(120).then(()=>true)}>Sofort fertig</af-button>
        <af-button .action=${()=>m(900).then(()=>false)}>Geht schief</af-button>
        <af-button icon="upload" .progress=${this.share} .action=${()=>this.upload()}>Hochladen</af-button>
      </div>
    </section>`}renderWait(){return i`<section id="wait">
      <h2>Platzhalter mit Übergabe</h2>
      <div class="row">
        <af-button size="sm" @click=${()=>{this.load(200)}}>Kurz laden</af-button>
        <af-button size="sm" @click=${()=>{this.load(1200)}}>Lange laden</af-button>
      </div>
      <af-skeleton-gate class="narrow" ?loading=${this.loading}>
        <div slot="skeleton" class="lines"><af-skeleton line></af-skeleton><af-skeleton line></af-skeleton><af-skeleton line></af-skeleton></div>
        <div class="lines"><span>Wohnzimmer</span><span>Esszimmer</span><span>Büro</span></div>
      </af-skeleton-gate>
    </section>`}renderGlide(){return i`<section id="glide">
      <h2>Schalter, Strich und Auswahl</h2>
      <div class="row">
        <af-switch label="Diashow aktiv" ?checked=${this.on} @af-change=${n=>this.on=n.detail}></af-switch>
        <af-button size="sm" @click=${()=>this.on=!this.on}>Von außen umlegen</af-button>
      </div>
      <af-filter-register
        class="narrow"
        label="Raum"
        .options=${$.map(n=>({id:n,label:n}))}
        .value=${this.room}
        @af-change=${n=>this.room=n.detail}
      ></af-filter-register>
      <div class="row">
        <af-button id="field" trailing-icon="chevron-down" expanded=${this.panelOpen?"true":"false"} @click=${()=>this.panelOpen=!this.panelOpen}>${this.room}</af-button>
        <af-choice-panel heading="Raum wählen" ?open=${this.panelOpen} .anchor=${this.field} @af-close=${()=>this.panelOpen=false}>
          ${$.map(n=>i`<af-list-item radio ?selected=${n===this.room} @click=${()=>(this.room=n,this.panelOpen=false)}>${n}</af-list-item>`)}
        </af-choice-panel>
      </div>
    </section>`}render(){return i`${this.renderHold()} ${this.renderWork()} ${this.renderWait()} ${this.renderGlide()}`}};s([l()],u.prototype,"confirmOpen",void 0);s([l()],u.prototype,"on",void 0);s([l()],u.prototype,"room",void 0);s([l()],u.prototype,"panelOpen",void 0);s([l()],u.prototype,"loading",void 0);s([l()],u.prototype,"share",void 0);s([l()],u.prototype,"gone",void 0);s([L("#field")],u.prototype,"field",void 0);u=s([z("af-kit-interactions")],u);var Z=[{name:"Schalter",loads:true,cell:t=>i`<af-switch label="Aktiv" ?checked=${t==="selected"} ?busy=${t==="loading"} data-force=${r(t)} data-force-target="button" ?disabled=${t==="disabled"}></af-switch>`},{name:"Ankreuzfeld",cell:t=>i`<af-checkbox label="Nur vorübergehend" ?checked=${t==="selected"} data-force=${r(t)} data-force-target=".row" ?disabled=${t==="disabled"}></af-checkbox>`}],K="Diashow aktiv",H=[{id:"off",caption:"Aus"},{id:"on",caption:"An",checked:true},{id:"busy-off",caption:"Speichert, aus",busy:true},{id:"busy-on",caption:"Speichert, an",busy:true,checked:true},{id:"error-off",caption:"Nicht gespeichert, aus",error:true},{id:"error-on",caption:"Nicht gespeichert, an",error:true,checked:true},{id:"disabled-off",caption:"Gesperrt, aus",disabled:true},{id:"disabled-on",caption:"Gesperrt, an",disabled:true,checked:true}],q=[{id:"off",caption:"Aus"},{id:"on",caption:"An",checked:true},{id:"disabled-off",caption:"Gesperrt, aus",disabled:true},{id:"disabled-on",caption:"Gesperrt, an",disabled:true,checked:true},{id:"description",caption:"Mit Beschreibung",description:"Danach kehrt der Rahmen zum vorherigen Bild zur\xFCck."}],C=()=>i`<section id="switches">
    <h2>Schalter und Ankreuzfelder</h2>
    <p class="rule">Ein Schalter wirkt sofort und bleibt. Was erst mit dem Absenden gilt, ist ein Ankreuzfeld.</p>
    <div class="cases" data-kind="switch">
      ${H.map(t=>i`<figure data-case=${t.id}>
            <figcaption>${t.caption}</figcaption>
            <af-switch label=${K} ?checked=${t.checked} ?busy=${t.busy} ?error=${t.error} ?disabled=${t.disabled}></af-switch>
          </figure>`)}
      <figure data-case="description">
        <figcaption>Mit Beschreibung</figcaption>
        <af-switch label="Einzeltasten-Kürzel" description="Einzelne Tasten wie R oder 0 lösen sofort etwas aus." checked></af-switch>
      </figure>
      <figure data-case="unlabelled">
        <figcaption>Ohne sichtbaren Namen</figcaption>
        <div class="list-row">
          <span>Esszimmer</span>
          <af-switch checked><span class="sr-only">Diashow Esszimmer aktiv</span></af-switch>
        </div>
      </figure>
    </div>
    <div class="cases" data-kind="checkbox">
      ${q.map(t=>i`<figure data-case=${t.id}>
            <figcaption>${t.caption}</figcaption>
            <af-checkbox label="Nur vorübergehend" description=${t.description??w} ?checked=${t.checked} ?disabled=${t.disabled}></af-checkbox>
          </figure>`)}
    </div>
  </section>`,I=k`.cases{display: grid;gap: var(--af-space-4);margin-bottom: var(--af-space-6);}@media (width >= 640px){.cases{grid-template-columns: 1fr 1fr;column-gap: var(--af-space-6);}}.cases figure{margin: 0;}.cases figcaption{color: var(--af-text-2);font: var(--af-type-meta);}.cases .list-row{display: grid;grid-template-columns: minmax(0, 1fr) auto;align-items: center;column-gap: var(--af-space-4);}`,S=t=>({image_url:t.current_url,thumb_url:t.current_url,avg_color:t.avg_color,edge_light:false,focal:[.5,.5]}),b=[{id:"bl",name:"B\xFCro links",orientation:"portrait"}],P=[...b,{id:"sofa",name:"Sofa",orientation:"landscape"}],E=[1,2].flatMap(t=>D[t].flatMap(n=>W(t).map(o=>[t,n,o]))),x=O(300,E.map(([t,n,o])=>({gen:t,size:n,color:o,orientation:"landscape",sizeAssumed:false}))),c=class extends B{constructor(...n){super(...n),this.store=new F(this),this.seg="a",this.days=["Mo"],this.tab="a",this.choice="b",this.place="p2",this.why=false,this.slider=40,this.reg="all",this.on=true,this.level=40}static{this.styles=[A,I,k`:host{display: block;padding-top: var(--af-space-4);scroll-padding-top: var(--af-space-12);}section{margin-bottom: var(--af-space-10);}h2{margin: 0 0 var(--af-space-4);font: var(--af-type-title);}.rule{max-width: var(--af-measure);margin: 0 0 var(--af-space-4);color: var(--af-text-2);font: var(--af-type-meta);}.row{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-4);margin-bottom: var(--af-space-4);}.wall{--u: calc(var(--af-space-1) + var(--af-space-0));display: flex;flex-wrap: wrap;gap: var(--af-space-8) calc(5 * var(--u));padding: var(--af-space-8) var(--af-space-6);background: var(--af-surface-wall);}.cap{margin: var(--af-space-4) 0 var(--af-space-2);color: var(--af-text-2);font: var(--af-type-meta);}.narrow{max-width: var(--af-popover-max);}.choices{display: grid;grid-template-columns: repeat(3, var(--af-thumb-lg));gap: var(--af-space-3);}.on-inverse{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-2);padding: var(--af-space-2) var(--af-space-3);background: var(--af-surface-inverse);color: var(--af-text-on-inverse);}.grab-box{position: relative;width: var(--af-thumb-lg);height: var(--af-thumb-lg);margin: var(--af-space-3);background: var(--af-surface-sunken);}.states{display: grid;gap: var(--af-space-6);}.states h3{margin: 0 0 var(--af-space-2);font: var(--af-type-ui-strong);}.states .cells{display: flex;flex-wrap: wrap;gap: var(--af-space-4) var(--af-space-5);}.states figure{display: grid;align-content: start;justify-items: start;gap: var(--af-space-2);min-width: var(--af-thumb-lg);margin: 0;}.states figcaption{color: var(--af-text-3);font: var(--af-type-meta);}.states .none{color: var(--af-text-3);font: var(--af-type-meta);}.states .unit{--u: calc(var(--af-space-0) * 2.5);padding: var(--af-space-4);background: var(--af-surface-wall);}.states .nav{height: var(--af-space-10);}.states .tabs{width: var(--af-popover-min);height: var(--af-space-10);}.states .bottom{width: min(var(--af-side-sheet), 100vw - var(--af-space-8));}.states .slider{width: var(--af-tile-min);}.real{display: flex;flex-wrap: wrap;align-items: flex-end;gap: var(--af-space-6);padding: var(--af-space-6);background: var(--af-surface-wall);}.real figure{margin: 0;}.thumb{width: var(--af-thumb-lg);}.states .framed{width: calc(var(--af-frame-mini) + var(--af-space-12));padding: var(--af-space-4);background: var(--af-surface-wall);}`]}render(){const n=this.store.value,o=n.state.frames,d=o.find(a=>a.current_url),f=d&&S(d);return i`<af-page-header heading="Kit" fact="Alle Bausteine in allen Zuständen"></af-page-header>
      <section>
        <h2>Buttons</h2>
        <p class="rule">
          Eine Höhe je Kontext: 36 px am Desktop, 44 px schmal, sm 28 px nur in Zeilen. Fünf Stufen, pro Fläche höchstens eine gefüllte (Primär oder Senden). Löschen als gefüllte Stufe gibt es nur in
          einer Bestätigung.
        </p>
        <div class="row">
          <af-send-button .targets=${b}></af-send-button>
          <af-send-button .targets=${P}></af-send-button>
          <af-send-button .targets=${b} busy></af-send-button>
          <af-send-button .targets=${b} disabled disabled-reason="Erst ein Bild wählen"></af-send-button>
        </div>
        <div class="row">
          <af-button variant="primary">Bild wählen</af-button>
          <af-button variant="secondary">Hochladen</af-button>
          <af-button variant="quiet" icon="save">Speichern</af-button>
          <af-button variant="destructive">Endgültig löschen</af-button>
          <af-button variant="destructive-quiet" icon="trash">Papierkorb leeren</af-button>
        </div>
        <div class="row">
          <af-button variant="primary" loading loading-label="Speichert …">Speichern</af-button>
          <af-button disabled disabled-reason="Erst ein Bild wählen">Senden</af-button>
          <af-button size="sm">In der Zeile</af-button>
          <af-icon-button icon="settings" label="Einstellungen"></af-icon-button>
          <af-icon-button icon="edit" toggle pressed label="Bearbeiten"></af-icon-button>
          <af-spinner></af-spinner>
        </div>
        <div class="row">
          <af-tool-group label="Werkzeuge">
            <af-icon-button icon="edit" label="Bearbeiten"></af-icon-button>
            <af-icon-button icon="fullscreen" label="Vollbild"></af-icon-button>
            <af-icon-button icon="more" label="Mehr"></af-icon-button>
          </af-tool-group>
          <af-tool-group label="Verlauf">
            <af-icon-button icon="undo" label="Rückgängig"></af-icon-button>
            <af-icon-button icon="redo" label="Wiederholen"></af-icon-button>
          </af-tool-group>
          <af-tool-group label="Zeitraum">
            <af-icon-button icon="previous" label="Vorheriger Tag"></af-icon-button>
            <af-icon-button icon="next" label="Nächster Tag"></af-icon-button>
            <af-button variant="quiet">Heute</af-button>
          </af-tool-group>
        </div>
      </section>
      ${this.renderStates()}
      <section>
        <h2>Felder</h2>
        <div class="row narrow">
          <af-field label="Name" placeholder="Wohnzimmer"></af-field>
          <af-field label="Fehler" error helper="Pflichtfeld" value="x"></af-field>
          <af-field variant="search" label="Suchen" placeholder="Suchen"></af-field>
          <af-switch label="Aktiv" .checked=${this.on} @af-change=${a=>this.on=a.detail}></af-switch>
          <af-slider label="Helligkeit" .value=${this.level} default-value="50" .format=${a=>`${a} %`} @af-input=${a=>this.level=a.detail}></af-slider>
        </div>
        <div class="row narrow">
          <af-segmented
            label="Modus"
            .options=${[{id:"a",label:"Kachel"},{id:"b",label:"Liste"}]}
            .value=${this.seg}
            @af-change=${a=>this.seg=a.detail}
          ></af-segmented>
        </div>
        <af-filter-register
          label="Zeigen"
          .options=${[{id:"all",label:"Alle",count:24},{id:"fav",label:"Favoriten",count:3},{id:"new",label:"Neu"}]}
          .value=${this.reg}
          @af-change=${a=>this.reg=a.detail}
        ></af-filter-register>
      </section>
      <af-kit-interactions></af-kit-interactions>
      <section>
        <h2>Zeilen, Marken, Bildkacheln</h2>
        <div class="narrow">
          <af-list-item selected>
            <af-icon slot="leading" name="frames"></af-icon>Wohnzimmer<span slot="meta">Gewählt: die rote Linie am Rand</span>
            <af-chip slot="trailing" tone="success" mark>Bereit</af-chip>
          </af-list-item>
          <af-list-item><af-icon slot="leading" name="library"></af-icon>Bibliothek<span slot="meta">Eine Zeile als Knopf</span></af-list-item>
          <af-list-item checkable checked>Ein Haken am Rand</af-list-item>
          <af-list-item expandable
            ><span slot="meta">Mit Detail</span>Aufklappbar
            <div slot="detail">Das Detail erscheint unter der Zeile.</div></af-list-item
          >
          <af-list-item static>Nur Information<span slot="trailing">42</span></af-list-item>
          <af-list-item disabled>Gesperrt</af-list-item>
        </div>
        <div class="row">
          <af-chip>Neutral</af-chip>
          <af-chip tone="success" mark>Bereit</af-chip>
          <af-chip tone="sending" mark>Sendet</af-chip>
          <af-chip tone="warning" mark>Akku niedrig</af-chip>
          <af-chip tone="danger" icon="alert">Fehler</af-chip>
          <af-chip icon="lock">Gesperrt</af-chip>
        </div>
        <div class="row">
          ${f?i`<af-thumb class="thumb" .image=${f} label="Bild" ratio="3/4" selectable selecting>
                  <af-chip slot="overlay" on-image icon="lock">Gesperrt</af-chip>
                </af-thumb>`:w}
          <af-button variant="link">Mehr anzeigen</af-button>
          <af-banner variant="inline" tone="neutral" icon="info" open text="Ein Hinweis im Fluss der Seite."></af-banner>
        </div>
        <div class="row narrow">
          <af-segmented
            variant="cards"
            label="Ziel"
            .options=${[{id:"a",label:"Rahmen",icon:"frames",meta:"Direkt senden"},{id:"b",label:"Ort",icon:"library",meta:"Alle Rahmen dort"}]}
            .value=${this.seg}
            @af-change=${a=>this.seg=a.detail}
          ></af-segmented>
          <af-segmented
            multiple
            label="Tage"
            .options=${["Mo","Di","Mi","Do","Fr"].map(a=>({id:a,label:a}))}
            .values=${this.days}
            @af-change=${a=>this.days=a.detail}
          ></af-segmented>
          <af-segmented-nav
            mode="tabs"
            label="Orte"
            .items=${[{id:"a",label:"B\xFCro",href:"",count:3},{id:"b",label:"Flur",href:"",count:2}]}
            .value=${this.tab}
            @af-change=${a=>this.tab=a.detail}
          ></af-segmented-nav>
          <af-field variant="inline" value="Name direkt ändern" accessible-name="Name"></af-field>
          <af-field variant="value" chars="2" type="number" stepper min="0" max="60" step="5" unit="min" value="15" label="Pause"></af-field>
          <af-field variant="value" chars="3" type="decimal" unit="%" value="100" menu menu-label="Zoomstufen" label="Zoom"></af-field>
          <af-switch label="Mit Beschreibung" description="Eine zweite Zeile unter dem Namen"></af-switch>
          <af-disclosure variant="row" heading="Zeile mit Meta"><span slot="meta">3 Bilder</span>Inhalt</af-disclosure>
          <af-disclosure variant="inline" heading="Warum?">Weil es so ist.</af-disclosure>
        </div>
      </section>
      ${C()}
      <section>
        <h2>Wahl, Orte, Griffe</h2>
        <p class="rule">
          Eine Kachel (af-thumb) für jede Wahl aus Bildern oder Rahmen: radio in einer Gruppe, gedrückt als Schalter, bare um fremden Inhalt. Die Pfeiltasten wählen, ein Tabstopp je Gruppe.
        </p>
        <div class="choices" role="radiogroup" aria-label="Wand">
          ${["a","b","c"].map(a=>i`<af-thumb radio ratio="3/4" label=${`Wand ${a}`} ?selected=${this.choice===a} @click=${()=>this.choice=a}>
                ${f?i`<af-image slot="media" thumb=${f.thumb_url} avg-color=${f.avg_color??""} alt=""></af-image>`:i`<af-icon slot="media" name="frames"></af-icon>`}
                <span slot="caption">Wand ${a}</span><span slot="meta">Bereit</span>
              </af-thumb>`)}
        </div>
        <div class="row">
          <af-thumb pressed ?selected=${this.why} label="Gedrückt" ratio="1" @click=${()=>this.why=!this.why}
            ><af-icon slot="media" name="frames"></af-icon><span slot="caption">Als Schalter</span></af-thumb
          >
          <af-thumb pressed bare label="Nur die Fläche" @click=${()=>this.why=!this.why}><af-chip slot="media">Bare</af-chip></af-thumb>
          <af-thumb disabled ratio="1" label="Gesperrt"><af-icon slot="media" name="library"></af-icon><span slot="caption">Gesperrt</span></af-thumb>
        </div>
        <div class="narrow" role="radiogroup" aria-label="Ziel">
          <af-list-item radio ?selected=${this.choice==="a"} @af-activate=${()=>this.choice="a"}>Büro<span slot="meta">2 Rahmen</span></af-list-item>
          <af-list-item radio ?selected=${this.choice==="b"} @af-activate=${()=>this.choice="b"}>Flur<span slot="meta">1 Rahmen</span></af-list-item>
          <af-list-item radio ?selected=${this.choice==="c"} @af-activate=${()=>this.choice="c"}>Wohnzimmer<span slot="meta">3 Rahmen</span></af-list-item>
        </div>
        <div class="narrow">
          <af-segmented-nav
            mode="tabs"
            label="Orte"
            .items=${["B\xFCro","Flur","Wohnzimmer","Schlafzimmer","K\xFCche","G\xE4stezimmer","Keller"].map((a,p)=>({id:`p${p}`,label:a,href:"",count:p+1}))}
            .value=${this.place}
            @af-change=${a=>this.place=a.detail}
          >
            <af-button variant="quiet" size="sm" icon="plus">Ort</af-button>
          </af-segmented-nav>
        </div>
        <div>
          <af-segmented-nav
            mode="steps"
            label="Kapitel"
            done-label="erledigt"
            .items=${[{id:"a",label:"Rahmen",href:"",done:true},{id:"b",label:"Wand",href:""},{id:"c",label:"Bild",href:""},{id:"d",label:"Diashow",href:""}]}
            .value=${"b"}
          ></af-segmented-nav>
        </div>
        <div class="row">
          <div class="grab-box">
            <af-resize-handle corner="nw" pointer-only label="Ecke oben links"></af-resize-handle>
            <af-resize-handle corner="se" label="Ecke unten rechts"></af-resize-handle>
          </div>
          <af-resize-handle value=${this.slider} min="0" max="100" step="5" label="Breite" @af-change=${a=>this.slider=a.detail}></af-resize-handle>
          <af-resize-handle expandable ?expanded=${this.why} label="Info" @click=${()=>this.why=!this.why}></af-resize-handle>
        </div>
        <div class="row">
          <af-button variant="link" expanded=${String(this.why)} @click=${()=>this.why=!this.why}>Warum?</af-button>
          <af-field variant="value" chars="4" type="decimal" stepper min="1" max="24" step="0.5" unit="Std." value="1.5" label="Takt"></af-field>
        </div>
        <div class="narrow">
          <af-bottom-nav
            mode="actions"
            label="Auswahl"
            .items=${[{id:"send",label:"Senden",href:"",icon:"send",tone:"send"},{id:"album",label:"Zum Album",href:"",icon:"album"},{id:"trash",label:"Papierkorb",href:"",icon:"trash",tone:"destructive",disabled:true}]}
          ></af-bottom-nav>
        </div>
        <div class="on-inverse">
          <af-button inverse variant="quiet">Abbrechen</af-button>
          <af-button inverse variant="destructive-quiet" icon="trash">Löschen</af-button>
          <af-button inverse variant="primary" icon="album">Zum Album</af-button>
        </div>
      </section>
      <section>
        <h2>Banner und leere Zustände</h2>
        <af-banner open tone="yellow" text="Beispielhinweis"></af-banner>
        <af-empty headline="Nichts da" text="Hier erscheint, was du anlegst."></af-empty>
        <af-empty headline="Noch keine Bilder" text="Lade Bilder hoch oder hole sie aus den Medien."><af-icon slot="art" name="library"></af-icon></af-empty>
        <p class="cap">Leerer Zustand: Seite mit Objekt, Ursachen und Folgeaktion</p>
        <af-empty
          headline="Kein Rahmen gefunden"
          lead="In deinem Konto ist noch kein Rahmen."
          text="Prüfe in der SwitchBot-App, ob der Rahmen eingerichtet ist."
          .causes=${["Der Rahmen ist nicht eingerichtet.","Die Cloud ist ausgeschaltet."]}
          hint="Danach kannst du erneut suchen."
        >
          <af-frame slot="object" state="empty" .scale=${x}></af-frame>
          <af-button variant="primary">Erneut suchen</af-button>
          <af-button slot="after" variant="quiet">Hilfe öffnen</af-button>
        </af-empty>
        <p class="cap">Leerer Zustand: Abschnitt</p>
        <af-empty tier="section" headline="Noch kein Verlauf"><af-button variant="quiet">Aktualisieren</af-button></af-empty>
        <p class="cap">Hinweis (notice) in vier Tönen und als Ablehnung</p>
        <af-notice tone="danger" rule text="Die Datei ist zu groß." detail="Höchstens 20 MB."><af-button variant="quiet">Andere wählen</af-button></af-notice>
        <af-notice tone="warning" text="Der Rahmen ist gerade offline."></af-notice>
        <af-notice tone="neutral" text="Es gibt nichts zu tun." detail="Alles ist aktuell."></af-notice>
        <af-notice tone="ok" text="Gespeichert."></af-notice>
        <p class="cap">Ladezustand mit Linie</p>
        <af-progress-line text="Rahmen werden geladen"></af-progress-line>
        <p class="cap">Platzhalter beim Laden</p>
        <af-skeleton style="--af-skeleton-w:var(--af-popover-min);--af-skeleton-h:var(--af-icon-size)"></af-skeleton>
      </section>
      <section>
        <h2>Rahmen</h2>
        <div class="wall">${o.map(a=>i`<af-frame-unit device-id=${a.info.device_id}></af-frame-unit>`)}</div>
      </section>
      <section>
        <h2>Echte Rahmen, ein Maßstab</h2>
        <div class="real">
          ${E.map(([a,p,e])=>i`<figure>
                <af-frame
                  gen=${a}
                  size=${p}
                  color=${e}
                  orientation="landscape"
                  .scale=${x}
                  src=${d?.current_url??""}
                  avg-color=${d?.avg_color??""}
                  alt=""
                  .sweep=${false}
                ></af-frame>
                <figcaption class="cap">Gen ${a}, ${M(p)}, ${y(`frames.color.${e}`)}</figcaption>
              </figure>`)}
        </div>
      </section>
      <section>
        <h2>Lieferphasen</h2>
        ${n.state.deliveries.map(a=>i`<af-delivery-progress .delivery=${a} style="margin-bottom:var(--af-space-3)"></af-delivery-progress>`)}
      </section>`}renderStates(){const n=this.store.value.state,o=n.frames[0]?.info.device_id??"",d=n.frames.find(e=>e.current_url),f=d&&G(d.info),a=(e,h,g,R="")=>v=>v==="selected"?null:i`<af-button
              variant=${e}
              icon=${R}
              data-force=${r(v)}
              data-force-target="button"
              ?disabled=${v==="disabled"}
              ?loading=${v==="loading"}
              loading-label=${g}
              disabled-reason="Erst ein Bild wählen"
              >${h}</af-button
            >`,p=[{name:"Prim\xE4r",loads:true,cell:a("primary","Bild w\xE4hlen","W\xE4hlt \u2026")},{name:"Sekund\xE4r",loads:true,cell:a("secondary","Hochladen","L\xE4dt hoch \u2026")},{name:"Leise",loads:true,cell:a("quiet","Speichern","Speichert \u2026","save")},{name:"L\xF6schen",loads:true,cell:a("destructive","Endg\xFCltig l\xF6schen","L\xF6scht \u2026")},{name:"L\xF6schen leise",loads:true,cell:a("destructive-quiet","Papierkorb leeren","Leert \u2026","trash")},{name:"Senden",loads:true,cell:e=>e==="selected"?null:i`<af-send-button
                .targets=${b}
                data-force=${r(e)}
                data-force-target="button"
                ?disabled=${e==="disabled"}
                ?busy=${e==="loading"}
                disabled-reason="Erst ein Bild wählen"
              ></af-send-button>`},{name:"Symbol",cell:e=>i`<af-icon-button icon="edit" label="Bearbeiten" toggle ?pressed=${e==="selected"} data-force=${r(e)} data-force-target="button" ?disabled=${e==="disabled"}></af-icon-button>`},{name:"Seite",cell:e=>e==="disabled"?null:i`<af-icon-button icon="settings" label="Einstellungen" ?current=${e==="selected"} data-force=${r(e)} data-force-target="button"></af-icon-button>`},...Z,{name:"Segmente",cell:e=>e==="disabled"?null:i`<af-segmented
                label="Modus"
                .options=${[{id:"a",label:"Kachel"},{id:"b",label:"Liste"}]}
                value=${e==="selected"?"b":"a"}
                data-force=${r(e)}
                data-force-target="button:nth-of-type(2)"
              ></af-segmented>`},{name:"Register",cell:e=>e==="disabled"?null:i`<af-filter-register
                label="Zeigen"
                .options=${[{id:"all",label:"Alle"},{id:"fav",label:"Favoriten"}]}
                value=${e==="selected"?"fav":"all"}
                data-force=${r(e)}
                data-force-target="button:nth-of-type(2)"
              ></af-filter-register>`},{name:"Navigation",cell:e=>e==="disabled"?null:i`<af-segmented-nav
                class="nav"
                label="Bereiche"
                .items=${[{id:"a",label:"Wand",href:"#a"},{id:"b",label:"Rahmen",href:"#b"}]}
                current=${e==="selected"?"b":"a"}
                data-force=${r(e)}
                data-force-target="a:nth-of-type(2)"
              ></af-segmented-nav>`},{name:"Orte",cell:e=>e==="disabled"?null:i`<af-wall-tabs
                class="tabs"
                label="Orte"
                .tabs=${[{id:"a",label:"B\xFCro",count:3},{id:"b",label:"Flur",count:2}]}
                value=${e==="selected"?"b":"a"}
                data-force=${r(e)}
                data-force-target=".tab:nth-of-type(2)"
              ></af-wall-tabs>`},{name:"Leiste unten",cell:e=>e==="disabled"?null:i`<af-bottom-nav
                class="bottom"
                label="Bereiche"
                .items=${_.map(h=>({id:h.id,icon:h.icon,label:y(h.labelKey),href:`#${h.id}`}))}
                current=${e==="selected"?"frames":"wall"}
                data-force=${r(e)}
                data-force-target="a:nth-of-type(2)"
              ></af-bottom-nav>`},{name:"Regler",cell:e=>e==="selected"?null:i`<af-slider class="slider" label="Rand" value="40" data-force=${r(e)} data-force-target="input" ?disabled=${e==="disabled"}></af-slider>`},{name:"Feld",cell:e=>e==="selected"||e==="pressed"?null:i`<af-field label="Name" placeholder="Wohnzimmer" data-force=${r(e)} data-force-target=".box" ?disabled=${e==="disabled"}></af-field>`},{name:"Bild",cell:e=>e==="disabled"||!d?null:i`<af-thumb .image=${S(d)} label="Bild" selectable ratio="3/4" ?selected=${e==="selected"} data-lab-force=${r(e)}></af-thumb>`},{name:"Rahmen allein",cell:e=>e==="hover"||e==="pressed"||e==="disabled"||!d||!f?null:i`<div class="framed">
                <af-frame
                  gen=${f.gen}
                  size=${f.size}
                  color=${f.color}
                  orientation=${f.orientation}
                  interactive
                  ?selected=${e==="selected"}
                  src=${d.current_url??""}
                  avg-color=${d.avg_color??""}
                  alt=""
                  data-force=${r(e)}
                  data-force-target=".frame"
                ></af-frame>
              </div>`},{name:"Rahmen",cell:e=>e==="selected"||e==="disabled"||!o?null:i`<div class="unit">
                <af-frame-unit device-id=${o} data-force=${r(e)} data-force-target=${e==="focus"?".hang":".unit"}></af-frame-unit>
              </div>`}];return i`<section id="states">
      <h2>Zustände</h2>
      <p class="rule">
        Ein System für alle Bedienelemente: nichts wird hinter ein Element gemalt. Hover und Gedrückt ändern Schrift, Rand oder Markierung, ein Ring zeigt den Fokus, Tinte oder Rot mit Fettschrift und
        gefülltem Symbol zeigt Gewählt. Am Bild bleiben Auswahl und Fokus neutral. Gesperrte Knöpfe sind grau und gedimmt, ladende behalten ihre Farbe und zeigen den Kreisel. Übergänge 120 ms, nur
        Deckkraft, Bewegung und Farbe, ohne Layoutsprung.
      </p>
      <div class="states">
        ${p.map(e=>i`<div>
              <h3>${e.name}</h3>
              <div class="cells">
                ${N.map(h=>{const g=h.id==="loading"&&!e.loads?null:e.cell(h.id);return i`<figure>
                    <figcaption>${h.label}</figcaption>
                    ${g??i`<span class="none">entfällt</span>`}
                  </figure>`})}
              </div>
            </div>`)}
      </div>
    </section>`}};s([l()],c.prototype,"seg",void 0);s([l()],c.prototype,"days",void 0);s([l()],c.prototype,"tab",void 0);s([l()],c.prototype,"choice",void 0);s([l()],c.prototype,"place",void 0);s([l()],c.prototype,"why",void 0);s([l()],c.prototype,"slider",void 0);s([l()],c.prototype,"reg",void 0);s([l()],c.prototype,"on",void 0);s([l()],c.prototype,"level",void 0);c=s([z("af-kit-view")],c);export{c as AfKitView};
