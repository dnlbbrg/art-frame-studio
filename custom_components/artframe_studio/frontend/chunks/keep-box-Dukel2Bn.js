import{Dn as f,Zt as i,kn as m}from"./roving-Bxt3zTej.js";import"./logic-Ba_Jlvrm.js";import{a as d,i as p,n as g,r as k}from"./kept-mZ3I9K0m.js";function l(o,r){const a=r.map(e=>({...e,frame:o.frame(e.deviceId)}));if(!a.length||!o.state.isAdmin||a.some(e=>!e.frame?.kept?.most))return null;const n=a.filter(e=>!p(e.frame,e.imageId)),t=n.find(e=>d(e.frame,e.imageId));return{already:!n.length,reason:t?g(t.frame):"",open:n.length,coming:n.filter(e=>k(e.frame,e.imageId)).length}}function y(o,r,a){const n=l(o,r);return!n||n.already||n.reason?{}:a===null&&n.coming&&n.coming<n.open?{}:{keep:a??n.coming>0}}function $(o,r,a,n,t=false){const e=l(o,r);if(!e)return f;const s=e.already?i("lib.send.keepAlready"):e.reason||(t?"":i("lib.send.keepNote"));return m`<af-checkbox
    class="keep"
    label=${i("lib.send.keep",{n:r.length})}
    description=${s}
    ?checked=${e.already||!e.reason&&(a??e.coming===e.open)}
    ?disabled=${e.already||!!e.reason}
    @af-change=${c=>n(c.detail)}
  ></af-checkbox>`}export{y as n,$ as t};
