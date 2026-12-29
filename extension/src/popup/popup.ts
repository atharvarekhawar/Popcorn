import { NS, type ServiceId } from "../../../shared/protocol";

const statusEl = document.getElementById("status")!;
const btn = document.getElementById("toggle") as HTMLButtonElement;
const NAMES: Record<ServiceId, string> = { youtube: "YouTube", netflix: "Netflix", prime: "Prime Video", unknown: "" };

type Status = { service: ServiceId; open: boolean };

async function main() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  let st: Status;
  try {
    st = await chrome.tabs.sendMessage(tab.id, { ns: NS, type: "popup-status" });
  } catch {
    statusEl.textContent = "Open a YouTube, Netflix or Prime Video page to start a party. (If you just installed Popcorn, reload the page.)";
    return;
  }
  if (st.service === "unknown") {
    statusEl.textContent = "This page isn't a supported video page. Open YouTube, Netflix or Prime Video.";
    return;
  }
  const render = (open: boolean) => {
    statusEl.textContent = `${NAMES[st.service]} detected.`;
    btn.hidden = false;
    btn.textContent = open ? "Close sidebar" : "Start party";
    btn.className = open ? "secondary" : "";
  };
  render(st.open);
  btn.onclick = async () => {
    const open = !(btn.textContent === "Close sidebar");
    await chrome.tabs.sendMessage(tab.id!, { ns: NS, type: open ? "popup-open" : "popup-close" });
    render(open);
    if (open) window.close();
  };
}
main();
