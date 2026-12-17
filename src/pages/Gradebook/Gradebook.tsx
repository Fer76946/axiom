import { useCallback, useEffect, useRef, useState } from "react";
import { GradebookSaveQueue } from "../../domain/gradebookSaveQueue";
import { Link, useNavigate } from "react-router-dom";
import type { CSSProperties, FormEvent, KeyboardEvent, RefObject } from "react";
import { gradebookService, studentsService, errorMessage } from "../../services";
import StudentName from "../../components/Students/StudentName";
import { bookSemester, semesterLabel, emptyGradebook, withGradebookRoster, gradebookAverage, gradebookLetter, parseGradebookScore, validateGradebook } from "../../domain/gradebook";
import type { GradebookAssignment, GradebookData, GradebookScore, GradebookSummary, Semester } from "../../domain/gradebook";
import type { StudentIdentity } from "../../domain/types";
import "./Gradebook.css";

export type GradebookSource = {
  gradebooks: typeof gradebookService;
  roster: () => Promise<StudentIdentity[]>;
  manageRosterHref?: string;
};
const liveSource: GradebookSource = {
  gradebooks: gradebookService,
  roster: () => studentsService.exportStudents({}),
  manageRosterHref: "/teacher",
};

type Draft = { id: string; revision: number | null; data: GradebookData };
type Editor = { type: "settings" } | { type: "assignment"; assignment?: GradebookAssignment };
const percent = (value: number | null) => value === null ? "—" : `${value.toFixed(1)}%`;
const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; };
const rosterOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const scoreText = (value: GradebookScore | undefined) => value === "EX" ? "X" : String(value ?? "");

function AssignmentScroll({ gridRef, count }: { gridRef: RefObject<HTMLDivElement | null>; count: number }) {
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    function update() {
      const left = grid!.scrollLeft > 1;
      const right = grid!.scrollLeft + grid!.clientWidth < grid!.scrollWidth - 1;
      setEdges(previous => previous.left === left && previous.right === right ? previous : { left, right });
    }
    const observer = new ResizeObserver(update);
    observer.observe(grid);
    if (grid.firstElementChild) observer.observe(grid.firstElementChild);
    grid.addEventListener("scroll", update, { passive: true });
    update();
    return () => { observer.disconnect(); grid.removeEventListener("scroll", update); };
  }, [gridRef, count]);
  function scroll(direction: number) {
    const grid = gridRef.current;
    if (grid) grid.scrollBy({ left: direction * Math.max(108, grid.clientWidth - 400), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  return <div className="gb-scroll-controls">
    <span>Assignments <small>Scroll left or right to see more</small></span>
    <div><button type="button" aria-label="Scroll assignments left" aria-controls="gradebook-grid" disabled={!edges.left} onClick={() => scroll(-1)}>← <span>Earlier</span></button><button type="button" aria-label="Scroll assignments right" aria-controls="gradebook-grid" disabled={!edges.right} onClick={() => scroll(1)}><span>Later</span> →</button></div>
  </div>;
}

function ScoreCell({ value, max, name, onChange, onEdit, row, column }: {
  value: GradebookScore | undefined; max: number; name: string;
  onChange: (value: GradebookScore | undefined) => void; onEdit: () => void; row: number; column: number;
}) {
  const [raw, setRaw] = useState(scoreText(value));
  const [error, setError] = useState("");
  function commit() {
    try {
      const next = parseGradebookScore(raw, max);
      setRaw(scoreText(next));
      onChange(next);
      setError("");
    }
    catch (cause) { setError(errorMessage(cause)); }
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") { setRaw(scoreText(value)); setError(""); return; }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const rowDelta = event.key === "Enter" ? (event.shiftKey ? -1 : 1) : event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    const columnDelta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!rowDelta && !columnDelta) return;
    event.preventDefault();
    try {
      parseGradebookScore(raw, max);
      const grid = event.currentTarget.closest(".gb-grid-scroll");
      const next = grid?.querySelector<HTMLInputElement>(`[data-score-row="${row + rowDelta}"][data-score-column="${column + columnDelta}"]`);
      if (next) {
        next.focus({ preventScroll: true });
        next.select();
        next.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (event.key === "Enter") event.currentTarget.blur();
    } catch (cause) { setError(errorMessage(cause)); }
  }
  return <div className="gb-score-cell">
    <input aria-label={name} aria-invalid={!!error} aria-describedby={error ? `score-error-${row}-${column}` : undefined}
      data-committed-value={scoreText(value)} data-score-row={row} data-score-column={column} value={raw} placeholder="—" autoComplete="off" autoCapitalize="characters" spellCheck={false}
      className={value === "M" ? "gb-score--missing" : value === "EX" ? "gb-score--excused" : ""}
      onFocus={event => event.currentTarget.select()} onChange={event => { setRaw(event.target.value); setError(""); onEdit(); }} onBlur={commit} onKeyDown={navigate} />
    {error && <span className="gb-cell-error" role="alert" id={`score-error-${row}-${column}`}>{error}</span>}
  </div>;
}

function GradebookEditor({ editor, book, onApply, onClose }: { editor: Editor; book: GradebookData; onApply: (book: GradebookData) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [working, setWorking] = useState(() => structuredClone(book));
  const [assignment, setAssignment] = useState<GradebookAssignment>(() => editor.type === "assignment" && editor.assignment ? { ...editor.assignment } : { id: crypto.randomUUID(), title: "", date: today(), categoryId: book.categories[0].id, maxScore: 100 });
  const [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { previous?.focus(); };
  }, []);
  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      let next = working;
      if (editor.type === "assignment") {
        next = { ...book, assignments: editor.assignment ? book.assignments.map(item => item.id === assignment.id ? assignment : item) : [...book.assignments, assignment] };
      }
      onApply(validateGradebook(next));
      onClose();
    } catch (cause) { setError(errorMessage(cause)); }
  }
  function remove() {
    if (editor.type === "assignment" && editor.assignment && window.confirm(`Delete “${editor.assignment.title}” and all its scores?`)) {
      const assignmentId = editor.assignment.id;
      const scores = Object.fromEntries(Object.entries(book.scores).map(([id, row]) => [id, Object.fromEntries(Object.entries(row).filter(([key]) => key !== assignmentId))]));
      onApply({ ...book, assignments: book.assignments.filter(item => item.id !== assignmentId), scores }); onClose();
    }
  }
  const title = editor.type === "settings" ? "Gradebook settings" : editor.assignment ? "Edit assignment" : "Add assignment";
  return <dialog ref={dialog} className="gb-dialog" aria-labelledby="gb-dialog-title" onCancel={onClose}>
    <form onSubmit={submit}>
      <div className="gb-dialog-heading"><h2 id="gb-dialog-title">{title}</h2><button type="button" aria-label="Close editor" onClick={onClose}>×</button></div>
      {editor.type === "settings" && <>
        <label>Gradebook name<input autoFocus required maxLength={120} value={working.title} onChange={e => setWorking({ ...working, title: e.target.value })} /></label>
        <p className="gb-help">{semesterLabel(bookSemester(book))} · {book.classSection || "All classes"}. Use the class and semester selectors to open another gradebook.</p>
        <label>Calculate grades using<select value={working.method} onChange={e => setWorking({ ...working, method: e.target.value as GradebookData["method"] })}><option value="points">Total points</option><option value="weighted">Weighted categories</option></select></label>
        <p className="gb-help">Total points: earned points ÷ possible points. Weighted: each category’s points average × its weight. Categories with no graded work are excluded and remaining weights are normalized.</p>
        <div className="gb-category-heading"><strong>Categories</strong><span>Weight %</span></div>
        {working.categories.map((category, index) => <div className="gb-category-row" key={category.id}>
          <input aria-label={`Category ${index + 1} name`} required maxLength={120} value={category.name} onChange={e => setWorking({ ...working, categories: working.categories.map(item => item.id === category.id ? { ...item, name: e.target.value } : item) })} />
          <input aria-label={`${category.name} weight`} type="number" required min="0" max="100" step="any" value={category.weight} onChange={e => setWorking({ ...working, categories: working.categories.map(item => item.id === category.id ? { ...item, weight: Number(e.target.value) } : item) })} />
          <button type="button" aria-label={`Remove ${category.name}`} disabled={working.categories.length === 1 || working.assignments.some(item => item.categoryId === category.id)} onClick={() => setWorking({ ...working, categories: working.categories.filter(item => item.id !== category.id) })}>×</button>
        </div>)}
        <button type="button" disabled={working.categories.length >= 20} onClick={() => setWorking({ ...working, categories: [...working.categories, { id: crypto.randomUUID(), name: "New category", weight: 0 }] })}>+ Category</button>
        <p className="gb-help">Weight total: {working.categories.reduce((sum, item) => sum + item.weight, 0)}%. Weighted grading requires 100%. Categories in use cannot be removed.</p>
      </>}
      {editor.type === "assignment" && <>
        <label>Assignment title<input autoFocus required maxLength={120} value={assignment.title} onChange={e => setAssignment({ ...assignment, title: e.target.value })} /></label>
        <div className="gb-form-pair"><label>Date<input type="date" required value={assignment.date} onChange={e => setAssignment({ ...assignment, date: e.target.value })} /></label>
        <label>Points possible<input type="number" required min="0.01" max="100000" step="any" value={assignment.maxScore} onChange={e => setAssignment({ ...assignment, maxScore: Number(e.target.value) })} /></label></div>
        <label>Category<select value={assignment.categoryId} onChange={e => setAssignment({ ...assignment, categoryId: e.target.value })}>{book.categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <p className="gb-help">Changing points possible recalculates averages. Existing scores must fit the new maximum.</p>
      </>}
      {error && <p className="feedback feedback--error" role="alert">{error}</p>}
      <div className="gb-dialog-actions">
        {(editor.type === "assignment" && editor.assignment) && <button type="button" className="gb-danger" onClick={remove}>Delete</button>}
        <button type="button" onClick={onClose}>Cancel</button><button className="gb-primary" type="submit">Apply changes</button>
      </div>
    </form>
  </dialog>;
}

export default function Gradebook({ source = liveSource }: { source?: GradebookSource }) {
  const [books, setBooks] = useState<GradebookSummary[]>([]);
  const [draft, updateDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const editVersion = useRef(0);
  const rawEditPending = useRef(false);
  const replayingLeave = useRef(false);
  const navigate = useNavigate();
  const setDraft = useCallback((value: Draft | null | ((current: Draft | null) => Draft | null)) => {
    const next = typeof value === "function" ? value(draftRef.current) : value;
    draftRef.current = next; updateDraft(next);
  }, []);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"class" | "name" | "grade">("class");
  const gridRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(220);
  const [generation, setGeneration] = useState(0);
  const [roster, setRoster] = useState<StudentIdentity[]>([]);
  const [subject, setSubject] = useState("");
  const [section, setSection] = useState("");
  const book = draft?.data;
  const [past, setPast] = useState<GradebookData[]>([]);
  const [future, setFuture] = useState<GradebookData[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [saveQueue] = useState(() => new GradebookSaveQueue(source.gradebooks.save));
  useEffect(() => { saveQueue.connect({
    saving: setSaving,
    saved: (job, saved) => {
      const current = draftRef.current;
      if (current?.id === job.id) {
        const sameData = JSON.stringify(current.data) === JSON.stringify(job.data);
        setDraft({ ...current, revision: saved.revision, data: sameData ? saved.data : current.data });
        if (editVersion.current === job.version && !rawEditPending.current && !gridRef.current?.querySelector('[aria-invalid="true"]')) setDirty(false);
        setError("");
        setSaveFailed(false);
      }
      const summary: GradebookSummary = { id: saved.id, title: saved.title, term: saved.term, revision: saved.revision, updatedAt: saved.updatedAt, semester: bookSemester(saved.data), classSubject: saved.data.classSubject ?? "", classSection: saved.data.classSection ?? "" };
      setBooks(previous => [summary, ...previous.filter(item => item.id !== saved.id)]);
    },
    error: (job, cause) => { if (draftRef.current?.id === job.id) { setSaveFailed(true); setDirty(true); setError(`${errorMessage(cause)} Your edits are kept here. Retry saving or reload the saved version to resolve a conflict.`); } },
  }); }, [saveQueue, setDraft]);
  useEffect(() => {
    let active = true;
    Promise.all([source.gradebooks.list(), source.roster()]).then(async ([items, currentRoster]) => {
      if (!active) return;
      setBooks(items);
      setRoster(currentRoster);
      if (items.length) {
        const first = await source.gradebooks.get(items[0].id);
        if (active) setDraft(first);
      } else {
        const first = currentRoster[0];
        const data = withGradebookRoster({ ...emptyGradebook(), title: first?.subject || "Class gradebook", classSubject: first?.subject ?? "", classSection: first?.section ?? "" }, currentRoster);
        setDraft({ id: crypto.randomUUID(), revision: null, data });
        setDirty(true);
      }
    }).catch(cause => { if (active) setError(errorMessage(cause)); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [generation, source, setDraft]);
  useEffect(() => {
    if (!dirty && !saving) return;
    function unload(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = ""; }
    function leave(event: MouseEvent) {
      if (replayingLeave.current) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>("a[href], button.login-button") : null;
      if (!target) return;
      if (saveQueue.pending) {
        event.preventDefault(); event.stopPropagation();
        void saveQueue.flush().then(() => {
          if (rawEditPending.current || gridRef.current?.querySelector('[aria-invalid="true"]')) { setError("Finish editing the current score before leaving."); return; }
          if (target instanceof HTMLAnchorElement) {
            const url = new URL(target.href);
            if (url.origin === window.location.origin) navigate(url.pathname + url.search + url.hash);
            else window.location.assign(url.href);
          } else { replayingLeave.current = true; target.click(); replayingLeave.current = false; }
        }).catch(() => setError("Changes have not been saved. Retry saving before leaving."));
      } else if (!window.confirm("Leave gradebook and discard unsaved changes?")) { event.preventDefault(); event.stopPropagation(); }
    }
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", leave, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", leave, true); };
  }, [dirty, saving, saveQueue, navigate]);
  function resetHistory() { setPast([]); setFuture([]); }
  function queueData(current: Draft) {
    try { saveQueue.enqueue({ ...current, data: validateGradebook(current.data), version: editVersion.current }); return true; }
    catch (cause) { setSaveFailed(true); setError(errorMessage(cause)); return false; }
  }
  function apply(data: GradebookData) {
    const current = draftRef.current;
    if (!current || JSON.stringify(data) === JSON.stringify(current.data)) return;
    setPast(previous => [...previous.slice(-99), current.data]); setFuture([]);
    const next = { ...current, data };
    editVersion.current++; setDraft(next); setDirty(true); setNotice(""); setSaveFailed(false);
    queueData(next);
  }
  function travel(direction: "undo" | "redo") {
    if (!draft || busy) return;
    const stack = direction === "undo" ? past : future;
    const next = stack.at(-1); if (!next) return;
    if (direction === "undo") { setPast(stack.slice(0, -1)); setFuture(current => [...current, draft.data]); }
    else { setFuture(stack.slice(0, -1)); setPast(current => [...current.slice(-99), draft.data]); }
    const current = draftRef.current; if (!current) return;
    const changed = { ...current, data: next }; editVersion.current++; rawEditPending.current = false; setDraft(changed); setDirty(true); setNotice(""); setError(""); queueData(changed);
  }
  useEffect(() => {
    function keys(event: globalThis.KeyboardEvent) {
      if (editor || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLElement && target.isContentEditable) {
        if (!(target instanceof HTMLInputElement) || !target.hasAttribute("data-score-row") || target.value !== target.dataset.committedValue) return;
      }
      event.preventDefault();
      document.getElementById(key === "y" || event.shiftKey ? "gradebook-redo" : "gradebook-undo")?.click();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [editor]);
  async function switchContext(semester: Semester, key: string) {
    if (!(await saveBeforeSwitch())) return;
    const [classSubject, classSection] = key ? JSON.parse(key) as string[] : ["", ""];
    const existing = books.find(item => bookSemester(item) === semester && (item.classSubject ?? "") === classSubject && (item.classSection ?? "") === classSection);
    if (existing) { await open(existing.id, true); return; }
    const data = withGradebookRoster({ ...emptyGradebook(), title: classSubject || "Class gradebook", term: semesterLabel(semester), semester, classSubject, classSection }, roster);
    setDraft({ id: crypto.randomUUID(), revision: null, data }); rawEditPending.current = false; resetHistory(); setDirty(true); setError(""); setNotice(""); setSearch(""); setSubject(""); setSection("");
  }
  async function saveBeforeSwitch() {
    if (!dirty && !saveQueue.pending) return true;
    return await save();
  }
  async function create() {
    if (!(await saveBeforeSwitch())) return;
    setDraft({ id: crypto.randomUUID(), revision: null, data: withGradebookRoster(emptyGradebook(), roster) });
    rawEditPending.current = false; resetHistory(); setDirty(true); setError(""); setNotice(""); setSearch(""); setEditor({ type: "settings" });
  }
  async function open(id: string, approved = false) {
    if (!id || (!approved && !(await saveBeforeSwitch()))) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (saveQueue.pending) { try { await saveQueue.flush(); } catch { if (!window.confirm("Reload saved data and discard the unsaved changes?")) return; saveQueue.discard(id); } }
      if (rawEditPending.current || gridRef.current?.querySelector('[aria-invalid="true"]')) { if (!window.confirm("Reload saved data and discard the unfinished score?")) return; }
      rawEditPending.current = false; setSaveFailed(false); setDraft(await source.gradebooks.get(id)); resetHistory(); setDirty(false); setSearch(""); setSubject(""); setSection(""); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function save() {
    const current = draftRef.current;
    if (!current) return false;
    if (gridRef.current?.querySelector('[aria-invalid="true"]') || rawEditPending.current) { setError("Correct or finish the highlighted score before saving."); return false; }
    setError(""); setSaveFailed(false);
    try {
      if (!saveQueue.pending && !queueData(current)) return false;
      await saveQueue.retry();
      return true;
    } catch { return false; }
  }
  async function deleteBook() {
    if (saveQueue.pending && !(await save())) return;
    const draft = draftRef.current;
    if (!draft || !window.confirm(`Delete “${draft.data.title}” and all its assignments and scores? Students will remain in the Axiom roster. This cannot be undone.`)) return;
    setBusy(true); setError("");
    try {
      if (draft.revision !== null) await source.gradebooks.delete(draft.id, draft.revision);
      setBooks(current => current.filter(item => item.id !== draft.id)); setDraft(null); rawEditPending.current = false; resetHistory(); setDirty(false); setNotice("Gradebook deleted.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  function setScore(studentId: string, assignmentId: string, value: GradebookScore | undefined) {
    const current = draftRef.current; if (!current) return;
    const wasEditing = rawEditPending.current; rawEditPending.current = false;
    if (current.data.scores[studentId]?.[assignmentId] === value) {
      if (wasEditing && saveQueue.pending) queueData(current);
      else if (wasEditing && current.revision !== null && !gridRef.current?.querySelector('[aria-invalid="true"]')) setDirty(false);
      return;
    }
    const row = { ...current.data.scores[studentId] };
    if (value === undefined) delete row[assignmentId]; else row[assignmentId] = value;
    apply({ ...current.data, scores: { ...current.data.scores, [studentId]: row } });
  }
  const averages = new Map(book?.students.map(student => [student.id, gradebookAverage(book, student.id)]));
  const scopedStudents = book?.students.filter(student => (!subject || student.subject === subject) && (!section || student.section === section)) ?? [];
  const subjects = [...new Set(book?.students.map(student => student.subject).filter((value): value is string => !!value))].sort();
  const sections = [...new Set(book?.students.filter(student => !subject || student.subject === subject).map(student => student.section).filter(Boolean))].sort(rosterOrder.compare);
  const allGrades = scopedStudents.map(student => averages.get(student.id) ?? null).filter((value): value is number => value !== null);
  const classAverage = allGrades.length ? allGrades.reduce((a, b) => a + b, 0) / allGrades.length : null;
  const students = scopedStudents.filter(student => student.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) || student.section.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).sort((a, b) => {
    const byName = rosterOrder.compare(a.name, b.name) || a.id.localeCompare(b.id);
    if (sort === "class") return rosterOrder.compare(a.section, b.section) || rosterOrder.compare(a.subject ?? "", b.subject ?? "") || byName;
    if (sort === "grade") return (averages.get(b.id) ?? -1) - (averages.get(a.id) ?? -1) || byName;
    return byName;
  });
  const classChoices = [...new Map(roster.map(student => [JSON.stringify([student.subject ?? "", student.section ?? ""]), `${student.subject || "No subject"} · ${student.section || "No class"}`])).entries()].sort((a, b) => rosterOrder.compare(a[1], b[1]));
  const classKey = book?.classSubject || book?.classSection ? JSON.stringify([book.classSubject ?? "", book.classSection ?? ""]) : "";
  return <section className="gradebook-page">
    <div className="gb-topbar"><div className="gb-page-heading"><div><p className="eyebrow">Teacher workspace</p><h1>Gradebook</h1></div></div>
    <div className="gb-book-bar"><label>Semester<select aria-label="Gradebook semester" disabled={busy} value={bookSemester(book ?? {})} onChange={event => void switchContext(event.target.value as Semester, classKey)}><option value="1">1st Semester</option><option value="2">2nd Semester</option></select></label>
      <label>Class gradebook<select aria-label="Class gradebook" disabled={busy} value={classKey} onChange={event => void switchContext(bookSemester(book ?? {}), event.target.value)}><option value="">All classes</option>{classChoices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label className="gb-book-select">Gradebook<select disabled={busy} value={draft?.id ?? ""} onChange={event => void open(event.target.value)}><option value="" disabled>Choose a gradebook</option>{draft && !books.some(item => item.id === draft.id) && <option value={draft.id}>{draft.data.title} · Unsaved</option>}{books.map(item => <option key={item.id} value={item.id}>{item.title}{item.term ? ` · ${item.term}` : ""}</option>)}</select></label>

    </div></div>
    {error && <div className="feedback feedback--error" role="alert"><p>{error}</p>{!book && <button onClick={() => { setBusy(true); setError(""); setGeneration(value => value + 1); }}>Retry</button>}</div>}
    {notice && <p className="feedback feedback--success" role="status">{notice}</p>}
    {busy && <p className="loading-state" role="status">{book ? "Saving or loading gradebook…" : "Loading gradebooks…"}</p>}
    {!book && !busy && <div className="gb-empty"><span className="gb-empty-icon" aria-hidden="true">▦</span><h2>A clear view of every grade</h2><p>Your current Axiom roster fills every gradebook automatically. Add assignments and enter scores directly in the grid.</p><button className="gb-primary" onClick={create}>Create your first gradebook</button></div>}
    {book && draft && <>
      <div className="gb-workspace" style={{ "--gb-header-height": `${headerHeight}px` } as CSSProperties}>
        <div className="gb-title-row"><div><p className="eyebrow">{book.term || "Class gradebook"}</p><h2>{book.title}</h2><p>{book.method === "points" ? "Total-points grading" : "Weighted-category grading"} · {book.students.length} students · {book.assignments.length} assignments</p></div>
          <div className="gb-save-area"><span className="count-badge">Autosave on</span><span role="status" className={dirty || saving || saveFailed ? "gb-unsaved" : "gb-saved"}>{saving ? "Saving…" : saveFailed ? "Save failed · edits kept" : dirty ? "Editing…" : "✓ Saved"}</span><button className="gb-primary" disabled={busy || saving || (!dirty && !saveFailed)} onClick={() => void save()}>{saveFailed ? "Retry save" : "Save now"}</button></div>
        </div>
        <fieldset disabled={busy} className="gb-tools"><button id="gradebook-undo" disabled={busy || !past.length} title="Undo (Ctrl/Cmd+Z)" onClick={() => travel("undo")}>↶ Undo</button><button id="gradebook-redo" disabled={busy || !future.length} title="Redo (Ctrl/Cmd+Shift+Z or Ctrl+Y)" onClick={() => travel("redo")}>↷ Redo</button><button onClick={() => setEditor({ type: "assignment" })} disabled={book.assignments.length >= 100}>+ Assignment</button>{source.manageRosterHref && <Link className="gb-roster-link" to={source.manageRosterHref}>Manage roster</Link>}<button onClick={() => setEditor({ type: "settings" })}>Settings</button><div className="gb-tools-spacer" /><button disabled={draft.revision === null} onClick={() => void open(draft.id, true)}>Reload saved</button><button className="gb-danger" onClick={() => void deleteBook()}>Delete gradebook</button></fieldset>
        <div className="gb-controls"><div className="gb-roster-filters"><label>Subject<select value={subject} onChange={event => { setSubject(event.target.value); setSection(""); }}><option value="">All subjects</option>{subjects.map(value => <option key={value} value={value}>{value}</option>)}</select></label><label>Class<select value={section} onChange={event => setSection(event.target.value)}><option value="">All classes</option>{sections.map(value => <option key={value} value={value}>{value}</option>)}</select></label></div>
        <div className="gb-grid-toolbar"><label><span className="sr-only">Find a student</span><input placeholder="Find a student or class…" value={search} onChange={event => setSearch(event.target.value)} /></label><label className="gb-sort">Sort students<select value={sort} onChange={event => setSort(event.target.value as typeof sort)}><option value="class">Class, then name</option><option value="name">Student name</option><option value="grade">Highest grade</option></select></label><div className="gb-average"><span>Class average</span><strong>{percent(classAverage)}</strong></div></div></div>
        <AssignmentScroll key={draft.id} gridRef={gridRef} count={book.assignments.length} />
        <div className="gb-header-controls"><label>Assignment header height<input aria-label="Assignment header height" type="range" min="160" max="480" step="10" value={headerHeight} onChange={event => setHeaderHeight(Number(event.target.value))} /><output>{headerHeight}px</output></label><span>Stretch to show longer titles</span></div>
        <fieldset disabled={busy} className="gb-grid-fieldset"><div ref={gridRef} id="gradebook-grid" className="gb-grid-scroll" tabIndex={0} role="region" aria-label="Gradebook scores, scroll horizontally for more assignments">
          <table className="gb-grid"><caption className="sr-only">{book.title}. Students come from the current Axiom roster. Edit scores directly; click assignment titles to edit details.</caption><thead><tr><th scope="col" className="gb-class-col">Class</th><th scope="col" className="gb-student-col">Student <span>{students.length} shown</span></th><th scope="col" className="gb-grade-col">Overall grade</th>
            {book.assignments.map(assignment => <th scope="col" key={assignment.id} className="gb-assignment-col"><button title={`Edit assignment: ${assignment.title}`} onClick={() => setEditor({ type: "assignment", assignment })}><span className="gb-assignment-label"><span className="gb-assignment-date">{assignment.date}</span><strong>{assignment.title}</strong><span className="gb-assignment-category">{book.categories.find(item => item.id === assignment.categoryId)?.name}</span><b>{assignment.maxScore} points</b></span></button></th>)}
            <th className="gb-add-col" scope="col"><button disabled={book.assignments.length >= 100} onClick={() => setEditor({ type: "assignment" })} aria-label="Add assignment">+</button></th><th className="gb-end-col" scope="col"><span className="sr-only">End of assignments</span></th>
          </tr></thead><tbody>{students.map((student, row) => <tr key={student.id} className={sort === "class" && row > 0 && (student.section !== students[row - 1].section || student.subject !== students[row - 1].subject) ? "gb-class-start" : undefined}><td className="gb-class-col">{student.section || "—"}</td><th scope="row" className="gb-student-col"><div className="gb-student-name"><StudentName name={student.name} /><span>{student.subject}</span></div></th><td className="gb-grade-col"><div className="gb-grade-value"><strong>{percent(averages.get(student.id) ?? null)}</strong><span>{gradebookLetter(averages.get(student.id) ?? null)}</span></div></td>
            {book.assignments.map((assignment, column) => <td key={assignment.id}><ScoreCell key={`${student.id}-${assignment.id}-${book.scores[student.id]?.[assignment.id] ?? "blank"}`} value={book.scores[student.id]?.[assignment.id]} max={assignment.maxScore} name={`${student.name}, ${assignment.title}, out of ${assignment.maxScore}`} row={row} column={column} onEdit={() => { rawEditPending.current = true; editVersion.current++; setDirty(true); setNotice(""); }} onChange={value => setScore(student.id, assignment.id, value)} /></td>)}<td /><td className="gb-end-col" />
          </tr>)}</tbody></table>
          {!students.length && <div className="gb-grid-empty">{book.students.length ? "No students match your search." : "No students in the current Axiom roster. Add students in the Teacher section to populate this gradebook."}</div>}
        </div></fieldset>
        <div className="gb-grid-footer"><span><b>Blank</b> Ungraded · <b>0</b> Zero · <b>M</b> Missing (zero) · <b>X</b> Excused (excluded)</span><span>← → move across assignments · ↑ ↓ / Enter move between students · Tab moves across</span></div>
      </div>
      <details className="gb-rules"><summary>How grades are calculated</summary><p>Grades update as you finish editing each score. Blank and excused work are excluded. Missing work counts as zero. Valid changes autosave when you leave a cell. Watch the save status; failed saves keep edits here and offer Retry save. Class average includes students in the selected subject/class with a calculated grade. Name search does not change the average.</p><p>Letter scale: A ≥ 90%, B ≥ 80%, C ≥ 70%, D below 70%. There are no pluses, minuses, or F grades. Cutoffs use the displayed percentage rounded to one decimal.</p><p>Gradebooks are shared between verified teachers. Grades here are independent of the existing Grades page.</p></details>
      {editor && <GradebookEditor editor={editor} book={book} onApply={apply} onClose={() => setEditor(null)} />}
    </>}
  </section>;
}
