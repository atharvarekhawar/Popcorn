// First run (and "Edit profile"): name, avatar, optional access code.
import { useState } from "react";
import { ACCESS_CODE_RE, AVATARS, type Profile } from "../../../shared/protocol";
import { setDiagnostics, useDiagnostics } from "../lib/diagnostics";
import { Button, Screen } from "./ui";

export default function Onboarding({ initial, onSave, onCancel }: { initial: Profile | null; onSave: (p: Profile) => void; onCancel?: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [avatar, setAvatar] = useState(initial?.avatar ?? AVATARS[0]);
  const [code, setCode] = useState(initial?.accessCode ?? "");
  const codeOk = code === "" || ACCESS_CODE_RE.test(code);
  const diagnostics = useDiagnostics();
  const ok = name.trim().length >= 1 && name.trim().length <= 32 && codeOk;

  return (
    <Screen title={initial ? "Edit profile" : "Welcome to Popcorn 🍿"}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onSave({ name: name.trim(), avatar, accessCode: code });
        }}
      >
        <div className="space-y-1">
          <label htmlFor="name" className="text-xs text-muted">Your name</label>
          <input id="name" maxLength={32} autoFocus value={name} onChange={(e) => setName(e.target.value)}
            className="w-full rounded-md bg-raised px-3 py-2" placeholder="e.g. Asha" />
        </div>

        <fieldset className="space-y-1">
          <legend className="text-xs text-muted">Avatar</legend>
          <div className="grid grid-cols-6 gap-1.5">
            {AVATARS.map((a) => (
              <button type="button" key={a} aria-label={`Avatar ${a}`} aria-pressed={a === avatar} onClick={() => setAvatar(a)}
                className={`rounded-md py-1.5 text-xl ${a === avatar ? "bg-accent/30 ring-2 ring-accent" : "bg-raised hover:brightness-125"}`}>
                {a}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="space-y-1">
          <label htmlFor="code" className="text-xs text-muted">Access code <span className="text-muted/70">(only needed to start a party)</span></label>
          <input id="code" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value.trim())}
            className="w-full rounded-md bg-raised px-3 py-2" placeholder="Leave empty if you're joining a friend" />
          {!codeOk && <p className="text-xs text-danger">Access codes are 20+ letters, digits, - or _.</p>}
        </div>

        {initial && (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={diagnostics} onChange={(e) => setDiagnostics(e.target.checked)} className="accent-accent" />
            Show diagnostics tab (for troubleshooting the video player)
          </label>
        )}

        <div className="flex gap-2">
          <Button type="submit" variant="primary" className="flex-1" disabled={!ok}>Save</Button>
          {onCancel && <Button type="button" onClick={onCancel}>Cancel</Button>}
        </div>
      </form>
    </Screen>
  );
}
