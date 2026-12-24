import{o as ne}from"./wall-stage-q_GBqgmt.js";import{a as le,c as de,n as ie,s as ce}from"./delivery-BhP8SZFB.js";import{A as d,Cn as B,Dn as f,Ft as K,Gt as R,Mn as O,O as he,Qt as I,Rt as Z,Sn as j,T as me,Tn as P,Ut as fe,Vt as re,Wt as E,X as C,Z as W,Zt as a,_t as q,at as pe,fn as ue,kn as r,st as L,vt as V,wn as v,yn as ge,yt as _}from"./roving-BhZb0WTR.js";import{c as be,o as J}from"./return-path-xLHNqixb.js";import{$ as ve,A as X,C as we,Ct as ye,D as $e,Dt as H,E as ke,J as Q,M as xe,N as Ae,O as Ee,Ot as Te,P as Pe,S as _e,St as Y,T as Se,Tt as De,X as ee,_ as ze,at as Fe,b as M,d as Be,f as $,g as Ne,h as Ie,i as oe,j as Re,m as Oe,nt as He,o as Ce,p as We,s as F,st as D,tt as Le,v as Me,w as Ue,wt as U,x as Ge,yt as je}from"./store-gaRpRXnZ.js";import{s as G}from"./drag-landing-B51sKvYI.js";import{X as qe,Z as Ve,h as Ye,i as Ke,x as Ze}from"./logic-AeS3WCES.js";import{r as Je,t as Xe}from"./ui-BDJwmwyF.js";import{a as Qe}from"./logic-D49CWRpS.js";import{i as ae,l as te,n as ea}from"./model-WQ8vFBpo.js";import"./af-empty-TJfcP-9F.js";import"./af-fields-Cg3kvUfk.js";import"./af-frame-Dgw3QaDN.js";import"./af-list-item-uqj8wFM1.js";import"./af-notice-DhrPjg2N.js";import"./af-segmented-6ju87A1Q.js";import"./af-segmented-nav-CjZEz3Wu.js";import"./af-skeleton-i3Cq3VnG.js";import"./af-thumb-BCzLvsCL.js";import{r as aa}from"./strings-CelC4Z9x.js";import"./budget-meter-nfvE41dZ.js";import"./strings-Cnhuc6Xl.js";import{r as ta}from"./frame-physical-ErX6f305.js";import{t as sa}from"./af-delivery-progress-ZAu4UX3u.js";var ia=200;async function ra(b,e){const t={view:"all"};let s=await b.loadLibrary(t,false,24);for(;!s.done&&!s.error;)s=await b.loadLibrary(t,true,ia);if(s.error)throw new Be(s.error);return b.actions.createAlbum(e,s.images.filter(i=>!i.trashed_at).map(i=>i.id))}var oa={"ob.later":["Sp\xE4ter","Later"],"ob.laterHint":["Alles, was die Einrichtung abfragt, richtest du sp\xE4ter unter Rahmen, Wand und Diashows ein.","Everything the setup asks for can be set up later under Frames, Wall and Slideshows."],"ob.chapters":["Kapitel der Einrichtung","Setup chapters"],"ob.chapter.frames":["Rahmen","Frames"],"ob.chapter.walls":["W\xE4nde","Walls"],"ob.chapter.image":["Erstes Bild","First image"],"ob.chapter.automation":["Automatik","Automation"],"ob.stepOf":["Schritt {n} von {total}","Step {n} of {total}"],"ob.done":["erledigt","done"],"ob.back":["Zur\xFCck","Back"],"ob.setup":["Einrichtung","Setup"],"ob.nextPlain":["Weiter","Next"],"ob.next":["Weiter: {chapter}","Next: {chapter}"],"ob.finish":["Einrichtung abschlie\xDFen","Finish setup"],"ob.skip":["\xDCberspringen","Skip"],"ob.help":["Anleitung zu diesem Schritt","Guide to this step"],"ob.saved":[I("de","term.saved"),I("en","term.saved")],"ob.saving":[I("de","term.saving"),I("en","term.saving")],"ob.saveFailed":["Nicht gespeichert: {reason}","Not saved: {reason}"],"ob.frames.title.one":["Dein Rahmen ist da","Your frame is here"],"ob.frames.title.other":["Deine {n} Rahmen sind da","Your {n} frames are here"],"ob.frames.lead":["Pr\xFCf bei jedem Rahmen Name, Aufh\xE4ngung und Gr\xF6\xDFe, dann stimmt die Vorschau.","Check name, mounting and size of each frame so the preview is right."],"ob.frames.rooms.one":["1 Raum","1 room"],"ob.frames.rooms.other":["{n} R\xE4ume","{n} rooms"],"ob.frames.floors.one":["1 Etage","1 floor"],"ob.frames.floors.other":["{n} Etagen","{n} floors"],"ob.frames.factRooms":["{rooms} aus Home Assistant \xFCbernommen.","{rooms} taken from Home Assistant."],"ob.frames.factFloors":["{rooms} auf {floors} aus Home Assistant \xFCbernommen.","{rooms} on {floors} taken from Home Assistant."],"ob.frames.noAreas":["In Home Assistant sind noch keine Bereiche zugeordnet. Die Rahmen stehen erst einmal ohne Raum da. Das kannst du jederzeit nachholen.","No areas are assigned in Home Assistant yet, so the frames start without a room. You can assign them any time."],"ob.frames.noFloor":["Ohne Etage","No floor"],"ob.frames.noRoom":["Ohne Raum","No room"],"ob.frames.name":["Name","Name"],"ob.frames.nameHelper":["Zum Beispiel \u201EFlur\u201C oder \u201E\xDCber dem Sofa\u201C.","For example \u201CHallway\u201D or \u201CAbove the sofa\u201D."],"ob.frames.portrait":["Hochformat","Portrait"],"ob.frames.landscape":["Querformat","Landscape"],"ob.frames.hang":["Wie er h\xE4ngt","How it hangs"],"ob.frames.upsideDown":["Kopf\xFCber montiert","Mounted upside down"],"ob.frames.sizeHelper":["Voreingestellt sind 13,3\xA0Zoll.","It starts at 13.3\xA0inches."],"ob.frames.notes":["Die Gr\xF6\xDFe meldet SwitchBot nicht, pr\xFCf sie bei jedem Rahmen. Kopf\xFCber montiert stellst du ein, wenn der Rahmen verkehrt herum h\xE4ngt, etwa weil das Kabel so besser liegt. Damit stimmt die Vorschau hier. Die Bilder selbst dreht der Rahmen nach seiner Einstellung in der SwitchBot-App.","SwitchBot does not report the size, so check it for every frame. Turn on mounted upside down when the frame hangs the other way up, for example so the cable sits better. This keeps the preview here right. The frame turns the images themselves by its setting in the SwitchBot app."],"ob.frames.gen1":["AI Art Frame, 1. Generation","AI Art Frame, 1st generation"],"ob.frames.gen2":["AI Art Frame, 2. Generation","AI Art Frame, 2nd generation"],"ob.frames.offlineHint":["Der Rahmen meldet sich gerade nicht. Name und Ausrichtung kannst du trotzdem schon festlegen.","The frame is not checking in right now. You can still set its name and how it hangs."],"ob.frames.battery":["Akku {percent}","Battery {percent}"],"ob.frames.empty":["Noch ohne Bild","No picture yet"],"ob.frames.next":["Weiter zur Wand","Continue to the wall"],"ob.laterSetup":["Sp\xE4ter einrichten","Set up later"],"ob.frames.none.text":["Dein SwitchBot-Konto meldet gerade keinen Rahmen.","Your SwitchBot account reports no frame right now."],"ob.frames.none.lead":["Pr\xFCfe in der SwitchBot-App:","Check in the SwitchBot app:"],"ob.frames.none.cause1":["Der Rahmen ist dort hinzugef\xFCgt.","The frame is added there."],"ob.frames.none.cause2":["Sein Cloud-Dienst ist in den Einstellungen des Rahmens an.","Its cloud service is on in the frame's settings."],"ob.frames.none.cause3":["Er geh\xF6rt zu dem Konto, das du hier verbunden hast.","It belongs to the account you connected here."],"ob.frames.none.retry":["Erneut suchen","Search again"],"ob.frames.none.searching":["Sucht \u2026","Searching \u2026"],"ob.frames.none.stillNone.title":["Immer noch kein Rahmen","Still no frame"],"ob.frames.none.stillNone.text":["Die Suche um {time} fand wieder keinen. Pr\xFCfe in der SwitchBot-App die drei Punkte und suche dann noch einmal:","The search at {time} found none again. Check the three points in the SwitchBot app, then search again:"],"ob.frames.none.integration":["Integration \xF6ffnen","Open the integration"],"ob.walls.title":["Deine W\xE4nde","Your walls"],"ob.walls.lead":["Eine Wand ist ein Foto von dem Ort, an dem deine Rahmen h\xE4ngen. So siehst du auf einen Blick, was gerade wo gezeigt wird. Ziehe die Rahmen an ihren Platz.","A wall is a photo of the place where your frames hang. That way you see at a glance what shows where. Drag the frames into place."],"ob.walls.place":["Wand","Wall"],"ob.walls.name":["Name der Wand","Name of the wall"],"ob.walls.nameTaken":["Diesen Namen hat schon eine andere Wand.","Another wall already has this name."],"ob.walls.background":["Hintergrund","Background"],"ob.walls.ownPhoto":["Eigenes Foto","Own photo"],"ob.walls.ownPhotoName":["Foto: {place}","Photo: {place}"],"ob.walls.ownPhotoHint":["Hierher ziehen oder w\xE4hlen","Drop here or choose"],"ob.walls.ownPhotoHelper":["Am besten ein Foto quer und gerade von vorn, damit die Rahmen gut sitzen.","Best a straight-on photo in landscape, so the frames sit well."],"ob.walls.ownPhotoHintTouch":["Foto w\xE4hlen","Choose a photo"],"ob.walls.ownPhotoDrop":["Loslassen zum Hochladen","Release to upload"],"ob.walls.ownPhotoUploading":["L\xE4dt hoch \u2026 {percent}","Uploading \u2026 {percent}"],"ob.walls.ownPhotoType":["Das ist kein Foto, das wir lesen k\xF6nnen. Nimm ein JPEG, PNG, WebP oder HEIC (in Safari).","That is not a photo we can read. Use a JPEG, PNG, WebP or HEIC (in Safari)."],"ob.walls.ownPhotoSize":["Das Foto ist auch verkleinert gr\xF6\xDFer als 40 MB.","The photo is larger than 40 MB even when scaled down."],"ob.walls.ownPhotoUnreadable":["Das Foto lie\xDF sich nicht lesen","The photo could not be read"],"ob.walls.ownPhotoUnreadableDetail":["JPEG und PNG bis 80\xA0Megapixel","JPEG and PNG up to 80\xA0megapixels"],"ob.walls.ownPhotoAgain":["Anderes Foto w\xE4hlen","Choose another photo"],"ob.walls.ownPhotoNetwork":["Die Verbindung brach beim Hochladen ab. Versuch es noch einmal.","The connection dropped during the upload. Try again."],"ob.walls.ownPhotoFailed":["Das Foto lie\xDF sich nicht hochladen ({reason}). Versuch es noch einmal.","The photo could not be uploaded ({reason}). Try again."],"ob.walls.frames":["Rahmen an dieser Wand","Frames on this wall"],"ob.walls.framesHelper":["Ein Rahmen darf auch an mehreren W\xE4nden h\xE4ngen.","A frame can hang on more than one wall."],"ob.walls.overview":["Die \xDCbersicht zeigt immer alle deine Rahmen. F\xFCr einen Raum legst du eine weitere Wand an.","The overview always shows all your frames. For a room, add another wall."],"ob.walls.add":["Weitere Wand","Another wall"],"ob.walls.create":["Wand anlegen","Create wall"],"ob.walls.defaultName":["Wohnzimmer","Living room"],"ob.walls.newName":["Wand {n}","Wall {n}"],"ob.walls.none.title":["Noch keine Wand","No wall yet"],"ob.walls.none.text.one":["W\xE4hle eine Wand, die deiner \xE4hnelt, oder fotografiere deine eigene. Dein Rahmen h\xE4ngt danach schon daran, du schiebst ihn nur noch an seinen Platz.","Pick a wall that looks like yours or take a photo of your own. Your frame will already hang on it, you only move it to its spot."],"ob.walls.none.text.other":["W\xE4hle eine Wand, die deiner \xE4hnelt, oder fotografiere deine eigene. Deine {n}\xA0Rahmen h\xE4ngen danach schon daran, du schiebst sie nur noch an ihren Platz.","Pick a wall that looks like yours or take a photo of your own. Your {n}\xA0frames will already hang on it, you only move them to their spots."],"ob.walls.none.textBare":["W\xE4hle eine Wand, die deiner \xE4hnelt, oder fotografiere deine eigene.","Pick a wall that looks like yours or take a photo of your own."],"ob.walls.dragHint":["Ziehen zum Verschieben, Ecken zum Skalieren.","Drag to move, corners to resize."],"ob.walls.dragHintTouch":["Ziehen zum Verschieben, zwei Finger zum Skalieren.","Drag to move, two fingers to resize."],"ob.image.title":["Dein erstes Bild","Your first image"],"ob.image.lead":["W\xE4hle ein Bild und einen Rahmen. Dann siehst du, wie das Bild auf die Reise geht.","Pick an image and a frame. Then watch the image make its way there."],"ob.image.pick":["Bild","Image"],"ob.image.upload":["Eigenes Bild hochladen","Upload your own"],"ob.image.uploadHint":["JPEG, PNG, WebP oder HEIC (in Safari)","JPEG, PNG, WebP or HEIC (in Safari)"],"ob.image.uploading":["L\xE4dt hoch \u2026","Uploading \u2026"],"ob.image.uploadFailed":["Das Bild lie\xDF sich nicht hochladen ({reason}). Versuch es noch einmal oder nimm ein JPEG oder PNG.","The image could not be uploaded ({reason}). Try again or use a JPEG or PNG."],"ob.image.libraryEmpty":["Deine Bibliothek ist noch leer. Lade ein Bild hoch, das du gern an der Wand siehst. Danach w\xE4hlst du, an welchen Rahmen es geht.","Your library is still empty. Upload an image you would like to see on the wall. Then you choose which frame it goes to."],"ob.image.uploadButton":["Bild hochladen","Upload an image"],"ob.image.libraryFailed":["Die Bibliothek l\xE4sst sich gerade nicht laden","The library cannot be loaded right now"],"ob.image.libraryFailedText":["Du kannst diesen Schritt \xFCberspringen und sp\xE4ter nachholen.","You can skip this step and do it later."],"ob.image.target":["Rahmen","Frame"],"ob.image.send":["An {frame} senden","Send to {frame}"],"ob.image.chooseFirst":["Erst ein Bild w\xE4hlen","Choose an image first"],"ob.image.targetOffline":["{frame} ist seit {time} offline. Das Bild geht trotzdem raus und erscheint, sobald er sich meldet.","{frame} has been offline since {time}. The image still goes out and appears as soon as it checks in."],"ob.image.step.prepare":["Bild wird vorbereitet","Preparing the image"],"ob.image.step.prepareText":["Wir rechnen es auf die sechs Farben des Rahmens um.","We convert it to the frame's six colours."],"ob.image.step.transfer":["Wird \xFCbertragen","Transferring"],"ob.image.step.transferText":["Das Bild geht an die SwitchBot-Cloud.","The image goes to the SwitchBot cloud."],"ob.image.step.pickup":["Rahmen holt das Bild ab","The frame picks it up"],"ob.image.step.pickupText":["Das dauert bei E-Ink bis zu zwei Minuten. Der Rahmen wacht daf\xFCr kurz auf.","With E-Ink this takes up to two minutes. The frame wakes up briefly to do it."],"ob.image.step.arrived":["Angekommen","Arrived"],"ob.image.step.arrivedText":["{frame} zeigt dein Bild seit {time}.","{frame} has shown your image since {time}."],"ob.image.elapsed":["{time} unterwegs","{time} on the way"],"ob.image.elapsedShown":["Nach {time} angekommen","Arrived after {time}"],"ob.image.elapsedUnconfirmed":["Nach {time} ohne R\xFCckmeldung","No word after {time}"],"ob.image.elapsedFailed":["Nach {time} abgebrochen","Stopped after {time}"],"ob.image.unconfirmed":["Der Rahmen hat sich noch nicht gemeldet. Das ist bei E-Ink nicht ungew\xF6hnlich: Vielleicht zeigt er das Bild schon. Schau kurz nach, in Aktivit\xE4t siehst du sp\xE4ter, wie es ausging.","The frame has not checked in yet. That is not unusual with E-Ink: it may already show the image. Take a look; Activity tells you later how it went."],"ob.image.again":["Anderes Bild senden","Send another image"],"ob.image.retry":["Erneut senden","Send again"],"ob.image.skipHint":["Du kannst das auch sp\xE4ter machen. Bilder sendest du jederzeit aus der Wand oder der Bibliothek.","You can do this later too. Send images any time from the wall or the library."],"ob.image.budgetLow":["Heute sind {percent} der Abrufe verbraucht. Ein Bild braucht nur wenige.","{percent} of today's requests are used. One image needs only a few."],"ob.image.budgetOut":["Abrufbudget aufgebraucht. Senden geht ab Mitternacht wieder (in {left}).","Request budget used up. Sending works again from midnight (in {left})."],"ob.image.noConnection":["Keine Verbindung zu Home Assistant","No connection to Home Assistant"],"ob.auto.title":["Automatik","Automation"],"ob.auto.lead":["Lass deine Rahmen von selbst wechseln. Eine Diashow gen\xFCgt f\xFCr den Anfang, mehr geht jederzeit unter Diashows.","Let your frames change on their own. One slideshow is enough to start, more is possible any time under Slideshows."],"ob.auto.quick":["Deine erste Diashow","Your first slideshow"],"ob.auto.sentence":["Jeden Morgen um {hour} ein neues Bild aus dem Album \u201E{album}\u201C {target}.","Every morning at {hour} a new image from the album \u201C{album}\u201D {target}."],"ob.auto.at":["{h} Uhr","{clock}"],"ob.auto.onAll":["auf allen {count} Rahmen","on all {count} frames"],"ob.auto.onWall":["an der Wand \u201E{name}\u201C","on the wall \u201C{name}\u201D"],"ob.auto.onFrame":["auf \u201E{name}\u201C","on \u201C{name}\u201D"],"ob.auto.countWords":["zwei drei vier f\xFCnf sechs sieben acht neun zehn elf zw\xF6lf","two three four five six seven eight nine ten eleven twelve"],"ob.auto.hour":["Uhrzeit","Time"],"ob.auto.album":["Album","Album"],"ob.auto.target":["F\xFCr","For"],"ob.auto.albumCount.one":["1 Bild","1 image"],"ob.auto.albumCount.other":["{n} Bilder","{n} images"],"ob.auto.noAlbums.title":["Erst ein Album, dann eine Diashow","First an album, then a slideshow"],"ob.auto.noAlbums.text.one":["Eine Diashow zeigt Bilder aus einem Album. Lege eines mit dem Bild deiner Bibliothek an, aussortieren kannst du sp\xE4ter.","A slideshow shows images from an album. Create one from the image in your library, you can sort it out later."],"ob.auto.noAlbums.text.other":["Eine Diashow zeigt Bilder aus einem Album. Lege eines aus allen {n}\xA0Bildern deiner Bibliothek an, aussortieren kannst du sp\xE4ter.","A slideshow shows images from an album. Create one from all {n}\xA0images in your library, you can sort them out later."],"ob.auto.noAlbums.textEmpty":["Eine Diashow zeigt Bilder aus einem Album. Lade zuerst Bilder in deine Bibliothek hoch.","A slideshow shows images from an album. Upload images to your library first."],"ob.auto.noAlbums.create.one":["Album aus dem Bild anlegen","Create an album from the image"],"ob.auto.noAlbums.create.other":["Album aus {n}\xA0Bildern anlegen","Create album from {n}\xA0images"],"ob.auto.noAlbums.pick":["Bilder selbst w\xE4hlen","Pick the images yourself"],"ob.auto.noAlbums.toLibrary":["Zur Bibliothek","Go to the library"],"ob.auto.noAlbums.failed":["Das Album lie\xDF sich nicht anlegen. Versuch es noch einmal.","The album could not be created. Try again."],"ob.auto.noAlbums.name":["Alle Bilder","All images"],"ob.auto.copied":["Kopiert","Copied"],"ob.auto.cost.one":["Kostet etwa {n} Abruf am Tag.","Costs about {n} request a day."],"ob.auto.cost.other":["Kostet etwa {n} Abrufe am Tag.","Costs about {n} requests a day."],"ob.auto.costFits":["Das passt locker in dein Abrufbudget von {share}.","That fits easily into your request budget of {share}."],"ob.auto.costTight":["Das wird knapp: Heute sind schon {used} von {share} verbraucht.","That gets tight: {used} of {share} are already used today."],"ob.auto.costOut":["Das Abrufbudget f\xFCr heute ist aufgebraucht ({used} von {share}). Die Diashow startet ab Mitternacht (in {left}).","Today's request budget is used up ({used} of {share}). The slideshow starts at midnight (in {left})."],"ob.auto.legend.used":["Heute genutzt {n}","Used today {n}"],"ob.auto.legend.mine":["Diese Diashow +{n}","This slideshow +{n}"],"ob.auto.create":["Diashow anlegen","Create slideshow"],"ob.auto.created":["Diashow angelegt. Ab jetzt wechselt jeden Morgen um {hour} ein Bild.","Slideshow created. From now on an image changes every morning at {hour}."],"ob.auto.createFailed":["Die Diashow lie\xDF sich nicht anlegen: {reason}","The slideshow could not be created: {reason}"],"ob.auto.examples":["Mit Home Assistant verbinden","Connect with Home Assistant"],"ob.auto.examplesText":["Drei Beispiele mit deinen Rahmen. Kopiere eines in eine Automation von Home Assistant und passe es an.","Three examples with your frames. Copy one into a Home Assistant automation and adjust it."],"ob.auto.skipHint":["Du kannst das auch sp\xE4ter machen. Weitere Diashows legst du jederzeit unter Diashows an.","You can do this later too. Create slideshows any time under Slideshows."],"ob.auto.docs":["Alle Aktionen in der Anleitung","All actions in the guide"],"ob.end.title":["Fertig.","Done."],"ob.end.text":["Alles Weitere findest du in der Seitenleiste unter Art Frames.","Everything else is in the sidebar under Art Frames."],"ob.end.toWall":["Zur Wand","Go to the wall"],"ob.end.docs":["Anleitung zur Einrichtung","Setup guide"],"ob.end.summary":["{frames}, {walls}","{frames}, {walls}"],"ob.end.frames.one":["1 Rahmen","1 frame"],"ob.end.frames.other":["{n} Rahmen","{n} frames"],"ob.end.walls.one":["1 Wand","1 wall"],"ob.end.walls.other":["{n} W\xE4nde","{n} walls"],"ob.end.restart":["Noch einmal von vorn","Start over"],"ob.nonAdmin.title":["Ein Admin richtet die Rahmen ein","An admin sets up the frames"],"ob.nonAdmin.text":["Rahmen, W\xE4nde und Diashows legt ein Admin von Home Assistant fest. Bilder senden kannst du schon jetzt.","A Home Assistant admin sets up frames, walls and slideshows. You can already send images."],"ob.nonAdmin.action":["Zu den Rahmen","Go to the frames"]};for(const[b,[e,t]]of Object.entries(oa))Z.de[b]=e,Z.en[b]=t;var na=600,la=2400,da=168,T=class extends q{constructor(...e){super(...e),this.disabled=false,this.name="",this.save="idle",this.saveError="",this.store=new oe(this),this.nameTimer=0,this.savedTimer=0,this.lastMounting=null}static{this.styles=[V,O`:host{display: grid;grid-row: span 7;grid-template-rows: subgrid;min-width: 0;}article{display: grid;grid-row: 1 / -1;grid-template-columns: minmax(0, 1fr);grid-template-rows: subgrid;gap: var(--af-space-4);padding: var(--af-space-5);border: var(--af-border);border-radius: var(--af-radius-md);background: var(--af-surface-raised);}.stage{display: grid;place-items: center;height: calc(2 * var(--af-thumb-lg) + var(--af-space-6));margin: calc(var(--af-space-5) * -1) calc(var(--af-space-5) * -1) 0;border-bottom: var(--af-border);border-radius: var(--af-radius-md) var(--af-radius-md) 0 0;background: var(--af-surface-sunken);}.turn{transform-origin: 50% 50%;transition: opacity var(--af-dur-base) var(--af-ease-std), filter var(--af-dur-base) var(--af-ease-std);}.offline .turn{opacity: var(--af-disabled-opacity);}.head{display: grid;gap: var(--af-space-1);min-width: 0;}.model{color: var(--af-text-2);font: var(--af-type-meta);}.state{display: flex;flex: 1 1 auto;flex-wrap: wrap;align-items: center;min-width: 0;gap: var(--af-space-1) var(--af-space-2);color: var(--af-text-2);font: var(--af-type-meta);font-variant-numeric: tabular-nums;}.swatch{flex: none;width: var(--af-mark);height: var(--af-mark);}.text{flex: 0 1 auto;min-width: 0;overflow-wrap: anywhere;}.line{display: flex;flex: 0 1 auto;align-items: flex-start;gap: var(--af-space-2);min-width: 0;}.line .swatch{margin-top: calc((1lh - var(--af-mark)) / 2);}.battery{display: inline-flex;flex: 1 0 100%;align-items: center;gap: var(--af-space-1);}.battery.low{color: var(--af-danger-text);}.group{display: grid;gap: var(--af-space-2);}.label{color: var(--af-text);font: var(--af-type-ui-strong);}.helper{margin: calc(var(--af-space-1) * -1) 0 0;color: var(--af-text-2);font: var(--af-type-caption);text-wrap: pretty;}.hint{display: flex;gap: var(--af-space-2);margin: 0;color: var(--af-text-2);font: var(--af-type-caption);}.hint af-icon{flex: none;color: var(--af-text-3);}.foot{display: grid;gap: var(--af-space-4);}.save{min-height: var(--af-icon-sm);margin: calc(var(--af-space-2) * -1) 0 0;color: var(--af-text-3);font: var(--af-type-meta);transition: opacity var(--af-dur-base) var(--af-ease-std);}.save.saved{color: var(--af-success-text);}.save.error{color: var(--af-danger-text);}.save.idle{opacity: 0;}`]}disconnectedCallback(){super.disconnectedCallback(),this.nameTimer&&(window.clearTimeout(this.nameTimer),this.saveName()),window.clearTimeout(this.savedTimer)}willUpdate(e){e.has("entry")&&!this.nameTimer&&this.save!=="saving"&&(this.name=this.entry.info.name)}updated(){const e=this.entry.info.mounting,t=this.lastMounting;if(this.lastMounting=e,t===null||t===e||!this.turnEl)return;const s=xe(t,e);L(this.turnEl,[{transform:`rotate(${-s}deg)`},{transform:"rotate(0deg)"}],{duration:C.slow,easing:W.out,fill:"none"})}async run(e){this.save="saving",window.clearTimeout(this.savedTimer);try{await this.store.value.actions.updateFrame(this.entry.info.device_id,e),this.save="saved",this.savedTimer=window.setTimeout(()=>this.save="idle",la)}catch(t){this.save="error",this.saveError=F(t)}}async saveName(){this.nameTimer=0;const e=this.name.trim();!e||e===this.entry.info.name||await this.run({name:e})}onName(e){this.name=e,window.clearTimeout(this.nameTimer),this.nameTimer=window.setTimeout(()=>{this.saveName()},na)}setMounting(e,t){const s=Ue(e,t);s!==this.entry.info.mounting&&this.run({mounting:s})}render(){const{info:e,status:t}=this.entry,s=aa({entry:this.entry,nowMs:Date.now()}),i=s.kind==="offline",o=Y(e),n=Le(e.mounting),c=_e(e.mounting),w=e.generation===1?a("ob.frames.gen1"):e.generation===2?a("ob.frames.gen2"):e.model,h=Ze(this.entry)?t?.battery??null:null,l=i?"offline":this.entry.current_url?"idle":"empty",y=this.save==="saving"?a("ob.saving"):this.save==="saved"?a("ob.saved"):this.save==="error"?a("ob.saveFailed",{reason:this.saveError}):"";return r`<article class=${i?"offline":""} aria-label=${e.name}>
      <div class="stage">
        <div class="turn ${n}">
          <af-frame
            shadow
            orientation=${n}
            gen=${o.gen}
            size=${o.size}
            color=${o.color}
            .scale=${da/U(this.store.value.state.frames)}
            src=${this.entry.current_url??""}
            avg-color=${this.entry.avg_color??""}
            alt=${this.entry.current_title??""}
            .mat=${e.mat_percent}
            state=${l}
          ></af-frame>
        </div>
      </div>
      <div class="head">
        <span class="model">${w}</span>
        <span class="state" style="color:${s.color}"
          ><span class="line"><span class="swatch" aria-hidden="true" style="background:${s.swatch}"></span><span class="text">${s.text}</span></span
          >${h!==null?r`<span class="battery ${h<15?"low":""}" aria-label=${a("ob.frames.battery",{percent:R(h)})}
                  ><af-icon name=${he(h)} size="16"></af-icon>${R(h)}</span
                >`:f}</span
        >
      </div>
      <af-field
        label=${a("ob.frames.name")}
        helper=${a("ob.frames.nameHelper")}
        .value=${this.name}
        ?disabled=${this.disabled}
        ?error=${this.save==="error"}
        @af-input=${m=>this.onName(m.detail)}
        @focusout=${()=>!this.name.trim()&&(this.name=e.name)}
      ></af-field>
      <div class="group">
        <span class="label">${a("ob.frames.hang")}</span>
        <af-segmented
          label=${a("ob.frames.hang")}
          .options=${[{id:"portrait",label:a("ob.frames.portrait")},{id:"landscape",label:a("ob.frames.landscape")}]}
          value=${n}
          @af-change=${m=>this.setMounting(m.detail,c)}
        ></af-segmented>
      </div>
      <af-switch label=${a("ob.frames.upsideDown")} ?checked=${c} ?disabled=${this.disabled} @af-change=${m=>this.setMounting(n,m.detail)}></af-switch>
      <div class="group">
        <span class="label">${a("frames.size")}</span>
        <af-segmented
          label=${a("frames.size")}
          .options=${je[o.gen].map(m=>({id:m,label:ta(m)}))}
          value=${o.size}
          @af-change=${m=>{this.run({size_class:m.detail})}}
        ></af-segmented>
        <p class="helper">${a("ob.frames.sizeHelper")}</p>
      </div>
      <div class="foot">
        <p class="save ${this.save}" role="status" aria-live="polite">${y}</p>
        ${i?r`<p class="hint"><af-icon name="offline" size="16"></af-icon><span>${a("ob.frames.offlineHint")}</span></p>`:f}
      </div>
    </article>`}};d([P({attribute:false})],T.prototype,"entry",void 0);d([P({type:Boolean})],T.prototype,"disabled",void 0);d([v()],T.prototype,"name",void 0);d([v()],T.prototype,"save",void 0);d([v()],T.prototype,"saveError",void 0);d([B(".turn")],T.prototype,"turnEl",void 0);T=d([j("af-ob-frame-setup")],T);var ca={running:"ob.image.elapsed",shown:"ob.image.elapsedShown",unconfirmed:"ob.image.elapsedUnconfirmed",failed:"ob.image.elapsedFailed"},z=class extends q{constructor(...e){super(...e),this.longest=0,this.narrow=false,this.tick=new sa(this)}static{this.styles=[V,O`:host{display: grid;grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);gap: var(--af-space-12);align-items: center;container-type: inline-size;}:host([narrow]){grid-template-columns: minmax(0, 1fr);gap: var(--af-space-8);}.stage{display: grid;place-items: center;min-height: calc(2 * var(--af-tile-min) + var(--af-space-10));padding: var(--af-space-10);border-radius: var(--af-radius-md);background: var(--af-surface-sunken);}:host([narrow]) .stage{min-height: 0;padding: var(--af-space-8) var(--af-space-6);}.stage{--af-frame-w: calc(min(100%, var(--af-popover-max)) * var(--_w) / var(--_l));}.story{display: grid;gap: var(--af-space-6);min-width: 0;}.top{display: flex;flex-wrap: wrap;align-items: baseline;justify-content: space-between;gap: var(--af-space-1) var(--af-space-4);}.title{min-width: 0;overflow: hidden;font: var(--af-type-picture-lg);text-overflow: ellipsis;white-space: nowrap;}.timer{flex: none;color: var(--af-text-2);font: var(--af-type-meta);font-variant-numeric: tabular-nums;}ol{display: grid;gap: 0;margin: 0;padding: 0;list-style: none;}li{position: relative;display: grid;grid-template-columns: var(--af-icon-lg) minmax(0, 1fr);gap: var(--af-space-4);padding-bottom: var(--af-space-5);}li:last-child{padding-bottom: 0;}li:not(:last-child)::before{content: "";position: absolute;left: calc(var(--af-icon-lg) / 2 - var(--af-line-w) / 2);top: calc(var(--af-icon-lg) + var(--af-space-1));bottom: var(--af-space-1);width: var(--af-line-w);background: var(--af-line-strong);transform-origin: top;}li.done:not(:last-child)::before{background: var(--af-text);}.mark{display: grid;place-items: center;width: var(--af-icon-lg);height: var(--af-icon-lg);border: var(--af-border-strong);border-radius: var(--af-radius-round);color: var(--af-text-3);font: var(--af-type-meta);font-variant-numeric: tabular-nums;transition: background-color var(--af-dur-base) var(--af-ease-std), border-color var(--af-dur-base) var(--af-ease-std), color var(--af-dur-base) var(--af-ease-std);}li.active .mark{border-color: var(--af-text);color: var(--af-text);}li.done .mark{border-color: var(--af-text);background: var(--af-text);color: var(--af-surface-ground);}li.arrived.done .mark{border-color: var(--af-success);background: var(--af-success);color: var(--af-text-on-success);}li.failed .mark{border-color: var(--af-danger);background: var(--af-danger);color: var(--af-text-on-danger);}li.waiting .mark{border-color: var(--af-sending);color: var(--af-sending-text);}.tick{--af-icon-px: var(--af-icon-xs);animation: tick-in var(--af-dur-base) var(--af-ease-out) both;}@keyframes tick-in{from{opacity: 0;transform: scale(var(--af-pop-scale));}}.line{color: var(--af-text-3);font: var(--af-type-ui);transition: color var(--af-dur-base) var(--af-ease-std);}li.active .line, li.done .line{color: var(--af-text);}li.failed .line{color: var(--af-danger-text);font: var(--af-type-ui-strong);}li.active .line{font: var(--af-type-ui-strong);}.text{margin: var(--af-space-1) 0 0;color: var(--af-text-2);font: var(--af-type-meta);}af-spinner{--af-spinner-size: var(--af-icon-xs);}.actions{display: flex;flex-wrap: wrap;gap: var(--af-space-3);}@media (prefers-reduced-motion: reduce){.tick{animation: none;}}`]}mark(e,t){return e.includes("failed")?r`<af-icon class="tick" name="alert" aria-hidden="true"></af-icon>`:e.includes("done")?r`<af-icon class="tick" name="check" aria-hidden="true"></af-icon>`:e.includes("active")?r`<af-spinner aria-hidden="true"></af-spinner>`:r`${t+1}`}render(){const e=this.delivery,t=this.frame,s=Ge(e.phase),i=M(e.phase),o=t.info.name,n=re(e.updated_at),c=de(le(e,this.tick.now)),w=t.status?.online===false,h=Y(t.info),l=`--_w:${ye(h).w};--_l:${this.longest||De([h])}`;return r`<div class="stage" style=${l}>
        <af-frame
          shadow
          orientation=${h.orientation}
          gen=${h.gen}
          size=${h.size}
          color=${h.color}
          src=${t.current_url??""}
          avg-color=${t.avg_color??""}
          alt=${t.current_title??""}
          .mat=${t.info.mat_percent}
          state=${w&&i!=="shown"?"offline":t.current_url?"idle":"empty"}
          hairline=${i==="running"?s===2?"var(--af-sending)":"var(--af-accent)":""}
          .arrival=${ie(e,t.confirm_stats,this.tick.now)}
        ></af-frame>
      </div>
      <div class="story">
        <div class="top">
          <span class="title">${e.image_title??a("common.untitled")}</span>
          <span class="timer">${a(ca[i],{time:c})}</span>
        </div>
        <af-delivery-progress size="lg" no-labels .delivery=${e} .stats=${t.confirm_stats}></af-delivery-progress>
        <ol aria-label=${a("ob.chapter.image")}>
          ${We.map((y,m)=>{const k=i==="failed"&&m===s,g=m<s||y==="arrived"&&i==="shown",A=!g&&m===s&&i==="running",x=!g&&m===s&&i==="unconfirmed",S=`${g?"done":""} ${A?"active":""} ${x?"waiting":""} ${k?"failed":""} ${y}`,N=y==="arrived"?i==="shown"?a("ob.image.step.arrivedText",{frame:o,time:n}):"":A||x||k?a(`ob.image.step.${y}Text`):"";return r`<li class=${S} aria-current=${A?"step":f}>
              <span class="mark">${this.mark(S,m)}</span>
              <div>
                <div class="line">${a(`ob.image.step.${y}`)}</div>
                ${N?r`<p class="text">${N}</p>`:f}
              </div>
            </li>`})}
        </ol>
        ${i==="unconfirmed"?r`<af-notice tone="warning" text=${a("ob.image.unconfirmed")}></af-notice>`:f}
        ${i==="failed"?r`<af-notice tone="danger" text=${ce(e.error,o)}></af-notice>`:f}
        ${i!=="running"?r`<div class="actions"><slot></slot></div>`:f}
      </div>`}};d([P({attribute:false})],z.prototype,"delivery",void 0);d([P({attribute:false})],z.prototype,"frame",void 0);d([P({type:Number})],z.prototype,"longest",void 0);d([P({type:Boolean,reflect:true})],z.prototype,"narrow",void 0);z=d([j("af-ob-journey")],z);var ha=O`:host{display: block;}.wrap{display: flex;flex-direction: column;min-height: var(--_fill, 0);margin-bottom: calc(-1 * var(--_end));}.wrap > af-empty{flex: 1;}header{border-bottom: var(--af-border);}:host([narrow]) header{border-bottom: 0;}.head{display: flex;align-items: center;justify-content: space-between;gap: var(--af-space-6);padding-bottom: var(--af-space-2);}.head .register{margin-inline-start: calc(-1 * var(--af-space-2));}.rule{position: relative;display: none;grid-template-columns: repeat(4, 1fr);gap: var(--af-space-1);}:host([narrow]) .rule{display: grid;}:host([narrow]) .head{padding-bottom: 0;}.rule span{position: relative;height: var(--af-rule-w);overflow: hidden;background: var(--af-line);}.rule span::after{content: "";position: absolute;inset: 0;background: var(--af-text);transform-origin: left center;transform: scaleX(var(--f, 0));transition: transform var(--af-dur-slow) var(--af-ease-out);}.stepline{display: none;color: var(--af-text-2);font: var(--af-type-meta);}:host([narrow]) .register{display: none;}:host([narrow]) .stepline{display: block;}:host([narrow]) .intro .label{display: none;}:host([narrow]) .rule{margin-top: var(--af-space-2);}.chapter{flex: 1;padding: var(--af-space-10) 0 var(--af-space-12);touch-action: pan-y;}:host([narrow]) .chapter{padding: var(--af-space-6) 0 var(--af-space-8);}.chapter:has(> af-empty){display: grid;}.intro{max-width: var(--af-measure);margin-bottom: var(--af-space-8);}:host([narrow]) .intro{margin-bottom: var(--af-space-6);}h1{margin: 0;font: var(--af-type-page);text-wrap: balance;}.lead{margin: var(--af-space-3) 0 0;color: var(--af-text-2);font: var(--af-type-body);text-wrap: pretty;}.chapter > af-notice.note{max-width: var(--af-measure);margin-bottom: var(--af-space-6);}.label{display: block;margin-bottom: var(--af-space-2);color: var(--af-text-2);font: var(--af-type-meta);}h2{margin: 0 0 var(--af-space-2);font: var(--af-type-section);}.fact{max-width: var(--af-measure);margin: calc(var(--af-space-3) * -1) 0 var(--af-space-6);color: var(--af-text-2);font: var(--af-type-body);}.fact.notes{margin-top: calc(var(--af-space-4) * -1);}.floor-section + .floor-section, .room + .room{margin-top: var(--af-space-8);}.floor-heading{font: var(--af-type-section);}h3{margin: 0 0 var(--af-space-2);font: var(--af-type-sub);}.cards{display: grid;grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--af-popover-max)), 1fr));gap: var(--af-space-6);}:host([narrow]) .cards{grid-template-columns: minmax(0, 1fr);gap: var(--af-space-4);}.row{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-3);}.walls{display: grid;grid-template-columns: minmax(0, 1fr) var(--af-popover-max);gap: var(--af-space-8);align-items: start;}:host([size="medium"]) .walls, :host([narrow]) .walls{grid-template-columns: minmax(0, 1fr);gap: var(--af-space-6);}.places{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-2);margin-bottom: var(--af-space-4);}.places af-segmented-nav{min-width: 0;height: var(--af-target-min);}af-wall-stage{--stage-radius: var(--af-radius-md);}.stage-hint{margin: var(--af-space-3) 0 0;color: var(--af-text-2);font: var(--af-type-meta);}.panel{display: grid;gap: var(--af-space-6);}.checks{display: grid;border-top: var(--af-border);}.checks af-checkbox{border-bottom: var(--af-border);padding: var(--af-space-1) 0;}.photo-error{display: grid;justify-items: start;gap: var(--af-space-2);}.helper{margin: var(--af-space-2) 0 0;color: var(--af-text-2);font: var(--af-type-meta);}.own{width: 100%;}.own[disabled]{opacity: 1;}.own[disabled]:not([aria-busy="true"]) .own-zone{opacity: var(--af-disabled-opacity);}.own[aria-busy="true"], .upload[aria-busy="true"]{opacity: 1;cursor: default;}.own-zone{display: grid;place-items: center;align-content: center;gap: var(--af-space-1);aspect-ratio: 3 / 2;padding: var(--af-space-2);border: var(--af-border-dashed);border-radius: var(--af-radius-md);color: var(--af-text-2);font: var(--af-type-meta);text-align: center;transition: var(--af-state-transition);}.own-zone small{font: var(--af-type-caption);}@media (hover: hover){.own:hover:not([disabled]) .own-zone{background: var(--af-layer-hover);}}.own.over .own-zone{border-style: solid;border-color: var(--af-text);background: var(--af-layer-hover);color: var(--af-text);}.own:active:not([disabled]) .own-zone{background: var(--af-layer-pressed);}.own-name{color: var(--af-text);font: var(--af-type-ui);}.own-zone .progress{width: 70%;}.pick{display: grid;grid-template-columns: minmax(0, 1fr) var(--af-popover-max);gap: var(--af-space-8);align-items: start;}:host([size="medium"]) .pick, :host([narrow]) .pick{grid-template-columns: minmax(0, 1fr);gap: var(--af-space-6);}.tiles{--_gap: var(--af-space-3);display: grid;grid-template-columns: repeat(auto-fill, minmax(var(--af-tile-min), 1fr));gap: var(--_gap);margin: 0;padding: 0;list-style: none;}:host([narrow]) .tiles{--_gap: var(--af-space-2);grid-template-columns: repeat(3, minmax(0, 1fr));}.tiles > li.up{grid-column: span 2;container-type: inline-size;}.upload{display: block;height: 100%;}`,ma=O`.upload-face{display: grid;place-items: center;align-content: center;gap: var(--af-space-1);min-height: max(var(--af-thumb-lg), (100cqi - var(--_gap)) / 2);padding: var(--af-space-3) var(--af-space-4);border: var(--af-border-dashed);border-radius: var(--af-radius-sm);color: var(--af-text);font: var(--af-type-meta);text-align: center;transition: var(--af-state-transition);}@media (hover: hover){.upload:hover:not([disabled]) .upload-face{border-color: var(--af-text);}}.upload:active:not([disabled]) .upload-face{background: var(--af-layer-pressed);}.upload-face strong{font: var(--af-type-ui-strong);}.upload-face small{color: var(--af-text-2);font: var(--af-type-caption);}.progress{width: 70%;height: var(--af-sweep-w);overflow: hidden;background: var(--af-line);}.progress i{display: block;height: 100%;background: var(--af-accent);transform-origin: left center;transform: scaleX(var(--p, 0));transition: transform var(--af-dur-base) var(--af-ease-linear);}.targets{display: grid;margin: 0 0 var(--af-space-5);padding: 0;border-top: var(--af-border);list-style: none;}.targets .lead{display: grid;flex: none;place-items: center;inline-size: var(--af-thumb-xs);}.reason{margin: var(--af-space-2) 0 0;color: var(--af-text-2);font: var(--af-type-meta);}.reason.red{color: var(--af-danger-text);}.household{display: grid;grid-template-columns: repeat(2, var(--af-tile-min));gap: var(--af-space-4);margin: 0;padding: 0;list-style: none;}.household af-image{width: 100%;aspect-ratio: 1;}.preview{display: grid;grid-template-columns: repeat(3, var(--af-thumb-lg));gap: var(--af-space-2);margin: 0;padding: 0;list-style: none;}.auto{display: grid;grid-template-columns: minmax(0, 1fr);gap: var(--af-space-12);}:host([narrow]) .auto{gap: var(--af-space-8);}.card{display: grid;gap: var(--af-space-6);max-width: var(--af-dialog-lg);padding: var(--af-space-6);border: var(--af-border);border-radius: var(--af-radius-md);background: var(--af-surface-raised);}:host([narrow]) .card{padding: var(--af-space-4);}.sentence{margin: 0;font: var(--af-type-feature);text-wrap: balance;}.sentence em{font-style: normal;box-shadow: var(--af-rule-under);}.controls{display: grid;grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);gap: var(--af-space-6);}:host([narrow]) .controls{grid-template-columns: minmax(0, 1fr);}.albums{display: grid;margin: 0;padding: 0;border-top: var(--af-border);list-style: none;}.cost{display: grid;gap: var(--af-space-3);}.cost p{margin: 0;font: var(--af-type-ui);}.cost p span{color: var(--af-text-2);}.cost p.out span{color: var(--af-danger-text);}.label.for{margin-top: var(--af-space-5);}.legend{display: flex;flex-wrap: wrap;gap: var(--af-space-1) var(--af-space-5);margin: 0;padding: 0;list-style: none;color: var(--af-text-2);font: var(--af-type-meta);font-variant-numeric: tabular-nums;}.legend li{display: inline-flex;align-items: center;gap: var(--af-space-2);}.legend li.mine{color: var(--af-text);font-weight: var(--af-weight-strong);}.legend i{flex: none;width: var(--af-mark);height: var(--af-mark);}.legend i.used{background: var(--af-chart-status);}.legend i.mine{background: var(--af-sending);}.legend i.mark{width: 0;height: var(--af-icon-xs);border-left: var(--af-line-w) dashed var(--af-text);}.legend i.reserve{background: var(--af-chart-reserve);box-shadow: inset var(--af-rule-w) 0 var(--af-chart-command), inset 0 0 0 var(--af-line-w) var(--af-chart-command);}.card-foot{display: flex;flex-wrap: wrap;align-items: center;gap: var(--af-space-4);}.examples{display: grid;grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--af-ticket-w)), 1fr));gap: var(--af-space-4);}.example{min-width: 0;border: var(--af-border);border-radius: var(--af-radius-md);background: var(--af-surface-raised);}.example-head{display: flex;align-items: center;justify-content: space-between;gap: var(--af-space-3);padding: var(--af-space-2) var(--af-space-2) var(--af-space-2) var(--af-space-4);border-bottom: var(--af-border);}.example h3{margin: 0;font: var(--af-type-sub);}.copy{display: inline-flex;flex: none;align-items: center;gap: var(--af-space-1);color: var(--af-success-text);font: var(--af-type-meta);}pre{margin: 0;padding: var(--af-space-4);overflow-x: auto;font: var(--af-type-code);tab-size: 2;}.examples-intro{max-width: var(--af-measure);margin-bottom: var(--af-space-5);}.examples-intro p{margin: 0;color: var(--af-text-2);font: var(--af-type-body);}.end{display: grid;grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);gap: var(--af-space-12);align-items: center;}:host([size="medium"]) .end, :host([narrow]) .end{grid-template-columns: minmax(0, 1fr);gap: var(--af-space-8);}.end h1{font: var(--af-type-display);}.end af-wall-stage{--af-disabled-opacity: 1;}.end .summary{margin: var(--af-space-4) 0 0;color: var(--af-text-2);font: var(--af-type-meta);font-variant-numeric: tabular-nums;}.end .row{margin-top: var(--af-space-8);}:host([narrow]) .end .row{flex-direction: column;align-items: stretch;}.foot{position: sticky;bottom: 0;z-index: var(--af-z-sticky);display: flex;align-items: center;gap: var(--af-space-3);margin: 0 calc(var(--af-gutter) * -1);padding: var(--af-space-3) var(--af-gutter);border-top: var(--af-border);background: var(--af-surface-ground);}.foot .grow{flex: 1;}.foot .skip-note{color: var(--af-text-2);font: var(--af-type-meta);}:host([narrow]) .foot{padding-bottom: calc(var(--af-space-3) + var(--af-safe-bottom));}:host([narrow]) .foot .skip-note{display: none;}:host([narrow]) .foot{flex-wrap: wrap;}:host([narrow]) .foot af-button.next{flex: 1 0 auto;}@media (prefers-reduced-motion: reduce){.rule span::after{transition: none;}}`;function fa(b,e){const t=new Set(b),s=e.map(i=>i.info.device_id).filter(i=>!t.has(i));return s.length?[...b,...s]:b}function pa(b,e){return[...b].sort((t,s)=>e.indexOf(t.info.device_id)-e.indexOf(s.info.device_id))}function ua(b){switch(Ae(b)){case"size":return{text:a("ob.walls.ownPhotoSize"),detail:""};case"heic":case"diskFull":return{text:G(b),detail:""};case"unreadable":return{text:a("ob.walls.ownPhotoUnreadable"),detail:a("ob.walls.ownPhotoUnreadableDetail")};case"network":return{text:a("ob.walls.ownPhotoNetwork"),detail:""};case"aborted":return{text:"",detail:""};default:return{text:a("ob.walls.ownPhotoFailed",{reason:G(b).replace(/\.$/,"")}),detail:""}}}function ga(b){const e=b.progress!==null,t=(s,i)=>{s.dataTransfer?.types.includes("Files")&&(s.preventDefault(),i&&(s.dataTransfer.dropEffect="copy"),b.setOver(i))};return r`<div slot="extra">
    <af-thumb
      bare
      class="own ${b.over?"over":""}"
      ?disabled=${b.disabled}
      aria-busy=${String(e)}
      aria-describedby="own-photo-help"
      @af-activate=${()=>b.pick()}
      @dragenter=${s=>t(s,true)}
      @dragover=${s=>t(s,true)}
      @dragleave=${s=>t(s,false)}
      @drop=${s=>{t(s,false),b.disabled||b.take(s.dataTransfer?.files?.[0])}}
    >
      <span slot="media" class="own-zone">
        ${e?r`<span>${a("ob.walls.ownPhotoUploading",{percent:R((b.progress??0)*100)})}</span><span class="progress" style="--p:${b.progress}"><i></i></span>`:r`<af-icon name="upload" size="20"></af-icon><small>${b.over?a("ob.walls.ownPhotoDrop"):b.narrow?a("ob.walls.ownPhotoHintTouch"):a("ob.walls.ownPhotoHint")}</small>`}
      </span>
      <span slot="caption" class="own-name">${a("ob.walls.ownPhoto")}</span>
    </af-thumb>
    <input
      class="bg-file"
      type="file"
      hidden
      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
      @change=${s=>{const i=s.target;b.take(i.files?.[0]),i.value=""}}
    />
  </div>`}var ba={frames:"help.onboarding.frames",walls:"help.onboarding.walls",image:"help.onboarding.firstImage",automation:"help.onboarding.schedule"},se="af-chrome-hide",va=600,wa=10,ya="wand-sideboard",$a=6,ka=28,p=class extends q{constructor(...e){super(...e),this.basePath="/artframe-studio",this.progress=we(),this.searching=false,this.searchedAt=null,this.placeId="",this.placeName="",this.selected="",this.draft=null,this.wallBusy=false,this.wallError="",this.bgProgress=null,this.bgError="",this.bgDetail="",this.bgOver=false,this.imageId="",this.target="",this.deliveryId="",this.sending=false,this.sendError="",this.uploadProgress=null,this.firstLoad=new me(this),this.uploadError="",this.hour=7,this.albumId="",this.scheduleTarget="",this.creating=false,this.created=null,this.createError="",this.copied="",this.store=new oe(this),this.size=new ge(this),this.direction=1,this.enteredStep="",this.cardOrder=[],this.nameTimer=0,this.swipe=null,this.hosted="",this.activity=new ue(this,{activate:()=>{_(this,se,true),this.requestUpdate()},deactivate:()=>{this.cardOrder=[],_(this,se,false),this.hosted&&(this.hosted="",this.store.value.hostDelivery(""))}}),this.onSwipeDown=t=>{if(this.size.value!=="narrow"||t.pointerType==="mouse")return;const s=t.composedPath().some(i=>i instanceof HTMLElement&&["AF-WALL-STAGE","INPUT","AF-SEGMENTED","PRE","AF-SWITCH"].includes(i.tagName));this.swipe=s?null:{x:t.clientX,y:t.clientY}},this.onSwipeUp=t=>{const s=this.swipe;if(this.swipe=null,!s)return;const i=Re(t.clientX-s.x,t.clientY-s.y);i===1&&this.step!=="done"&&this.next(),i===-1&&this.back()},this.shapeById=t=>{const s=this.store.value.frame(t)?.info;return s?H(s):void 0}}static{this.styles=[V,ha,ma]}connectedCallback(){super.connectedCallback(),this.watchFill()}watchFill(){const e=this.fillObserver?null:Je(this);e&&(this.fillObserver=new ResizeObserver(()=>{const t=this.parentElement?getComputedStyle(this.parentElement):null,s=t&&parseFloat(t.paddingTop)||0,i=t&&parseFloat(t.paddingBottom)||0;this.style.setProperty("--_fill",`${Math.max(0,e.clientHeight-s)}px`),this.style.setProperty("--_end",`${i}px`)}),this.fillObserver.observe(e))}disconnectedCallback(){super.disconnectedCallback(),this.fillObserver?.disconnect(),this.fillObserver=void 0,this.nameTimer&&(window.clearTimeout(this.nameTimer),this.saveName())}get step(){return this.progress.step}persist(e){e.step!=="frames"&&(this.cardOrder=[]),this.progress=e,Se(e)}goTo(e){if(e===this.step)return;const t=[...$,"done"];this.direction=t.indexOf(e)>=t.indexOf(this.step)?1:-1,this.persist({...this.progress,step:e})}next(){this.step!=="done"&&(this.direction=1,this.persist(Ie(this.progress,this.step)))}back(){const e=$.indexOf(this.step),t=this.step==="done"?"automation":$[e-1];t&&this.goTo(t)}later(){this.persist({...this.progress,later:true}),_(this,"af-navigate",`${this.basePath}/wall`)}restart(){this.direction=-1,this.persist({...this.progress,step:"frames"})}update(e){const t=this.hasUpdated?this.shadowRoot?.activeElement:null,s=t&&this.chapterEl?.contains(t)?t:null;if(super.update(e),!s||s.isConnected)return;const i=this.renderRoot.querySelector(".chapter h1, .chapter h2");i&&(i.tabIndex=-1,i.focus({preventScroll:true}))}updated(e){this.watchFill();const t=this.size.value==="narrow";if(this.toggleAttribute("narrow",t),this.setAttribute("size",this.size.value),this.enteredStep!==this.step){const i=this.enteredStep==="";this.enteredStep=this.step,this.enterStep(i)}(this.step==="image"||this.step==="automation")&&this.ensureLibrary();const s=this.activity.interactive&&this.step==="image"?this.deliveryId:"";s!==this.hosted&&(this.hosted=s,this.store.value.hostDelivery(s))}async enterStep(e){const t=this.chapterEl;if(t&&!e){const s=this.direction*24;L(t,[{opacity:0,transform:`translateX(${s}px)`},{opacity:1,transform:"none"}],{duration:C.slow,easing:W.out,fill:"none"})}this.renderRoot.querySelector(".chapter")?.scrollIntoView?.({block:"nearest"}),ne(this)?.scrollTo?.({top:0}),await this.updateComplete,this.step==="frames"&&[...this.renderRoot.querySelectorAll("af-ob-frame-setup")].forEach((s,i)=>{L(s,[{opacity:0,transform:`translateY(${pe.sibling}px)`},{opacity:1,transform:"none"}],{duration:C.slow,easing:W.out,delay:120+i*90,fill:"backwards"})}),(this.step==="walls"||this.step==="done")&&this.stageEl?.dropIn()}note(e,t="warning"){return r`<af-notice class="note" tone=${t} text=${e}></af-notice>`}intro(e,t,s,i=f){const o=$.indexOf(e),n=e!=="done"?r`<af-help text topic=${ba[e]}>${a("ob.help")}</af-help>`:null;return r`<div class="intro">
      ${o>0?r`<span class="label">${a("ob.stepOf",{n:o+1,total:$.length})}</span>`:f}
      <h1>${t}</h1>
      ${s?r`<p class="lead">${s}${n?r` ${n}`:f}</p>`:f} ${i} ${!s&&n?r`<p class="lead closing">${n}</p>`:f}
    </div>`}frames(){const{frames:e,places:t}=this.store.state,s=te(t).flatMap(o=>o.placements.map(n=>n.device_id)),i=o=>s.includes(o)?s.indexOf(o):s.length;return[...e].sort((o,n)=>i(o.info.device_id)-i(n.info.device_id))}async searchAgain(){this.searching=true;try{await this.store.value.rescanFrames()}finally{this.searching=false,this.searchedAt=new Date}}renderFrames(){const e=this.frames();if(e.length===0){const n=this.searchedAt,c=n?a("ob.frames.none.stillNone.text",{time:re(n)}):`${a("ob.frames.none.text")} ${a("ob.frames.none.lead")}`;return r`<af-empty headline=${n?a("ob.frames.none.stillNone.title"):a("term.noFrames")} text=${c} .causes=${[1,2,3].map(w=>a(`ob.frames.none.cause${w}`))}>
        <af-button variant="primary" icon="rotate" ?loading=${this.searching} loading-label=${a("ob.frames.none.searching")} @click=${()=>{this.searchAgain()}}
          >${a("ob.frames.none.retry")}</af-button
        >
        <af-button variant="quiet" trailing-icon="external" @click=${()=>_(this,"af-navigate",be)}>${a("ob.frames.none.integration")}</af-button>
      </af-empty>`}const t=this.store.value.house();this.cardOrder=fa(this.cardOrder,t.flat);const{rooms:s,floors:i}=$e(t),o=t.hasRooms?i>0?a("ob.frames.factFloors",{rooms:a("ob.frames.rooms",{n:s}),floors:a("ob.frames.floors",{n:i})}):a("ob.frames.factRooms",{rooms:a("ob.frames.rooms",{n:s})}):a("ob.frames.noAreas");return r`${this.intro("frames",a("ob.frames.title",{n:e.length}),a("ob.frames.lead"))}
      <p class="fact">${o}</p>
      <p class="fact notes">${a("ob.frames.notes")}</p>
      ${Ee(t).map(n=>r`<section class="floor-section">
            ${n.heading?r`<h2 class="floor-heading">${n.heading==="floor"?n.floor:a("ob.frames.noFloor")}</h2>`:f}
            ${n.groups.map(c=>r`<section class="room">
                  ${c.title!==null||c.noRoom?r`<h3>${c.noRoom?a("ob.frames.noRoom"):c.title}</h3>`:f}
                  <div class="cards">
                    ${J(pa(c.frames,this.cardOrder),w=>w.info.device_id,w=>r`<af-ob-frame-setup .entry=${w} ?disabled=${!this.store.state.connected}></af-ob-frame-setup>`)}
                  </div>
                </section>`)}
          </section>`)}`}get places(){return te(this.store.state.places)}get place(){return this.places.find(e=>e.id===this.placeId)??this.places[0]}placements(e){return this.draft&&this.placeId===e.id?this.draft:e.placements}selectPlace(e){this.nameTimer&&(window.clearTimeout(this.nameTimer),this.saveName()),this.placeId=e,this.placeName=this.place?.name??"",this.draft=null,this.selected="",this.updateComplete.then(()=>this.stageEl?.dropIn())}async wallTask(e){this.wallBusy=true,this.wallError="";try{await e()}catch(t){this.wallError=a("ob.saveFailed",{reason:F(t)})}finally{this.wallBusy=false}}async savePlacements(e,t){this.draft=t,await this.wallTask(()=>this.store.value.actions.setPlacements(e.id,t)),this.draft=null}async createPlace(e){const t=e?a("ob.walls.defaultName"):a("ob.walls.newName",{n:this.places.length+1}),s=e?this.frames().map(o=>o.info.device_id):[],i=Me(this.store.state.backgrounds,ya,s.length);i&&await this.wallTask(async()=>{const o=await this.store.value.actions.createPlace(t,i.id);s.length&&await this.store.value.actions.setPlacements(o.id,X(s,i.default_slots,this.shapeById,D(o,i)??3e3,i.free_areas)),this.selectPlace(o.id)})}async chooseBackground(e,t){const s=this.store.value.background(t);!s||t===e.background_id||(await this.wallTask(async()=>{const i=await this.store.value.actions.updatePlace(e.id,{background_id:t}),o=this.placements(e).map(n=>n.device_id);await this.store.value.actions.setPlacements(e.id,X(o,s.default_slots,this.shapeById,D(i,s)??3e3,s.free_areas))}),this.stageEl?.dropIn())}onPlaceName(e){this.placeName=e,window.clearTimeout(this.nameTimer),this.nameTimer=window.setTimeout(()=>{this.saveName()},va)}async saveName(){this.nameTimer=0;const e=this.place,t=this.placeName.trim();!e||!t||t===e.name||ae(t,this.places,e.id)||await this.wallTask(()=>this.store.value.actions.updatePlace(e.id,{name:t}))}toggleFrame(e,t,s){const i=this.placements(e);if(!this.store.value.frame(t))return;if(!s){this.savePlacements(e,i.filter(c=>c.device_id!==t));return}if(i.some(c=>c.device_id===t))return;const o=this.store.value.background(e.background_id),n=Q(o?.default_slots??[],i);this.savePlacements(e,[...i,ee({device_id:t,x:n.x,y:n.y,width:n.width,rotation:0},n,i,this.shapeById,D(e,o),o?.free_areas)])}onWallChange(e,t){this.draft=t.detail.placements,t.detail.commit&&this.savePlacements(e,t.detail.placements)}onWallAction(e,t){const{action:s,id:i}=t.detail,o=this.placements(e),n=o.find(h=>h.device_id===i),c=this.store.value.frame(i);if(!n||!c)return;const w=c.info.mounting;if(s==="rotate"){const h=ve(w),l=o.filter(m=>m.device_id!==i).map(m=>He(m,this.shapeById(m.device_id)??Pe)),y=this.store.value.background(e.background_id)?.free_areas;this.savePlacements(e,o.map(m=>m.device_id===i?Fe(m,H(c.info),H(c.info,h),l,y):m)),this.store.value.actions.updateFrame(i,{mounting:h}).catch(m=>this.wallError=a("ob.saveFailed",{reason:F(m)}))}else if(s==="slot"){const h=this.store.value.background(e.background_id),l=Q(h?.default_slots??[],o.filter(y=>y.device_id!==i));this.savePlacements(e,o.map(y=>y.device_id===i?ee(y,l,o,this.shapeById,D(e,h),h?.free_areas):y))}else this.selected="",this.savePlacements(e,o.filter(h=>h.device_id!==i))}renderWalls(){const e=this.place,t=this.store.state.connected;if(!e){const l=this.frames().length;return r`<af-empty headline=${a("ob.walls.none.title")} text=${l?a("ob.walls.none.text",{n:l}):a("ob.walls.none.textBare")}>
        <af-button variant="primary" icon="plus" ?loading=${this.wallBusy} ?disabled=${!t} disabled-reason=${a("ob.image.noConnection")} @click=${()=>{this.createPlace(true)}}
          >${a("ob.walls.create")}</af-button
        >
        ${this.wallError?r`<af-notice slot="after" tone="danger" text=${this.wallError}></af-notice>`:f}
      </af-empty>`}const s=this.intro("walls",a("ob.walls.title"),a("ob.walls.lead"));e.id!==this.placeId&&(this.placeId=e.id,this.placeName=e.name);const i=this.store.value.background(e.background_id),o=this.placements(e),n=new Set(o.map(l=>l.device_id)),c=this.size.value==="narrow",w=ae(this.placeName,this.places,e.id),h=ea(e);return r`${s} ${this.wallError?this.note(this.wallError,"danger"):f}
      <div class="walls">
        <div>
          <div class="places">
            ${this.places.length>1?r`<af-segmented-nav
                    mode="tabs"
                    label=${a("ob.walls.place")}
                    .items=${this.places.map(l=>({id:l.id,label:l.name,href:""}))}
                    .value=${e.id}
                    @af-change=${l=>this.selectPlace(l.detail)}
                  ></af-segmented-nav>`:f}
            <af-button variant="quiet" size="sm" icon="plus" ?disabled=${!t||this.wallBusy} @click=${()=>{this.createPlace(false)}}>${a("ob.walls.add")}</af-button>
          </div>
          <af-wall-stage
            ?touch=${c}
            .editing=${true}
            .labels=${!c}
            .slots=${i?.default_slots??[]}
            .areas=${i?.free_areas??[]}
            .placements=${o}
            .wallMm=${this.draft&&this.placeId===e.id?null:D(e,i)}
            .interactive=${t}
            .removable=${!h}
            selected=${this.selected}
            background=${i?.url??""}
            place-name=${e.name}
            @wall-select=${l=>this.selected=l.detail}
            @wall-change=${l=>this.onWallChange(e,l)}
            @wall-action=${l=>this.onWallAction(e,l)}
          ></af-wall-stage>
          <p class="stage-hint">${c?a("ob.walls.dragHintTouch"):a("ob.walls.dragHint")}</p>
        </div>
        <div class="panel">
          ${h?r`<p class="helper overview">${a("ob.walls.overview")}</p>`:r`<af-field
                  label=${a("ob.walls.name")}
                  .value=${this.placeName}
                  ?error=${w}
                  helper=${w?a("ob.walls.nameTaken"):""}
                  maxlength=${60}
                  ?disabled=${!t}
                  @af-input=${l=>this.onPlaceName(l.detail)}
                  @focusout=${()=>!this.placeName.trim()&&(this.placeName=e.name)}
                ></af-field>`}
          <div>
            <span class="label">${a("ob.walls.background")}</span>
            <af-wall-backgrounds
              label=${a("ob.walls.background")}
              .backgrounds=${this.store.state.backgrounds}
              value=${e.background_id}
              @af-change=${l=>{this.chooseBackground(e,l.detail)}}
              >${ga({progress:this.bgProgress,disabled:this.bgProgress!==null||!t||this.wallBusy,over:this.bgOver,narrow:c,setOver:l=>this.bgOver=l,pick:()=>this.bgInput?.click(),take:l=>{this.uploadWallPhoto(e,l)}})}</af-wall-backgrounds
            >
            ${this.bgError?r`<div class="photo-error">
                    <af-notice tone="danger" text=${this.bgError} detail=${this.bgDetail}></af-notice>
                    <af-button size="sm" icon="camera" ?disabled=${!t||this.wallBusy} @click=${()=>this.bgInput?.click()}>${a("ob.walls.ownPhotoAgain")}</af-button>
                  </div>`:r`<p class="helper" id="own-photo-help">${a("ob.walls.ownPhotoHelper")}</p>`}
          </div>
          ${h?f:r`<div>
                  <span class="label">${a("ob.walls.frames")}</span>
                  <div class="checks">
                    ${this.frames().map(l=>r`<af-checkbox
                          label=${l.info.name}
                          ?checked=${n.has(l.info.device_id)}
                          ?disabled=${!t}
                          @af-change=${y=>this.toggleFrame(e,l.info.device_id,y.detail)}
                        ></af-checkbox>`)}
                  </div>
                  <p class="helper">${a("ob.walls.framesHelper")}</p>
                </div>`}
        </div>
      </div>`}async uploadWallPhoto(e,t){if(!(!t||!this.store.value.state.isAdmin)){if(Qe(t)){this.bgError=a("ob.walls.ownPhotoType"),this.bgDetail="";return}this.bgError="",this.bgDetail="",this.bgProgress=0;try{const s=await this.store.value.actions.uploadBackground(t,a("ob.walls.ownPhotoName",{place:e.name}),{onProgress:i=>this.bgProgress=i});this.bgProgress=null,await this.chooseBackground(e,s.id)}catch(s){({text:this.bgError,detail:this.bgDetail}=ua(s))}finally{this.bgProgress=null}}}ensureLibrary(){this.store.value.library({view:"all"})||this.store.value.loadLibrary({view:"all"},false,24)}async upload(e){if(!(!e||!this.store.value.state.isAdmin)){this.uploadError="",this.uploadProgress=0;try{const t=await this.store.value.actions.upload(e,{onProgress:s=>this.uploadProgress=s});this.imageId=t.id}catch(t){this.uploadError=a("ob.image.uploadFailed",{reason:G(t).replace(/\.$/,"")})}finally{this.uploadProgress=null}}}imageFileInput(){return r`<input
      class="image-file"
      type="file"
      hidden
      accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
      @change=${e=>{const t=e.target;this.upload(t.files?.[0]),t.value=""}}
    />`}async retryLibrary(){await this.store.value.loadLibrary({view:"all"},false,24)}async send(){if(!(!this.imageId||!this.target)){this.sending=true,this.sendError="";try{const[e]=await this.store.value.actions.send({image_ids:[this.imageId],targets:[this.target],fit:"cover"});e&&(this.deliveryId=e.id)}catch(e){return this.sendError=F(e),false}finally{this.sending=false}}}sendReason(){const e=this.store.value;return e.state.connected?e.budgetExhausted()?a("ob.image.budgetOut",{left:K()}):this.imageId?"":a("ob.image.chooseFirst"):a("ob.image.noConnection")}renderImage(){const e=this.store.value,t=this.frames(),s=this.intro("image",a("ob.image.title"),a("ob.image.lead")),i=this.deliveryId?e.state.deliveries.find(g=>g.id===this.deliveryId):void 0,o=this.size.value==="narrow";if(i){const g=e.frame(i.device_id),A=M(i.phase);if(g)return r`${s}
          <af-ob-journey .delivery=${i} .frame=${g} .longest=${U(e.state.frames)} ?narrow=${o}>
            ${A==="failed"?r`<af-button variant="primary" icon="send" .action=${()=>this.send()} ?loading=${this.sending}>${a("ob.image.retry")}</af-button>`:f}
            <af-button @click=${()=>this.deliveryId=""}>${a("ob.image.again")}</af-button>
          </af-ob-journey>`}if(t.length===0)return r`${s}${this.note(a("ob.image.skipHint"))}`;(!this.target||!e.frame(this.target))&&(this.target=(t.find(g=>g.status?.online!==false)??t[0]).info.device_id);const n=e.library({view:"all"}),c=(n?.images??[]).filter(g=>!g.trashed_at).slice(0,wa);!this.imageId&&c[0]&&(this.imageId=c[0].id);const w=e.frame(this.target),h=this.sendReason(),l=e.usageFraction(),y=!n||n.loading&&n.images.length===0,m=this.firstLoad.sync(y),k=this.uploadProgress!==null;return!y&&c.length===0?n?.error?r`${s}<af-inline-error headline=${a("ob.image.libraryFailed")} message=${a("ob.image.libraryFailedText")} @af-retry=${()=>{this.retryLibrary()}}></af-inline-error>`:r`<af-empty headline=${a("ob.image.title")} text=${a("ob.image.libraryEmpty")}>
          ${this.household()}
          <af-button
            variant="primary"
            icon="upload"
            ?disabled=${!e.state.connected}
            disabled-reason=${a("ob.image.noConnection")}
            ?loading=${k}
            .progress=${this.uploadProgress}
            loading-label=${a("ob.image.uploading")}
            @click=${()=>this.fileInput?.click()}
            >${a("ob.image.uploadButton")}</af-button
          >
          ${this.uploadError?r`<af-notice slot="after" tone="danger" text=${this.uploadError}></af-notice>`:f}
        </af-empty>
        ${this.imageFileInput()}`:r`${s}
      <div class="pick">
        <div>
          <span class="label" id="pick-label">${a("ob.image.pick")}</span>
          <ul class="tiles" role="radiogroup" aria-labelledby="pick-label">
            <li class="up" role="none">
              <af-thumb bare class="upload" ?disabled=${k||!e.state.connected} aria-busy=${String(k)} @af-activate=${()=>this.fileInput?.click()}>
                <span slot="media" class="upload-face">
                  ${k?r`<span>${a("ob.image.uploading")}</span><span class="progress" style="--p:${this.uploadProgress}"><i></i></span>`:r`<af-icon name="upload" size="22"></af-icon><strong>${a("ob.image.upload")}</strong><small>${a("ob.image.uploadHint")}</small>`}
                </span>
              </af-thumb>
            </li>
            ${y||m?Array.from({length:7},()=>r`<li role="none"><af-skeleton style="--af-skeleton-h:100%;aspect-ratio:1;display:block;visibility:${m?"visible":"hidden"}"></af-skeleton></li>`):J(c,g=>g.id,g=>r`<li role="none">
                        <af-thumb radio .image=${g} ?selected=${g.id===this.imageId} label=${g.title??a("common.untitled")} @af-activate=${()=>this.imageId=g.id}></af-thumb>
                      </li>`)}
          </ul>
          ${this.uploadError?r`<p class="reason red" role="alert">${this.uploadError}</p>`:f} ${this.imageFileInput()}
        </div>
        <div>
          <span class="label" id="target-label">${a("ob.image.target")}</span>
          <ul class="targets" role="radiogroup" aria-labelledby="target-label">
            ${t.map(g=>{const A=g.status?.online===false,x=Y(g.info);return r`<li role="none">
                <af-list-item radio ?selected=${g.info.device_id===this.target} @af-activate=${()=>this.target=g.info.device_id}>
                  <span slot="leading" class="lead"
                    ><af-frame
                      gen=${x.gen}
                      size=${x.size}
                      color=${x.color}
                      orientation=${x.orientation}
                      .scale=${Te(x,ka,U(this.store.state.frames))}
                      src=${g.current_url??""}
                      avg-color=${g.avg_color??""}
                      state=${A?"offline":g.current_url?"idle":"empty"}
                      .arrival=${ie(this.store.value.lastDelivery(g.info.device_id),g.confirm_stats,Date.now())}
                    ></af-frame
                  ></span>
                  ${g.info.name}
                </af-list-item>
              </li>`})}
          </ul>
          <af-button variant="primary" icon="send" block ?disabled=${!!h} disabled-reason=${h} ?loading=${this.sending} loading-label=${a("action.sending")} .action=${()=>this.send()}
            >${a("ob.image.send",{frame:w?.info.name??""})}</af-button
          >
          ${h?r`<p class="reason ${e.budgetExhausted()?"red":""}">${h}</p>`:w?.status?.online===false?r`<p class="reason">${a("ob.image.targetOffline",{frame:w.info.name,time:Ye(w.status)})}</p>`:l>=.85?r`<p class="reason">${a("ob.image.budgetLow",{percent:R(l*100)})}</p>`:f}
          ${this.sendError?r`<p class="reason red" role="alert">${this.sendError}</p>`:f}
        </div>
      </div>`}scheduleTargets(){const e=this.places.filter(t=>t.placements.length>0);return e.length?e.slice(0,4).map(t=>({id:t.id,type:"place",label:t.name,frames:t.placements.length})):this.frames().slice(0,4).map(t=>({id:t.info.device_id,type:"frame",label:t.info.name,frames:1}))}targetPhrase(e){if(!e)return"\u2026";const t=ke(e,this.frames().length),s=a("ob.auto.countWords").split(" ")[t.count-2];return a(t.key,{name:t.name,count:s??E(t.count)})}async createSchedule(e){if(!(this.creating||this.created)){this.albumId=e.album_id,this.scheduleTarget=e.target_id,this.creating=true,this.createError="";try{this.created=await this.store.value.actions.upsertRotation(e)}catch(t){this.createError=a("ob.auto.createFailed",{reason:F(t)})}finally{this.creating=false}}}async copy(e,t){await Xe(t)&&(this.copied=e,window.setTimeout(()=>{this.copied===e&&(this.copied="")},2e3))}household(){const e=this.store.state.frames.filter(t=>t.current_url).slice(0,4);return e.length===0?f:r`<ul class="household" slot="object">
      ${e.map(t=>r`<li><af-image src=${t.current_url??""} avg-color=${t.avg_color??""} alt=${t.info.name}></af-image></li>`)}
    </ul>`}async createAllAlbum(){if(!this.creating){this.creating=true,this.createError="";try{await ra(this.store.value,a("ob.auto.noAlbums.name")).finally(()=>this.creating=false)}catch{return this.createError=a("ob.auto.noAlbums.failed"),false}}}renderNoAlbum(){const e=this.store.value,t=e.library({view:"all"}),s=(t?.images??[]).filter(n=>!n.trashed_at);if(!t||t.loading&&s.length===0)return r`<af-skeleton-gate loading><af-skeleton slot="skeleton" line style="width:40%"></af-skeleton></af-skeleton-gate>`;if(t.error&&s.length===0)return r`<af-empty headline=${a("ob.image.libraryFailed")} text=${a("ob.image.libraryFailedText")}>
        <af-button variant="primary" icon="rotate" @click=${()=>{this.retryLibrary()}}>${a("action.retry")}</af-button>
      </af-empty>`;const i=Math.max(t.total??0,s.length),o=()=>{_(this,"af-navigate",`${this.basePath}/library`)};return i===0?r`<af-empty headline=${a("ob.auto.noAlbums.title")} text=${a("ob.auto.noAlbums.textEmpty")}>
        <af-button variant="primary" icon="library" @click=${o}>${a("ob.auto.noAlbums.toLibrary")}</af-button>
      </af-empty>`:r`<af-empty headline=${a("ob.auto.noAlbums.title")} text=${a("ob.auto.noAlbums.text",{n:i})}>
      <ul class="preview" slot="object">
        ${s.slice(0,$a).map(n=>r`<li><af-image size="lg" src=${n.image_url} thumb=${n.thumb_url} avg-color=${n.avg_color} alt=""></af-image></li>`)}
      </ul>
      <af-button
        variant="primary"
        icon="plus"
        ?disabled=${!e.state.connected}
        disabled-reason=${a("ob.image.noConnection")}
        ?loading=${this.creating}
        loading-label=${a("action.saving")}
        .action=${()=>this.createAllAlbum()}
        >${a("ob.auto.noAlbums.create",{n:i})}</af-button
      >
      <af-button variant="quiet" @click=${o}>${a("ob.auto.noAlbums.pick")}</af-button>
      ${this.createError?r`<af-notice slot="after" tone="danger" text=${this.createError}></af-notice>`:f}
    </af-empty>`}renderAutomation(){const e=this.store.value,{albums:t,usage:s,connected:i}=e.state;if(!t.some(u=>u.image_ids.length>0))return this.renderNoAlbum();const o=this.scheduleTargets(),n=o.find(u=>u.id===this.scheduleTarget)??o[0],c=t.filter(u=>u.image_ids.length>0),w=c.find(u=>u.id===this.albumId)??c[0],h=w&&n?ze(w.id,n,this.hour,Ce(e.state.timeZone,Date.now())):null,l=h&&n?Math.max(1,n.frames)*Ve(h):0,y=Math.max(s.used_today,s.projected??0),m=qe(y+l,s.share),k=Ne(m,e.budgetExhausted()),g=u=>fe(u*60),A=a("ob.auto.at",{h:this.hour,clock:g(this.hour)}),x=i?"":a("ob.image.noConnection"),S=this.creating||!!this.created,N=Ke(this.frames()[0],t[0],void 0);return r`${this.intro("automation",a("ob.auto.title"),a("ob.auto.lead"))}
      <div class="auto">
        <section class="card" aria-labelledby="quick-h">
          <div>
            <h2 id="quick-h">${a("ob.auto.quick")}</h2>
            <p class="sentence">${a("ob.auto.sentence",{hour:A,album:w?.name??"\u2026",target:this.targetPhrase(n)})}</p>
          </div>
          <div class="controls">
            <div>
              <span class="label">${a("ob.auto.hour")}</span>
              <af-segmented
                label=${a("ob.auto.hour")}
                .options=${Oe.map(u=>({id:String(u),label:g(u),disabled:S&&u!==this.hour}))}
                value=${String(this.hour)}
                @af-change=${u=>this.hour=Number(u.detail)}
              ></af-segmented>
              ${o.length>1?r`<span class="label for" id="for-label">${a("ob.auto.target")}</span>
                      <ul class="albums" role="radiogroup" aria-labelledby="for-label">
                        ${o.map(u=>r`<li role="none">
                              <af-list-item radio ?selected=${u.id===n?.id} ?disabled=${S&&u.id!==n?.id} @af-activate=${()=>this.scheduleTarget=u.id}>
                                ${u.label}<span slot="meta">${a("ob.end.frames",{n:u.frames})}</span>
                              </af-list-item>
                            </li>`)}
                      </ul>`:f}
            </div>
            <div>
              <span class="label" id="album-label">${a("ob.auto.album")}</span>
              <ul class="albums" role="radiogroup" aria-labelledby="album-label">
                ${c.slice(0,5).map(u=>r`<li role="none">
                      <af-list-item radio ?selected=${u.id===w?.id} ?disabled=${S&&u.id!==w?.id} @af-activate=${()=>this.albumId=u.id}>
                        ${u.name}<span slot="meta">${a("ob.auto.albumCount",{n:u.image_ids.length})}</span>
                      </af-list-item>
                    </li>`)}
              </ul>
            </div>
          </div>
          <div class="cost">
            <af-budget-meter scale .used=${s.used_today} .share=${s.share} .reserve=${s.reserve} .mine=${l} .projected=${s.projected} level=${m}></af-budget-meter>
            <ul class="legend">
              <li><i class="used" aria-hidden="true"></i>${a("ob.auto.legend.used",{n:E(s.used_today)})}</li>
              ${l>0?r`<li class="mine"><i class="mine" aria-hidden="true"></i>${a("ob.auto.legend.mine",{n:E(l)})}</li>`:f}
              ${s.projected!=null?r`<li><i class="mark" aria-hidden="true"></i>${a("set.budget.projected",{n:E(s.projected)})}</li>`:f}
              ${s.reserve>0?r`<li><i class="reserve" aria-hidden="true"></i>${a("set.budget.reserve")}</li>`:f}
            </ul>
            <p class=${k==="out"?"out":""}>
              ${a("ob.auto.cost",{n:l})}
              <span
                >${k==="fits"?a("ob.auto.costFits",{share:E(s.share)}):k==="out"?a("ob.auto.costOut",{used:E(s.used_today),share:E(s.share),left:K()}):a("ob.auto.costTight",{used:E(s.used_today),share:E(s.share)})}</span
              >
            </p>
          </div>
          <div class="card-foot">
            ${this.created?this.note(a("ob.auto.created",{hour:A}),"ok"):r`<af-button
                    icon="schedules"
                    ?disabled=${!!x||!h}
                    disabled-reason=${x}
                    ?loading=${this.creating}
                    loading-label=${a("action.saving")}
                    @click=${()=>h&&void this.createSchedule(h)}
                    >${a("ob.auto.create")}</af-button
                  >`}
            ${this.createError?r`<p class="reason red" role="alert">${this.createError}</p>`:f}
          </div>
        </section>

        <section aria-labelledby="ex-h">
          <div class="examples-intro">
            <h2 id="ex-h">${a("ob.auto.examples")}</h2>
            <p>${a("ob.auto.examplesText")} <af-help text topic="help.automation">${a("ob.auto.docs")}</af-help></p>
          </div>
          <div class="examples">
            ${N.map(u=>r`<div class="example">
                  <div class="example-head">
                    <h3>${a(`activity.auto.${u.id}`)}</h3>
                    <span class="copy">
                      <span aria-live="polite">${this.copied===u.id?a("ob.auto.copied"):""}</span>
                      <af-icon-button size="sm" icon=${this.copied===u.id?"check":"copy"} label=${a("action.copy")} @click=${()=>{this.copy(u.id,u.yaml)}}></af-icon-button>
                    </span>
                  </div>
                  <pre><code>${u.yaml}</code></pre>
                </div>`)}
          </div>
        </section>
      </div>`}renderDone(){const e=this.store.value,t=this.places.find(c=>c.placements.length>0)??this.places[0],s=t?e.background(t.background_id):void 0,i=e.state.frames.length,o=this.places.length,n=this.size.value==="narrow";return r`<div class="end">
      <div>
        <h1>${a("ob.end.title")}</h1>
        <p class="lead">${a("ob.end.text")} <af-help text topic="help.onboarding">${a("ob.end.docs")}</af-help></p>
        <p class="summary">${a("ob.end.summary",{frames:a("ob.end.frames",{n:i}),walls:a("ob.end.walls",{n:o})})}</p>
        <div class="row">
          <af-button variant="primary" ?block=${n} @click=${()=>_(this,"af-navigate",`${this.basePath}/wall${t?`/${encodeURIComponent(t.id)}`:""}`)}
            >${a("ob.end.toWall")}</af-button
          >
          <af-button variant="quiet" ?block=${n} @click=${()=>this.restart()}>${a("ob.end.restart")}</af-button>
        </div>
      </div>
      ${t&&s?r`<af-wall-stage
              .labels=${this.size.value!=="narrow"}
              .interactive=${false}
              .placements=${t.placements}
              .wallMm=${D(t,s)}
              .slots=${s.default_slots}
              .areas=${s.free_areas??[]}
              background=${s.url}
              place-name=${t.name}
            ></af-wall-stage>`:f}
    </div>`}renderRegister(){const e=this.step,t=e==="done"?$.length:$.indexOf(e),s=$.map((i,o)=>this.progress.done.includes(i)||o<t?1:o===t?.5:0);return r`<header>
      <div class="head">
        <af-segmented-nav
          class="register"
          mode="steps"
          label=${a("ob.chapters")}
          done-label=${a("ob.done")}
          .items=${$.map(i=>({id:i,label:a(`ob.chapter.${i}`),href:"",done:this.progress.done.includes(i)}))}
          value=${e}
          @af-change=${i=>this.goTo(i.detail)}
        ></af-segmented-nav>
        <span class="stepline" aria-live="polite"
          >${e==="done"?"":e==="frames"?a("ob.setup"):`${a("ob.stepOf",{n:t+1,total:$.length})}: ${a(`ob.chapter.${e}`)}`}</span
        >
        ${e==="done"||this.framesFound()?f:r`<af-button variant="quiet" @click=${()=>this.later()} title=${a("ob.laterHint")}>${a("ob.later")}</af-button>`}
      </div>
      <div class="rule" aria-hidden="true">${s.map(i=>r`<span style="--f:${i}"></span>`)}</div>
    </header>`}framesFound(){return this.step==="frames"&&this.store.state.frames.length>0}skipOnly(){if(this.step==="walls")return this.places.length===0;if(this.step!=="image"||this.deliveryId||this.frames().length===0)return false;const e=this.store.value.library({view:"all"});return!!e&&!e.loading&&!e.images.some(t=>!t.trashed_at)}renderFoot(){const e=this.step;if(e==="done")return f;const t=$.indexOf(e),s=$[t+1],i=this.framesFound(),o=this.skipOnly(),n=o?a("ob.skip"):e==="frames"?i?a("ob.frames.next"):a("ob.nextPlain"):s?a("ob.next",{chapter:a(`ob.chapter.${s}`)}):a("ob.finish"),c=this.store.value,w=this.deliveryId?c.state.deliveries.find(m=>m.id===this.deliveryId):void 0,h=e==="automation"&&!c.state.albums.some(m=>m.image_ids.length>0),l=e==="image"&&(!w||M(w.phase)==="running")||e==="frames"&&c.state.frames.length===0||h,y=e==="image"||e==="automation";return r`<footer class="foot">
      ${t>0?r`<af-button variant="quiet" icon="back" @click=${()=>this.back()}>${a("ob.back")}</af-button>`:i?r`<af-button variant="quiet" @click=${()=>this.later()} title=${a("ob.laterHint")}>${a("ob.laterSetup")}</af-button>`:f}
      <span class="grow skip-note">${y&&l&&!o?a(e==="image"?"ob.image.skipHint":"ob.auto.skipHint"):f}</span>
      <af-button class="next" variant=${o?"quiet":l?"secondary":"primary"} trailing-icon=${s&&!o?"next":""} @click=${()=>this.next()}>${n}</af-button>
    </footer>`}renderChapter(){switch(this.step){case"frames":return this.renderFrames();case"walls":return this.renderWalls();case"image":return this.renderImage();case"automation":return this.renderAutomation();default:return this.renderDone()}}render(){const e=this.store.state;return e.status!=="ready"?r`<div class="wrap">
        <af-skeleton line style="width:40%"></af-skeleton><af-skeleton style="--af-skeleton-h:calc(2 * var(--af-tile-min));margin-top:var(--af-space-8)"></af-skeleton>
      </div>`:e.isAdmin?r`<div class="wrap">
      ${this.renderRegister()}
      <section class="chapter" @pointerdown=${this.onSwipeDown} @pointerup=${this.onSwipeUp} @pointercancel=${()=>this.swipe=null}>${this.renderChapter()}</section>
      ${this.renderFoot()}
    </div>`:r`<div class="wrap">
        <af-empty headline=${a("ob.nonAdmin.title")} text=${a("ob.nonAdmin.text")}>
          ${this.household()}
          <af-button variant="primary" @click=${()=>_(this,"af-navigate",`${this.basePath}/frames`)}>${a("ob.nonAdmin.action")}</af-button>
        </af-empty>
      </div>`}};d([P({attribute:false})],p.prototype,"route",void 0);d([P({attribute:false})],p.prototype,"basePath",void 0);d([v()],p.prototype,"progress",void 0);d([v()],p.prototype,"searching",void 0);d([v()],p.prototype,"searchedAt",void 0);d([v()],p.prototype,"placeId",void 0);d([v()],p.prototype,"placeName",void 0);d([v()],p.prototype,"selected",void 0);d([v()],p.prototype,"draft",void 0);d([v()],p.prototype,"wallBusy",void 0);d([v()],p.prototype,"wallError",void 0);d([v()],p.prototype,"bgProgress",void 0);d([v()],p.prototype,"bgError",void 0);d([v()],p.prototype,"bgDetail",void 0);d([v()],p.prototype,"bgOver",void 0);d([v()],p.prototype,"imageId",void 0);d([v()],p.prototype,"target",void 0);d([v()],p.prototype,"deliveryId",void 0);d([v()],p.prototype,"sending",void 0);d([v()],p.prototype,"sendError",void 0);d([v()],p.prototype,"uploadProgress",void 0);d([v()],p.prototype,"uploadError",void 0);d([v()],p.prototype,"hour",void 0);d([v()],p.prototype,"albumId",void 0);d([v()],p.prototype,"scheduleTarget",void 0);d([v()],p.prototype,"creating",void 0);d([v()],p.prototype,"created",void 0);d([v()],p.prototype,"createError",void 0);d([v()],p.prototype,"copied",void 0);d([B(".chapter")],p.prototype,"chapterEl",void 0);d([B("af-wall-stage")],p.prototype,"stageEl",void 0);d([B("input.image-file")],p.prototype,"fileInput",void 0);d([B("input.bg-file")],p.prototype,"bgInput",void 0);p=d([j("af-view-onboarding")],p);export{p as AfViewOnboarding};
