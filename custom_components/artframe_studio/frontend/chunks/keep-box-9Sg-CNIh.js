import{Dn as f,Zt as s,kn as d}from"./roving-PnRCcOYK.js";import"./logic-CobUms4c.js";import{a as p,i as g,n as k,r as u}from"./kept-Dn_m2E_v.js";function c(r,o){const a=o.map(e=>({...e,frame:r.frame(e.deviceId)}));if(!a.length||!r.state.isAdmin||a.some(e=>!e.frame?.kept?.most))return null;const n=a.filter(e=>!g(e.frame,e.imageId)),t=n.find(e=>p(e.frame,e.imageId));return{already:!n.length,reason:t?k(t.frame):"",open:n.length,coming:n.filter(e=>u(e.frame,e.imageId)).length}}function I(r,o,a){const n=c(r,o);return!n||n.already||n.reason?{}:a===null&&n.coming&&n.coming<n.open?{}:{keep:a??n.coming>0}}function $(r,o,a,n,t=false){const e=c(r,o);if(!e)return f;const l=new Set(o.map(i=>i.imageId)).size,m=e.already?s("lib.send.keepAlready",{n:l}):e.reason||(t?"":s("lib.send.keepNote",{n:l}));return d`<af-checkbox
    class="keep"
    label=${s("lib.send.keep",{n:o.length})}
    description=${m}
    ?checked=${e.already||!e.reason&&(a??e.coming===e.open)}
    ?disabled=${e.already||!!e.reason}
    @af-change=${i=>n(i.detail)}
  ></af-checkbox>`}export{I as n,$ as t};
