import{Dn as f,Zt as t,kn as d}from"./roving-BQjRj6_C.js";import"./logic-CAVHjpIU.js";import{i as m,n as k,r as p}from"./kept-BTcvACgn.js";function l(r,o){const n=o.map(e=>({...e,frame:r.frame(e.deviceId)}));if(!n.length||!r.state.isAdmin||n.some(e=>!e.frame?.kept?.most))return null;const a=n.filter(e=>!p(e.frame,e.imageId)),s=a.find(e=>m(e.frame));return{already:!a.length,reason:s?k(s.frame):""}}function y(r,o,n){const a=l(r,o);return a&&!a.already?{keep:n&&!a.reason}:{}}function g(r,o,n,a,s=false){const e=l(r,o);if(!e)return f;const i=e.already?t("lib.send.keepAlready"):e.reason||(s?"":t("lib.send.keepNote"));return d`<af-checkbox
    class="keep"
    label=${t("lib.send.keep",{n:o.length})}
    description=${i}
    ?checked=${e.already||n&&!e.reason}
    ?disabled=${e.already||!!e.reason}
    @af-change=${c=>a(c.detail)}
  ></af-checkbox>`}export{y as n,g as t};
