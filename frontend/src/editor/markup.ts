/** The editor's static markup, split from engine.ts (re-exported there). */
import { t } from "../i18n";
import { esc } from "./controls";
import { icon } from "./icons";

const L = (key: string, params?: Record<string, string | number>): string => t(`studio.${key}`, params);

/**
 * The static markup of the editor: a top bar for the session, the stage with its view plate,
 * and the console read top to bottom as mode, tool, control. The DOM order is console, stage, top bar,
 * so Tab runs mode, tool, control, stage, then the exits; the grid puts the top bar on top.
 */
export function studioMarkup(): string {
  return `
<section id="app" data-size="wide">
  <section class="console" id="console" aria-label="${esc(L("settings"))}">
    <div class="lv lv1"><div class="c-modes" id="cTools"></div></div>
    <div class="c-inner">
      <div class="lv lv2"><div class="c-itemsbar" id="cItemsBar"><div class="c-items" id="cItems" role="tablist" aria-label="${esc(L("tools"))}"></div></div></div>
      <div class="lv lv3" id="lv3" role="tabpanel">
        <div class="c-hl" id="cHl"></div>
        <div class="c-vl" id="cVl"></div>
        <div class="c-ctl" id="cCtl"></div>
        <div class="c-act" id="cAct"></div>
      </div>
      <div class="c-notices" id="cNotices"></div>
    </div>
    <div class="foot" id="foot"></div>
  </section>
  <div class="stage" id="stage" data-ground="cut" data-view="photo" data-tool="crop">
    <div class="ground cut" id="groundCut"></div>
    <div class="ground present"></div>
    <div class="rulers" id="rulers" aria-hidden="true"></div>
    <div class="draft-banner" id="draftBanner" role="status" hidden><span class="txt" id="draftText"></span><span class="acts"><af-button variant="quiet" id="btnDraftDiscard">${esc(L("discard"))}</af-button><af-button variant="secondary" id="btnDraftRestore">${esc(L("draftRestore"))}</af-button></span></div>
    <div class="bezel-area" id="bezelArea" tabindex="0" role="application" aria-label="${esc(L("stageLabel"))}" aria-describedby="cropDesc">
      <canvas class="gl" id="gl"></canvas>
      <canvas class="ghost" id="ghost"></canvas>
      <canvas class="proof" id="proof"></canvas>
      <div class="fit-bg" id="fitBg" aria-hidden="true"><canvas id="fitBlur"></canvas></div>
      <div class="frame-box" id="frameBox"><af-frame class="bezel" id="bezel" state="empty" aria-hidden="true"></af-frame><div class="outline" id="outline"></div><div class="matte" id="matte"></div></div>
      <svg class="overlay" id="overlay" aria-hidden="true"></svg>
      <div class="handles" id="handles" aria-hidden="true">
        <div class="crop-line"></div>
        <div class="h corner c-nw" data-h="nw"></div><div class="h corner c-ne" data-h="ne"></div>
        <div class="h corner c-sw" data-h="sw"></div><div class="h corner c-se" data-h="se"></div>
        <div class="h edge e-n" data-h="n"></div><div class="h edge e-s" data-h="s"></div>
        <div class="h edge e-w" data-h="w"></div><div class="h edge e-e" data-h="e"></div>
      </div>
      <div class="divider" id="divider" role="slider" tabindex="0" aria-label="${esc(L("divider"))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><div class="grip">${icon("chevrons-lr", "s16")}</div></div>
      <span class="chip" id="chipOriginal">${esc(L("original"))}</span>
      <span class="chip" id="chipFoto">${esc(L("photo"))}</span>
      <span class="chip" id="chipProof">${esc(L("proofChip"))}</span>
      <af-icon-button class="restore" id="btnRestore" tone="on-image" icon="sliders" label="${esc(L("showTools"))}"></af-icon-button>
      <div class="stage-msg" id="stageMsg"></div>
      <div class="stage-load" id="stageLoad"><div class="sk" aria-hidden="true"></div><p class="meta" id="loadMsg"></p></div>
      <af-empty class="stage-err" id="stageErr" role="alert" hidden headline="${esc(L("imageError"))}" text="${esc(L("imageErrorText"))}"><af-button variant="primary" icon="library" id="btnChoose">${esc(L("chooseOther"))}</af-button></af-empty>
      <span class="vh" id="cropDesc"></span>
    </div>
    <div class="view-corner" id="corner">
      <div class="viewctl" id="viewCtl" role="group" aria-label="${esc(L("view"))}">
        <af-button variant="quiet" toggle class="c-orig" id="btnOriginal" data-tip="${esc(L("originalTip"))}"><span class="bl">${icon("eye")}<span>${esc(L("original"))}</span><span class="vh">${esc(L("originalHoldHint"))}</span></span></af-button>
        <span class="vsep" aria-hidden="true"></span>
        <div class="vseg" id="viewSeg"></div>
      </div>
    </div>
  </div>
  <header class="topbar" id="topbar">
    <div class="tb-l"><af-icon-button class="c-cancel" id="btnCancel" icon="close" label="${esc(L("close"))}" data-tip="${esc(L("closeTip"))}"></af-icon-button></div>
    <div class="tb-m">
      <div class="c-title">
        <h1 class="title" id="title"></h1>
        <span class="fmt" id="fmt"></span>
        <span class="src-size" id="srcSize"></span>
        <af-help topic="help.editor"></af-help>
      </div>
    </div>
    <div class="tb-r">
      <div class="undo-group">
        <af-icon-button id="btnUndo" icon="undo" label="${esc(L("nothingUndo"))}" disabled></af-icon-button>
        <af-icon-button id="btnRedo" icon="redo" label="${esc(L("nothingRedo"))}" disabled></af-icon-button>
      </div>
      <af-icon-button class="c-more" id="btnMore" icon="more" label="${esc(L("more"))}" aria-haspopup="menu"></af-icon-button>
      <span class="tb-sep" aria-hidden="true"></span>
      <div class="c-actions" id="actions">
        <span class="save-slot">
          <af-button variant="quiet" id="btnSave" icon="save" loading-label="${esc(L("saving"))}" data-tip="${esc(L("saveTip"))}">${esc(L("save"))}</af-button>
          <af-button variant="quiet" id="btnPick" trailing-icon="chevron-down" expanded="false" data-tip="${esc(L("pickTip"))}">${esc(L("pickFrames"))}</af-button>
          <span class="save-state" id="saveState" role="status" data-state="clean"><i class="dot" aria-hidden="true"></i><span class="txt"></span></span>
        </span>
        <af-send-button class="c-send" id="btnSend" data-tip="${esc(L("sendTip"))}"></af-send-button>
        <af-button variant="primary" class="c-send" id="btnSaveMain" loading-label="${esc(L("saving"))}" data-tip="${esc(L("saveTip"))}">${esc(L("save"))}</af-button>
      </div>
    </div>
  </header>
  <div class="toasts" id="toasts" role="status" aria-live="polite"></div>
  <div class="vh" id="livePolite" role="status" aria-live="polite"></div>
  <div class="vh" id="liveAssert" role="alert"></div>
  <div class="tooltip" id="tooltip"></div>
</section>`;
}
