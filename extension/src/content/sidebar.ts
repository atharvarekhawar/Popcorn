// Injects the fixed right-hand panel (an iframe of the extension's sidebar.html) and shrinks
// the page so the video isn't covered. Collapsible to a small tab.
import type { ServiceId } from "../../../shared/protocol";

export const PANEL_WIDTH = 340;
const HOST_ID = "popcorn-sidebar-host";
const STYLE_ID = "popcorn-page-style";

// Per-site rules that move fixed-position, full-width layers out from under the panel.
// These are verified and extended in each adapter milestone.
const SITE_CSS: Record<ServiceId, string> = {
  youtube: `
    html.popcorn-open #masthead-container, html.popcorn-open ytd-app #masthead-container,
    html.popcorn-open tp-yt-app-drawer, html.popcorn-open ytd-miniplayer { right: ${PANEL_WIDTH}px !important; }
  `,
  netflix: `
    html.popcorn-open .watch-video, html.popcorn-open .watch-video--player-view,
    html.popcorn-open [data-uia="video-canvas"] { width: calc(100vw - ${PANEL_WIDTH}px) !important; right: auto !important; }
  `,
  prime: `
    html.popcorn-open .webPlayerSDKContainer, html.popcorn-open #dv-web-player,
    html.popcorn-open .dv-player-fullscreen { width: calc(100vw - ${PANEL_WIDTH}px) !important; right: auto !important; }
  `,
  unknown: "",
};

const BASE_CSS = `
  html.popcorn-open { width: calc(100% - ${PANEL_WIDTH}px) !important; min-width: 0 !important; overflow-x: hidden !important; }
`;

export class Sidebar {
  private host: HTMLElement | null = null;
  private frame: HTMLIFrameElement | null = null;
  private tab: HTMLButtonElement | null = null;
  collapsed = false;

  constructor(private service: ServiceId, private channel: string, private onCollapse: (c: boolean) => void) {}

  get mounted() {
    return !!this.host?.isConnected;
  }

  mount() {
    if (this.mounted) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = BASE_CSS + SITE_CSS[this.service];
    (document.head ?? document.documentElement).appendChild(style);

    const host = document.createElement("div");
    host.id = HOST_ID;
    // Shadow root keeps the page's CSS out of our panel.
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .panel { position: fixed; top: 0; right: 0; width: ${PANEL_WIDTH}px; height: 100vh; z-index: 2147483647;
                 background: #17161C; box-shadow: -2px 0 12px rgba(0,0,0,.4); display: flex; }
        .panel.collapsed { display: none; }
        iframe { border: 0; width: 100%; height: 100%; color-scheme: dark; }
        .tab { position: fixed; top: 50%; right: 0; transform: translateY(-50%); z-index: 2147483647; display: none;
               background: #7C5CFF; color: #fff; border: 0; border-radius: 8px 0 0 8px; padding: 10px 8px;
               font: 600 18px system-ui, sans-serif; cursor: pointer; }
        .tab.show { display: block; }
        .badge { position: absolute; top: -6px; left: -6px; min-width: 18px; height: 18px; padding: 0 5px; box-sizing: border-box;
                 border-radius: 9px; background: #E5484D; color: #fff; font: 700 11px/18px system-ui, sans-serif; text-align: center; }
        .badge[hidden] { display: none; }
        .tab:focus-visible { outline: 2px solid #F2F0F7; outline-offset: 2px; }
      </style>
      <div class="panel"></div>
      <button class="tab" aria-label="Open Popcorn sidebar" title="Open Popcorn">🍿<span class="badge" hidden></span></button>
    `;
    const panel = shadow.querySelector<HTMLDivElement>(".panel")!;
    const frame = document.createElement("iframe");
    frame.src = chrome.runtime.getURL(`sidebar.html?ch=${this.channel}`);
    frame.allow = "camera; microphone; autoplay; clipboard-write";
    frame.title = "Popcorn watch party";
    panel.appendChild(frame);
    const tab = shadow.querySelector<HTMLButtonElement>(".tab")!;
    tab.addEventListener("click", () => this.setCollapsed(false));

    // Keys typed in the panel must never reach player shortcuts. Events inside the iframe don't bubble
    // into the page, but stop anything that targets the host itself just in case.
    for (const t of ["keydown", "keyup", "keypress"]) host.addEventListener(t, (e) => e.stopPropagation(), true);

    this.host = host;
    this.frame = frame;
    this.tab = tab;
    this.attach();
    this.setCollapsed(false);
  }

  // Keep the panel inside the fullscreen element, if any (otherwise it disappears in fullscreen).
  attach() {
    if (!this.host) return;
    const parent = (document.fullscreenElement as HTMLElement | null) ?? document.documentElement;
    if (this.host.parentElement !== parent) parent.appendChild(this.host);
  }

  setBadge(count: number) {
    const badge = this.tab?.querySelector<HTMLSpanElement>(".badge");
    if (!badge || !this.tab) return;
    badge.hidden = count <= 0;
    badge.textContent = count > 99 ? "99+" : String(count);
    this.tab.setAttribute("aria-label", count > 0 ? `Open Popcorn sidebar, ${count} unread` : "Open Popcorn sidebar");
  }

  setCollapsed(collapsed: boolean) {
    this.collapsed = collapsed;
    const panel = this.frame?.parentElement;
    panel?.classList.toggle("collapsed", collapsed);
    this.tab?.classList.toggle("show", collapsed);
    document.documentElement.classList.toggle("popcorn-open", !collapsed);
    window.dispatchEvent(new Event("resize"));
    this.onCollapse(collapsed);
  }

  unmount() {
    this.host?.remove();
    document.getElementById(STYLE_ID)?.remove();
    document.documentElement.classList.remove("popcorn-open");
    window.dispatchEvent(new Event("resize"));
    this.host = this.frame = this.tab = null;
  }
}
