/** The part of Home Assistant's frontend the panel touches, split from contract.ts (re-exported there). */

/** Minimal slice of Home Assistant's `hass` object the panel uses. */
export interface HassLike {
  language?: string;
  locale?: { language: string; time_format?: string; number_format?: string; first_weekday?: string };
  /** `theme` is the instance default, `themes` the loaded theme names (public frontend state). */
  themes?: { darkMode?: boolean; theme?: string; themes?: Record<string, unknown> };
  /** The theme the user picked in their profile, if any. */
  selectedTheme?: { theme?: string } | null;
  user?: { is_admin: boolean; name?: string };
  connected?: boolean;
  connection?: {
    subscribeMessage<T>(cb: (msg: T) => void, msg: Record<string, unknown>): Promise<() => Promise<void> | void>;
    sendMessagePromise<T>(msg: Record<string, unknown>): Promise<T>;
  };
  callWS?<T>(msg: Record<string, unknown>): Promise<T>;
  auth?: { data?: { access_token?: string }; accessToken?: string; refreshAccessToken?(): Promise<void> };
}
