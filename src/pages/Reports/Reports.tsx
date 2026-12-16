import { useEffect, useState } from "react";
import { gradebookService, errorMessage } from "../../services";
import { gradebookAverage, gradebookLetter, bookSemester, semesterLabel } from "../../domain/gradebook";
import type { GradebookDocument, GradebookSummary, Semester } from "../../domain/gradebook";
import { categoryBreakdown } from "../../domain/gradebookReports";
import StudentName from "../../components/Students/StudentName";
import "./Reports.css";
const percent = (value: number | null) => value === null ? "Not graded" : `${value.toFixed(1)}%`;
export default function Reports({ service = gradebookService, studentMode = false }: { service?: Pick<typeof gradebookService, "list" | "get">; studentMode?: boolean }) {
  const [books, setBooks] = useState<GradebookSummary[]>([]);
  const [book, setBook] = useState<GradebookDocument | null>(null);
  const [semester, setSemester] = useState<Semester>("1");
  const [studentId, setStudentId] = useState("");
  const [kind, setKind] = useState("student");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    service.list().then(async items => {
      if (!active) return; setBooks(items);
      if (studentMode && items.length) {
        const first = items.find(item => bookSemester(item) === "1") ?? items[0];
        const next = await service.get(first.id);
        if (active) { setSemester(bookSemester(first)); setBook(next); setStudentId(next.data.students[0]?.id ?? ""); }
      }
    }).catch(cause => { if (active) setError(errorMessage(cause)); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [service, studentMode]);
  async function choose(id: string) {
    setBusy(true); setError(""); setBook(null);
    try { const next = await service.get(id); setBook(next); setStudentId(next.data.students[0]?.id ?? ""); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  const data = book?.data;
  const student = data?.students.find(item => item.id === studentId);
  const average = data && student ? gradebookAverage(data, student.id) : null;
  const categories = data && student ? categoryBreakdown(data, student.id) : [];
  const assignments = data ? [...data.assignments].sort((a, b) => a.date.localeCompare(b.date)) : [];
  const summary = data?.students.map(item => ({ ...item, average: gradebookAverage(data, item.id), graded: data.assignments.filter(assignment => typeof data.scores[item.id]?.[assignment.id] === "number" || data.scores[item.id]?.[assignment.id] === "M").length, missing: data.assignments.filter(assignment => data.scores[item.id]?.[assignment.id] === "M").length })) ?? [];
  const graded = summary.filter(item => item.average !== null);
  const classAverage = graded.length ? graded.reduce((sum, item) => sum + item.average!, 0) / graded.length : null;
  return <section className="reports-page">
    <div className="reports-controls"><p className="eyebrow">{studentMode ? "Your progress" : "Teacher workspace"}</p><h1>{studentMode ? "My progress report" : "Reports"}</h1><p>{studentMode ? "Your teacher’s shared semester report. Choose Save as PDF in the print window." : "Print student progress reports or a class summary. Choose Save as PDF in the print window."}</p>
      <div className="report-selectors"><label>Semester<select value={semester} onChange={event => { const next = event.target.value as Semester; setSemester(next); setBook(null); if (studentMode) { const match = books.find(item => bookSemester(item) === next); if (match) void choose(match.id); } }}><option value="1">1st Semester</option><option value="2">2nd Semester</option></select></label>
      <label>{studentMode ? "Progress report" : "Class gradebook"}<select value={book?.id ?? ""} disabled={busy} onChange={event => void choose(event.target.value)}><option value="">Choose a saved gradebook</option>{books.filter(item => bookSemester(item) === semester).map(item => <option key={item.id} value={item.id}>{item.title}{item.classSection ? ` · ${item.classSection}` : ""}</option>)}</select></label>
      {!studentMode && <label>Report type<select value={kind} onChange={event => setKind(event.target.value)}><option value="student">Student progress report</option><option value="class">Class summary report</option></select></label>}
      {data && !studentMode && kind === "student" && <label>Student<select value={studentId} onChange={event => setStudentId(event.target.value)}>{data.students.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <button className="gb-primary" disabled={busy || !data || (kind === "student" && !student)} onClick={() => window.print()}>Print / Save PDF</button></div>
      <p className="gb-help">{studentMode ? "Only reports shared by your teacher appear here." : "Reports use saved gradebooks. Save current edits in Gradebook before generating a report."}</p>
    </div>
    {error && <p className="feedback feedback--error" role="alert">{error}</p>}{busy && <p role="status">Loading report data…</p>}
    {!data && !busy && <p>{studentMode ? "No shared progress report is available for this semester yet." : "Select a saved class gradebook to preview a report."}</p>}
    {data && <article className="report-output">
      <div className="report-heading"><div><p>AXIOM · {kind === "student" ? "Student progress report" : "Class summary report"}</p><h2>{kind === "student" && student ? <StudentName name={student.name} /> : `${data.classSection || "All classes"} · ${data.title}`}</h2><p>{data.title} · {semesterLabel(bookSemester(data))}{student?.section && kind === "student" ? ` · ${student.section}` : ""}</p></div><div className="report-overall"><strong>{percent(kind === "student" ? average : classAverage)}</strong><span>{gradebookLetter(kind === "student" ? average : classAverage)}</span></div></div>
      <p className="report-meta">{data.method === "weighted" ? "Weighted categories" : "Total points"} · Generated {new Date().toLocaleDateString()}</p>
      {kind === "student" && student ? <>
        <table><thead><tr><th>Date</th><th>Assignment</th><th>Category</th><th>Points</th><th>Possible</th></tr></thead><tbody>{assignments.map(item => { const score = data.scores[student.id]?.[item.id]; return <tr key={item.id}><td>{item.date}</td><td>{item.title}</td><td>{data.categories.find(category => category.id === item.categoryId)?.name}</td><td>{score === "EX" ? "X" : score === "M" ? "M (0)" : score ?? "—"}</td><td>{item.maxScore}</td></tr>; })}</tbody></table>
        <h3>Category breakdown</h3><table><thead><tr><th>Category</th><th>Weight</th><th>Points</th><th>Possible</th><th>Percent</th><th>Grade</th></tr></thead><tbody>{categories.map(item => <tr key={item.id}><td>{item.name}</td><td>{data.method === "weighted" ? `${item.weight}%` : "Points"}</td><td>{Number(item.earned.toFixed(2))}</td><td>{item.possible}</td><td>{percent(item.percent)}</td><td>{gradebookLetter(item.percent)}</td></tr>)}</tbody><tfoot><tr><th colSpan={2}>{semesterLabel(bookSemester(data))}</th><td>{Number(categories.reduce((sum, item) => sum + item.earned, 0).toFixed(2))}</td><td>{categories.reduce((sum, item) => sum + item.possible, 0)}</td><td>{percent(average)}</td><td>{gradebookLetter(average)}</td></tr></tfoot></table>
        <p>{summary.find(item => item.id === student.id)?.graded ?? 0} of {assignments.length} assignments graded · {summary.find(item => item.id === student.id)?.missing ?? 0} marked missing.</p>
      </> : <><p>{summary.length} students · {graded.length} with graded work · Class average {percent(classAverage)}</p><table><thead><tr><th>Student</th><th>Class</th><th>Average</th><th>Grade</th><th>Graded</th><th>Missing</th></tr></thead><tbody>{summary.sort((a, b) => a.section.localeCompare(b.section, undefined, { numeric: true }) || a.name.localeCompare(b.name)).map(item => <tr key={item.id}><th><StudentName name={item.name} /></th><td>{item.section}</td><td>{percent(item.average)}</td><td>{gradebookLetter(item.average)}</td><td>{item.graded}/{assignments.length}</td><td>{item.missing}</td></tr>)}</tbody></table></>}
      <p className="report-meta">Blank = ungraded · M = missing (zero) · X = excused (excluded). A ≥ 90% · B ≥ 80% · C ≥ 70% · D below 70%.</p>
    </article>}
  </section>;
}
