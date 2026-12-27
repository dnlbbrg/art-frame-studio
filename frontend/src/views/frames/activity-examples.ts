import { html, type TemplateResult } from "lit";
import type { Store } from "../../data/store";
import { t } from "../../i18n";
import "../../components/af-disclosure";
import "../../components/af-help";
import "../../components/af-icon-button";
import { automationExamples } from "./logic";

/** The automation examples, closed at the end of the log. `copied` is the id of the example just copied. */
export function automationBlock(state: Store["state"], frameId: string, copied: string, copy: (id: string, yaml: string) => void): TemplateResult {
  const frame = state.frames.find((f) => f.info.device_id === frameId) ?? state.frames[0];
  const image = state.deliveries.find((d) => d.device_id === frame?.info.device_id)?.image_id ?? state.deliveries[0]?.image_id;
  const list = automationExamples(frame, state.albums[0], image);
  return html`<af-disclosure class="auto" heading=${t("activity.auto.title")}>
    <p>${t("activity.auto.text")} <af-help topic="help.automation.show"></af-help></p>
    <div class="examples">
      ${list.map(
        (ex) =>
          html`<div class="example">
            <div class="example-head">
              <h3>
                ${t(`activity.auto.${ex.id}`)}
                <af-help
                  topic=${ex.id === "temporary" ? "help.automation.temporary" : ex.id === "random" ? "help.automation.random" : "help.automation.events"}
                  about=${t(`activity.auto.${ex.id}`)}
                ></af-help>
              </h3>
              <div class="copy">
                <span class="done ${copied === ex.id ? "on" : ""}" aria-live="polite">${copied === ex.id ? t("activity.copied") : ""}</span>
                <af-icon-button size="sm" icon=${copied === ex.id ? "check" : "copy"} label=${t("action.copy")} @click=${() => copy(ex.id, ex.yaml)}></af-icon-button>
              </div>
            </div>
            <div class="code">
              <pre tabindex="0" role="group" aria-label=${t(`activity.auto.${ex.id}`)}><code>${ex.yaml}</code></pre>
            </div>
          </div>`,
      )}
    </div>
  </af-disclosure>`;
}
