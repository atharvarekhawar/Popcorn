// Runs in the page's MAIN world on netflix.com. For the spike it only reports whether the
// (undocumented) player API is reachable. The real bridge arrives in Milestone 5.
type NetflixGlobal = {
  appContext?: { state?: { playerApp?: { getAPI?: () => { videoPlayer?: { getAllPlayerSessionIds?: () => string[] } } } } };
};

function probe() {
  try {
    const nf = (window as unknown as { netflix?: NetflixGlobal }).netflix;
    const vp = nf?.appContext?.state?.playerApp?.getAPI?.().videoPlayer;
    const ids = vp?.getAllPlayerSessionIds?.() ?? [];
    console.log("[popcorn:netflix-main] player API", vp ? "found" : "missing", "sessions:", ids);
  } catch (e) {
    console.warn("[popcorn:netflix-main] probe failed", e);
  }
}
setTimeout(probe, 5000);
