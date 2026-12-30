// Pick camera, microphone and speaker.
import { useDevices } from "@daily-co/daily-react";
import { useEffect, useRef } from "react";

export function DeviceMenu({ onClose }: { onClose: () => void }) {
  const d = useDevices();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown, true);
    };
  }, [onClose]);

  const row = (label: string, devices: { device: MediaDeviceInfo; selected: boolean }[], set: (id: string) => Promise<void>) => (
    <label className="block space-y-0.5">
      <span className="text-[11px] text-muted">{label}</span>
      <select
        className="w-full rounded bg-panel px-1.5 py-1 text-xs"
        value={devices.find((x) => x.selected)?.device.deviceId ?? ""}
        onChange={(e) => void set(e.target.value)}
        disabled={devices.length === 0}
      >
        {devices.length === 0 && <option value="">Not available</option>}
        {devices.map((x) => (
          <option key={x.device.deviceId} value={x.device.deviceId}>{x.device.label || `${label} ${x.device.deviceId.slice(0, 4)}`}</option>
        ))}
      </select>
    </label>
  );

  return (
    <div ref={box} role="dialog" aria-label="Call devices" className="absolute bottom-full right-0 z-30 mb-2 w-60 space-y-2 rounded-lg bg-raised p-3 shadow-2xl ring-1 ring-white/10">
      {row("Camera", d.cameras, d.setCamera)}
      {row("Microphone", d.microphones, d.setMicrophone)}
      {row("Speaker", d.speakers, d.setSpeaker)}
    </div>
  );
}
