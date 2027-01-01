// Runs in the page's own JavaScript world (manifest "world": "MAIN") at document_start, before the
// site's scripts, on every supported site. It keeps the player beside the Popcorn panel:
//
// 1. Width: while the panel is open (the content script puts `popcorn-open` on <html>), the page is
//    told the window is PANEL_WIDTH narrower, so players that size themselves from `innerWidth`
//    fit the space left of the panel instead of running under it.
// 2. Fullscreen: when the site asks to fullscreen its player while the panel is there (open or collapsed), the whole page
//    goes fullscreen instead (plan: "make the page wrapper fullscreen, not only the video"), and
//    the player is pinned to the left part of the screen by CSS. The site still sees its own
//    element as `document.fullscreenElement`, so its controls and Esc behave normally. The panel
//    never moves in the DOM (moving an iframe reloads it, which would drop the party and call).
//
// No data leaves the page; it only reads a class on <html> and sets attributes for our CSS.
(() => {
  const PANEL_WIDTH = 340;
  const root = () => document.documentElement;
  const panelOpen = () => !!document.documentElement?.classList.contains("popcorn-open");
  // Mounted (open or collapsed to its tab): fullscreen keeps the page wrapper, so the tab stays reachable.
  const mounted = () => !!document.documentElement?.classList.contains("popcorn-mounted");

  // ---- 1. width ------------------------------------------------------------------------------
  const innerWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
  if (innerWidth?.get && innerWidth.configurable) {
    const get = innerWidth.get;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      enumerable: innerWidth.enumerable,
      get(this: Window) {
        const w = get.call(this) as number;
        return panelOpen() ? Math.max(320, w - PANEL_WIDTH) : w;
      },
      set: innerWidth.set,
    });
  }
  const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");
  if (clientWidth?.get) {
    const get = clientWidth.get;
    Object.defineProperty(Element.prototype, "clientWidth", {
      configurable: true,
      enumerable: clientWidth.enumerable,
      get(this: Element) {
        const w = get.call(this) as number;
        // For <html>, clientWidth means the viewport width, not the element's (narrowed) width.
        return this === document.documentElement && panelOpen() ? Math.max(320, w - PANEL_WIDTH) : w;
      },
    });
  }

  // ---- 2. fullscreen -------------------------------------------------------------------------
  let target: Element | null = null; // the element the site wanted fullscreen

  const realFsElement = Object.getOwnPropertyDescriptor(Document.prototype, "fullscreenElement")?.get;
  const realRequest = Element.prototype.requestFullscreen;
  if (!realFsElement || !realRequest) return;

  const clear = () => {
    target?.removeAttribute("data-popcorn-fs");
    root()?.removeAttribute("data-popcorn-fs-active");
    target = null;
  };

  function redirect(this: Element, options?: FullscreenOptions): Promise<void> {
    const html = root();
    if (this === html || !mounted()) return realRequest.call(this, options);
    clear();
    target = this;
    this.setAttribute("data-popcorn-fs", "");
    html.setAttribute("data-popcorn-fs-active", "");
    return realRequest.call(html, options).catch((e: unknown) => {
      clear();
      throw e;
    });
  }
  Element.prototype.requestFullscreen = redirect;
  // Older prefixed names some players still call.
  const proto = Element.prototype as unknown as Record<string, unknown>;
  for (const name of ["webkitRequestFullscreen", "webkitRequestFullScreen"]) {
    if (typeof proto[name] === "function") {
      proto[name] = function (this: Element) {
        void redirect.call(this).catch(() => {});
      };
    }
  }

  // The site sees its own element as the fullscreen one.
  const reported = function (this: Document) {
    const el = realFsElement.call(this) as Element | null;
    return el && el === root() && target ? target : el;
  };
  for (const name of ["fullscreenElement", "webkitFullscreenElement", "webkitCurrentFullScreenElement"]) {
    const d = Object.getOwnPropertyDescriptor(Document.prototype, name);
    if (d?.configurable) Object.defineProperty(Document.prototype, name, { configurable: true, enumerable: d.enumerable, get: reported });
  }

  // Entering/leaving fullscreen. Registered before any site listener.
  document.addEventListener("fullscreenchange", () => {
    const el = realFsElement.call(document) as Element | null;
    if (!el) clear(); // left fullscreen (Esc, the site's button): tidy up
    // Some sites (YouTube) fullscreen the whole page themselves: use the same beside-the-panel layout.
    else if (el === root() && mounted()) root().setAttribute("data-popcorn-fs-active", "");
    window.dispatchEvent(new Event("resize"));
  }, true);
})();
