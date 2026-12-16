import { useEffect, useState } from "react";
import { classSharingService, errorMessage } from "../../services";
import { defaultClassSharing, sharingForClass, validateClassSharing } from "../../domain/classSharing";
import type { ClassSharing } from "../../domain/classSharing";
import type { StudentIdentity } from "../../domain/types";
function SharingRow({ initial, service, onSaved }: { initial: ClassSharing; service: typeof classSharingService; onSaved: (item: ClassSharing) => void }) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = JSON.stringify(initial) !== JSON.stringify(draft);
  const label = `${initial.subject} ${initial.section}`;
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { onSaved(await service.save(validateClassSharing(draft))); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <form className="class-sharing-row" onSubmit={save}><strong>{initial.subject}<span>{initial.section}</span></strong><fieldset disabled={busy}>
    <label className="sharing-switch"><input role="switch" type="checkbox" aria-label={`Allow student progress reports for ${label}`} checked={draft.reportsEnabled} onChange={event => setDraft({ ...draft, reportsEnabled: event.target.checked })} /><span>Student progress reports <b>{draft.reportsEnabled ? "On" : "Off"}</b></span></label>
    <label className="sharing-switch"><input role="switch" type="checkbox" aria-label={`Publish leaderboard for ${label}`} checked={draft.leaderboardEnabled} onChange={event => setDraft({ ...draft, leaderboardEnabled: event.target.checked })} /><span>Publish class leaderboard <b>{draft.leaderboardEnabled ? "On" : "Off"}</b></span></label>
    <label className="sharing-count">Students shown<input aria-label={`Number of leaderboard students for ${label}`} disabled={!draft.leaderboardEnabled} type="number" min="1" max="100" step="1" required value={draft.leaderboardCount} onChange={event => setDraft({ ...draft, leaderboardCount: event.target.value === "" ? 0 : Number(event.target.value) })} /></label>
    <button disabled={!dirty} aria-label={`Save sharing for ${label}`} type="submit">{busy ? "Saving…" : "Save sharing"}</button>
  </fieldset>{error && <p className="feedback feedback--error" role="alert">{error}</p>}</form>;
}
export default function ClassSharingControls({ students, service = classSharingService }: { students: StudentIdentity[]; service?: typeof classSharingService }) {
  const [settings, setSettings] = useState<ClassSharing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    service.list().then(data => { if (active) setSettings(data); }).catch(cause => { if (active) setError(errorMessage(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [service, retry]);
  const classes = [...new Map(students.filter(item => item.subject && item.section).map(item => [JSON.stringify([item.subject, item.section]), defaultClassSharing(item.subject!, item.section!)])).values()].sort((a, b) => a.section.localeCompare(b.section, undefined, { numeric: true }) || a.subject.localeCompare(b.subject));
  return <section className="class-sharing-card"><div className="section-heading"><div><h2>Student sharing</h2><p>Both switches start off for every class. Shared reports contain only that student’s results. Published leaderboards show names only to signed-in students and teachers.</p></div><button onClick={() => { setLoading(true); setError(""); setRetry(value => value + 1); }}>Reload sharing settings</button></div>
    {loading ? <p role="status">Loading sharing settings…</p> : error ? <p className="feedback feedback--error" role="alert">{error}</p> : !classes.length ? <p>Add a student with a subject and class to configure sharing.</p> : classes.map(item => { const current = sharingForClass(settings, item.subject, item.section); return <SharingRow key={`${item.subject}-${item.section}-${current.revision}`} initial={current} service={service} onSaved={saved => { setSettings(previous => [...previous.filter(value => value.subject !== saved.subject || value.section !== saved.section), saved]); setMessage(`Sharing saved for ${saved.subject} · ${saved.section}.`); }} />; })}
    {message && <p className="feedback feedback--success" role="status">{message}</p>}
  </section>;
}
