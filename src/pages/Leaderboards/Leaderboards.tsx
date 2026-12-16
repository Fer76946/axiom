import { useEffect, useState } from "react";
import { useAuth } from "../../contexts/useAuth";
import { errorMessage, leaderboardsService } from "../../services";
import type { ClassLeaders, Semester } from "../../domain/gradebook";
import StudentName from "../../components/Students/StudentName";
import "./Leaderboards.css";
export default function Leaderboards({ load }: { load?: (semester: Semester) => Promise<ClassLeaders[]> }) {
  const { studentSession } = useAuth();
  const [semester, setSemester] = useState<Semester>("1");
  const [classes, setClasses] = useState<ClassLeaders[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    const request = load ? load(semester) : leaderboardsService.get(semester, studentSession?.token);
    request.then(items => { if (active) setClasses(items); }).catch(cause => { if (active) setError(errorMessage(cause)); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [semester, load, studentSession?.token, retry]);
  return <section className="leaderboards-page"><div className="leaderboards-heading"><div><p className="eyebrow">Celebrate progress</p><h1>Leader Boards</h1><p>Class leaders shared by your teachers. Names only.</p></div><label>Semester<select value={semester} onChange={event => { setSemester(event.target.value as Semester); setBusy(true); setClasses([]); setError(""); }}><option value="1">1st Semester</option><option value="2">2nd Semester</option></select></label></div>
    {busy && <p role="status">Loading class leaders…</p>}{error && <p className="feedback feedback--error" role="alert">{error}<button onClick={() => { setError(""); setBusy(true); setRetry(value => value + 1); }}>Retry</button></p>}
    {!busy && !error && !classes.length && <p>No class leaderboards are enabled yet. Your teacher controls sharing and how many names are shown.</p>}
    <div className="leaderboards-cards">{classes.map(item => <article className="leaderboard-card" key={JSON.stringify([item.subject, item.section])}><p className="eyebrow">{item.subject || "Class"}</p><h2>{item.section || "Unassigned"}</h2>{item.students.length ? <ol>{item.students.map(student => <li key={student.rank}><span className={`leader-rank leader-rank-${student.rank}`} aria-label={`Rank ${student.rank}`}>{student.rank}</span><StudentName name={student.name} /></li>)}</ol> : <p>No graded work for this semester yet.</p>}</article>)}</div>
    <p className="gb-help">Based on saved semester gradebooks. Tied results are ordered by name.</p>
  </section>;
}
