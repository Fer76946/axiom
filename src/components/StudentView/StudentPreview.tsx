import { useEffect, useRef, useState } from "react";
import type { StudentExperience } from "../../domain/types";
import { errorMessage } from "../../services";
import StudentView from "./StudentView";
export default function StudentPreview({ studentId, load, onClose, leaderboardsHref = "/leaderboards" }: { studentId: string; load: (id: string) => Promise<StudentExperience>; onClose: () => void; leaderboardsHref?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<StudentExperience | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    load(studentId).then(result => { if (active) setData(result); }).catch(cause => { if (active) setError(errorMessage(cause)); });
    return () => { active = false; };
  }, [studentId, load]);
  return <dialog ref={dialog} className="student-preview-dialog" onCancel={onClose} aria-labelledby="student-preview-title">
    <div className="student-preview-header"><div><h2 id="student-preview-title">Student view preview</h2><p>You remain signed in as a teacher. Sharing controls apply exactly as they do for the student.</p><p>To test login itself, copy this student’s access code and use Student Sign In in a private browser window.</p></div><button aria-label="Close student preview" onClick={onClose}>×</button></div>
    {error && <p role="alert">{error}</p>}{!data && !error && <p role="status">Loading student view…</p>}{data && <StudentView experience={data} leaderboardsHref={leaderboardsHref} />}
  </dialog>;
}
