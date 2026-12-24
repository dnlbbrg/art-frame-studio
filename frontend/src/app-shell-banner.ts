import { html, nothing, type TemplateResult } from "lit";
import type { PanelSize } from "./data/layout";
import type { Store } from "./data/store";
import { countdownText, formatPercent, t } from "./i18n";
import { REAUTH_HREF } from "./nav";
import "./components/af-banner";
import "./components/af-button";
import "./components/af-help";

/** The one banner under the toolbar: what the store reports, with its action. */
export function shellBanner(store: Store, size: PanelSize, settingsHref: string, navigate: (href: string) => void): TemplateResult {
  const banner = store.banner();
  let text = "";
  let action: TemplateResult | typeof nothing = nothing;
  if (banner) {
    switch (banner.kind) {
      case "lost":
        text = t("banner.lost");
        break;
      case "exhausted":
        text = t("banner.exhausted.text", { time: countdownText() });
        if (store.state.isAdmin) action = html`<af-button slot="action" variant="quiet" size="sm" @click=${() => navigate(settingsHref)}>${t("banner.exhausted.action")}</af-button>`;
        action = html`${action}<af-help slot="action" topic="help.repair.budgetExhausted" about=${t("term.budgetExhausted")}></af-help>`;
        break;
      case "budget":
        text = t("banner.budget", { percent: formatPercent(banner.percent ?? 0) });
        action = html`<af-button slot="action" variant="quiet" size="sm" @click=${() => navigate(settingsHref)}>${t("banner.details")}</af-button
          ><af-help slot="action" topic="help.budget.states" about=${t("term.budget")}></af-help>`;
        break;
      case "appAuth":
        text = t("banner.appAuth");
        action = html`<af-button slot="action" variant="quiet" size="sm" @click=${() => navigate(REAUTH_HREF)}>${t("banner.appAuthAction")}</af-button
          ><af-help slot="action" topic="help.error.appLoginExpired"></af-help>`;
        break;
    }
  }
  return html`<af-banner ?open=${!!banner} tone=${banner?.tone ?? "yellow"} text=${text} size=${size}>${action}</af-banner>`;
}
