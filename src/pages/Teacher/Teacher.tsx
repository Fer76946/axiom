import StudentPreview from "../../components/StudentView/StudentPreview";
import ClassSharingControls from "../../components/Students/ClassSharingControls";
import { classSharingService, studentExperienceService } from "../../services";
import type { StudentExperience } from "../../domain/types";
import { Link } from "react-router-dom";
import StudentName from "../../components/Students/StudentName";
import { combinedStudentName, studentNameParts } from "../../domain/studentDisplay";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Student, StudentInput } from "../../domain/types";
import { readChineseNamesPreference, rosterStudentName, saveChineseNamesPreference } from "../../domain/rosterNames";
import GradeDisplay from "../../components/GradeDisplay/GradeDisplay";
import EmptyState from "../../components/EmptyState/EmptyState";
import { errorMessage, gradesService, studentsService } from "../../services";
import AssessmentManager from "../../components/Assessments/AssessmentManager";
const TestsQuizzesManager = lazy(() => import("../../components/Assessments/TestsQuizzesManager"));
import StudentCsvTools from "../../components/Students/StudentCsvTools";
import AccessCode from "../../components/Students/AccessCode";
import "./Teacher.css";
const blankStudent: StudentInput = { name: "", subject: "", section: "" };
function Teacher({ studentsApi = studentsService, gradesApi = gradesService, preview = false, reportsHref = "/reports", sharingApi = classSharingService, previewStudent = studentExperienceService.preview }: { studentsApi?: typeof studentsService; gradesApi?: typeof gradesService; preview?: boolean; reportsHref?: string; sharingApi?: typeof classSharingService; previewStudent?: (id: string) => Promise<StudentExperience> }) {
  const editorPanel = useRef<HTMLElement>(null);
  const createPanel = useRef<HTMLElement>(null);
  const gradeReturn = useRef<{ x: number; y: number; studentId: string; restore: boolean } | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [showTestsQuizzes, setShowTestsQuizzes] = useState(false);
  const [form, setForm] = useState(blankStudent);
  const [chineseName, setChineseName] = useState("");
  const [editNames, setEditNames] = useState({ english: "", chinese: "" });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [createdStudent, setCreatedStudent] = useState<Student | null>(null);
  const [subjectFilter, setSubjectFilter] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [nameSearch, setNameSearch] = useState("");
  const [showOverallGrades, setShowOverallGrades] = useState(true);
  const [showChineseNames, setShowChineseNames] = useState(readChineseNamesPreference);
  const displayName = (student: Student) => rosterStudentName(student.name, showChineseNames);
  const [editor, setEditor] = useState<
    {
      studentId: string;
      kind: "grade" | "class" | "name";
      name: string;
      grade: string;
      subject: string;
      section: string;
    } | null
  >(null);
  const [assessmentStudent, setAssessmentStudent] = useState<Student | null>(
    null,
  );
  const reload = useCallback(async () => {
    setStudents(await studentsApi.getStudents());
  }, [studentsApi]);
  useEffect(() => {
    let active = true;
    studentsApi.getStudents().then((data) => {
      if (active) setStudents(data);
    }).catch((cause) => {
      if (active) setError(errorMessage(cause));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [studentsApi]);
  async function mutate(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
      await reload();
      setMessage(success);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function copyCode(student: Student) {
    try {
      await navigator.clipboard.writeText(student.accessCode);
      setMessage(`Code copied for ${displayName(student)}.`);
      setError("");
    } catch {
      setError(
        "Could not copy automatically. Select the access code and copy it manually.",
      );
    }
  }
  function resetCode(student: Student) {
    if (!window.confirm(`Reset the access code for ${displayName(student)}? Their current code will stop working for new sign-ins.`)) return;
    void mutate(async () => {
      const { accessCode } = await studentsApi.resetStudentAccessCode(student.id);
      // Update displayed/copyable codes even if the subsequent roster reload fails.
      setStudents(current => current.map(item => item.id === student.id ? { ...item, accessCode } : item));
      setCreatedStudent(current => current?.id === student.id ? { ...current, accessCode } : current);
      setAssessmentStudent(current => current?.id === student.id ? { ...current, accessCode } : current);
    }, "Access code reset. Click its box to reveal the new code.");
  }
  function create(event: React.FormEvent) {
    event.preventDefault();
    void mutate(async () => {
      const student = await studentsApi.createStudent({ ...form, name: combinedStudentName(form.name, chineseName) });
      setCreatedStudent(student);
      setForm(blankStudent);
      setChineseName("");
      setShowCreateForm(false);
    }, "Student created.");
  }
  function openGradeEditor(student: Student) {
    gradeReturn.current = { x: window.scrollX, y: window.scrollY, studentId: student.id, restore: false };
    setEditor({
      studentId: student.id,
      kind: "grade",
      name: student.name,
      grade: student.overallGrade === null ? "" : String(student.overallGrade),
      subject: "",
      section: "",
    });
  }
  async function saveEditor(event: React.FormEvent) {
    event.preventDefault();
    if (!editor) return;
    const value = editor;
    if (value.kind === "name" && !editNames.english.trim()) {
      setError("Enter a student name.");
      return;
    }
    if (
      value.kind === "grade" &&
      (value.grade.trim() === "" || !Number.isFinite(Number(value.grade)) ||
        Number(value.grade) < 0 || Number(value.grade) > 100)
    ) {
      setError("Enter a grade between 0 and 100.");
      return;
    }
    const saved = await mutate(async () => {
      if (value.kind === "grade") {
        await gradesApi.updateOverallGrade(
          value.studentId,
          Number(value.grade),
        );
      } else if (value.kind === "name") {
        const updated = await studentsApi.updateStudentName(value.studentId, combinedStudentName(editNames.english, editNames.chinese));
        setAssessmentStudent(current => current?.id === updated.id ? updated : current);
        setCreatedStudent(current => current?.id === updated.id ? updated : current);
      } else {await studentsApi.updateStudentClass(
          value.studentId,
          value.subject,
          value.section,
        );}
      if (value.kind !== "grade") setEditor(null);
    }, value.kind === "grade" ? "Grade saved." : value.kind === "name" ? "Name saved." : "Class saved.");
    if (saved && value.kind === "grade") {
      if (gradeReturn.current) gradeReturn.current.restore = true;
      setEditor(null);
    }
  }
  useEffect(() => {
    if (showCreateForm) {
      createPanel.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [showCreateForm]);
  const editingId = editor?.studentId;
  const editingKind = editor?.kind;
  // Restore after the saved roster renders and the editor is removed.
  useLayoutEffect(() => {
    if (editingId) return;
    const destination = gradeReturn.current;
    gradeReturn.current = null;
    if (!destination?.restore) return;
    document.getElementById(`grade-${destination.studentId}`)?.focus({ preventScroll: true });
    window.scrollTo({ left: destination.x, top: destination.y, behavior: "instant" });
  }, [editingId]);
  useEffect(() => {
    if (!editingId) return;
    editorPanel.current?.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
    editorPanel.current?.querySelector<HTMLInputElement>("input")?.focus({
      preventScroll: true,
    });
  }, [editingId, editingKind]);
  const subjects = [
    ...new Set(
      students.map((student) => student.subject).filter((
        value,
      ): value is string => !!value),
    ),
  ].sort();
  const sections = [
    ...new Set(
      students.filter((student) =>
        !subjectFilter || student.subject === subjectFilter
      ).map((student) => student.section).filter((value): value is string =>
        !!value
      ),
    ),
  ].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
  );
  const nameQuery = nameSearch.trim().normalize("NFKC").toLowerCase();
  const visible = students.filter((student) =>
    (!subjectFilter || student.subject === subjectFilter) &&
    (!sectionFilter || student.section === sectionFilter) &&
    student.name.normalize("NFKC").toLowerCase().includes(nameQuery)
  ).sort((a, b) => {
    const classA = a.section?.trim() ?? "";
    const classB = b.section?.trim() ?? "";
    if (!classA && classB) return 1;
    if (classA && !classB) return -1;
    return classA.localeCompare(classB, undefined, {
      numeric: true,
      sensitivity: "base",
    }) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
  return (
    <section className="teacher-page">
      <div className="teacher-header">
        <div>
          <p className="eyebrow">Classroom workspace</p>
          <h1>Teacher Dashboard</h1>
          <p>A clear view of your students, classes, and progress.</p>
        </div>
        <button
          className="create-student-button"
          disabled={busy}
          onClick={() => setShowCreateForm(true)}
        >
          + Create Student
        </button>
      </div>
      {!preview && <StudentCsvTools
        students={students}
        disabled={busy || loading}
        subject={subjectFilter}
        section={sectionFilter}
        onBusyChange={setBusy}
        onChanged={reload}
      />}
      <div className="student-actions">
        {!preview && <button disabled={busy || loading} onClick={() => setShowTestsQuizzes(true)}>Tests &amp; Quizzes</button>}<Link className="gb-roster-link" to={reportsHref}>Reports</Link><button aria-expanded={showAdvanced} aria-controls="teacher-advanced-settings" onClick={() => setShowAdvanced(value => !value)}>Advanced settings</button>
      </div>
      {showTestsQuizzes && <Suspense fallback={<p role="status">Loading Tests &amp; Quizzes…</p>}><TestsQuizzesManager
        students={students}
        showChineseNames={showChineseNames}
        disabled={busy}
        onBusyChange={setBusy}
        onClose={() => setShowTestsQuizzes(false)}
      /></Suspense>}
      {message && (
        <p className="feedback feedback--success" role="status">{message}</p>
      )}
      {error && (
        <p className="feedback feedback--error" role="alert">
          {error}{" "}
          <button
            disabled={busy}
            onClick={() => void mutate(reload, "Students refreshed.")}
          >
            Retry loading
          </button>
        </p>
      )}
      {showCreateForm && (
        <section className="create-student-card" ref={createPanel}>
          <div className="create-student-card__header">
            <h2>Create Student</h2>
            <button
              disabled={busy}
              className="close-button"
              aria-label="Close create student form"
              onClick={() =>
                setShowCreateForm(false)}
            >
              ×
            </button>
          </div>
          <form className="create-student-form" onSubmit={create}>
            <fieldset disabled={busy}>
              <label>English name<input required maxLength={120} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
              <label>Chinese name (optional)<input maxLength={120} lang="zh" placeholder="Optional" value={chineseName} onChange={event => setChineseName(event.target.value)} /></label>
              {(["subject", "section"] as const).map((key) => (
                <label key={key}>
                  {key === "subject"
                    ? "Subject"
                    : "Section / Class"}
                  <input
                    required
                    maxLength={120}
                    value={form[key]}
                    onChange={(e) =>
                      setForm({ ...form, [key]: e.target.value })}
                  />
                </label>
              ))}
              <button type="submit">
                {busy ? "Creating…" : "Create Student"}
              </button>
            </fieldset>
          </form>
        </section>
      )}
      {createdStudent && (
        <div className="created-student-result">
          <strong>{displayName(createdStudent)}</strong> — Access Code:{" "}
          <AccessCode key={createdStudent.accessCode} code={createdStudent.accessCode} studentName={displayName(createdStudent)} />{" "}
          <button onClick={() => void copyCode(createdStudent)}>
            Copy Code
          </button>
        </div>
      )}
      {showAdvanced && <div id="teacher-advanced-settings"><ClassSharingControls students={students} service={sharingApi} /></div>}
      {previewId && <StudentPreview studentId={previewId} load={previewStudent} leaderboardsHref={preview ? "/gradebook-preview?view=leaders" : "/leaderboards"} onClose={() => setPreviewId(null)} />}
      <section className="students-card">
        <div className="section-heading">
          <div>
            <h2>Student roster</h2>
            <p>Manage names, access, class assignments, and grades.</p>
          </div>
          <span className="count-badge">
            {loading
              ? "Loading…"
              : error && students.length === 0
              ? "Unavailable"
              : `${students.length} total`}
          </span>
        </div>
        <div className="student-filters">
          <label>
            Search by name
            <input
              type="search"
              placeholder="Enter a student name"
              value={nameSearch}
              onChange={(event) => setNameSearch(event.target.value)}
            />
          </label>
          <label>
            Subject
            <span className="student-filter-select">
              <select
                value={subjectFilter}
                onChange={(e) => {
                  setSubjectFilter(e.target.value);
                  setSectionFilter("");
                }}
              >
                <option value="">All subjects</option>
                {subjects.map((subject) => (
                  <option key={subject}>{subject}</option>
                ))}
              </select>
            </span>
          </label>
          <label>
            Section / Class
            <span className="student-filter-select">
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
              >
                <option value="">All classes</option>
                {sections.map((section) => (
                  <option key={section}>{section}</option>
                ))}
              </select>
            </span>
          </label>
          <label className="grade-visibility-toggle">
            <input
              type="checkbox"
              checked={showOverallGrades}
              onChange={(event) => setShowOverallGrades(event.target.checked)}
            />
            Show overall grades
          </label>
          <label className="grade-visibility-toggle">
            <input
              type="checkbox"
              checked={showChineseNames}
              onChange={event => {
                setShowChineseNames(event.target.checked);
                saveChineseNamesPreference(event.target.checked);
              }}
            />
            Show Chinese names
          </label>
          <span>{visible.length} student{visible.length === 1 ? "" : "s"}</span>
        </div>
        {loading
          ? <p className="loading-state" role="status">Loading students...</p>
          : visible.length === 0
          ? (
            <EmptyState
              title={students.length
                ? "No matching students"
                : error
                ? "Student list unavailable"
                : "Your classroom starts here"}
              description={students.length
                ? nameQuery
                  ? "Try another name or clear the search. You can also change the subject or class."
                  : "Try another subject or class to find your students."
                : error
                ? "Use Retry loading above to reconnect to your roster."
                : "Create your first student to share an access code and start recording grades."}
            />
          )
          : (
            <div
              className="student-table-wrapper"
              tabIndex={0}
              role="region"
              aria-label="Student roster"
            >
              <table className="student-table" role="table">
                <caption className="sr-only">
                  Students with class assignments, access codes, grades, and
                  management actions
                </caption>
                <thead>
                  <tr role="row">
                    <th scope="col" role="columnheader">Student</th>
                    <th scope="col" role="columnheader">Subject</th>
                    <th scope="col" role="columnheader">Class</th>
                    <th scope="col" role="columnheader">Access Code</th>
                    {showOverallGrades && (
                      <th scope="col" role="columnheader">Overall Grade</th>
                    )}
                    <th scope="col" role="columnheader">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((student) => (
                    <tr key={student.id} role="row">
                      <th scope="row" role="rowheader"><StudentName name={student.name} showChinese={showChineseNames} /></th>
                      <td data-label="Subject" role="cell">
                        {student.subject || "Unassigned"}
                      </td>
                      <td data-label="Class" role="cell">
                        {student.section || "Unassigned"}
                      </td>
                      <td data-label="Access code" role="cell">
                        <AccessCode key={student.accessCode} code={student.accessCode} studentName={displayName(student)} />
                      </td>
                      {showOverallGrades && (
                        <td data-label="Overall grade" role="cell">
                          {student.overallGrade === null ? (
                            <button
                              className="grade-empty-action"
                              disabled={busy}
                              aria-label={`Add overall grade for ${displayName(student)}`}
                              onClick={() => openGradeEditor(student)}
                            >
                              <GradeDisplay grade={null} />
                            </button>
                          ) : <GradeDisplay grade={student.overallGrade} />}
                        </td>
                      )}
                      <td data-label="Actions" role="cell">
                        <div className="student-actions"><button disabled={busy} aria-label={`Preview student view for ${displayName(student)}`} onClick={() => setPreviewId(student.id)}>Preview student view</button>
                          <button
                            disabled={busy}
                            onClick={() => void copyCode(student)}
                          >
                            Copy Code
                          </button>
                          <button
                            disabled={busy}
                            aria-label={`Reset access code for ${displayName(student)}`}
                            onClick={() => resetCode(student)}
                          >
                            Reset Code
                          </button>
                          <button
                            disabled={busy}
                            aria-label={`Edit name for ${displayName(student)}`}
                            onClick={() => { setEditNames(studentNameParts(student.name)); setEditor({
                              studentId: student.id,
                              kind: "name",
                              name: student.name,
                              grade: "",
                              subject: "",
                              section: "",
                            }); }}
                          >
                            Edit Name
                          </button>
                          <button
                            disabled={busy}
                            onClick={() =>
                              setEditor({
                                studentId: student.id,
                                kind: "class",
                                name: student.name,
                                grade: "",
                                subject: student.subject ?? "",
                                section: student.section ?? "",
                              })}
                          >
                            Edit Subject / Class
                          </button>
                          <button
                            disabled={busy}
                            className="grade-action"
                            id={`grade-${student.id}`}
                            aria-label={`Add or update grade for ${displayName(student)}`}
                            onClick={() => openGradeEditor(student)}
                          >
                            Grade
                          </button>
                          <button
                            disabled={busy || preview}
                            onClick={() => setAssessmentStudent(student)}
                          >
                            Tests &amp; Quizzes
                          </button>
                          <button
                            disabled={busy}
                            className="delete-student-button"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete ${displayName(student)} and their grades?`,
                                )
                              ) {
                                void mutate(async () => {
                                  await studentsApi.deleteStudent(
                                    student.id,
                                  );
                                  if (
                                    assessmentStudent?.id === student.id
                                  ) setAssessmentStudent(null);
                                  if (
                                    createdStudent?.id === student.id
                                  ) setCreatedStudent(null);
                                  if (
                                    editor?.studentId === student.id
                                  ) setEditor(null);
                                }, "Student deleted.");
                              }
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
      {editor && (
        <section className="create-student-card" ref={editorPanel} onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing && !busy) {
            event.preventDefault();
            event.stopPropagation();
            setEditor(null);
          }
        }}>
          <h2>
            {editor.kind === "grade" ? "Overall Grade" : editor.kind === "name" ? "Edit Name" : "Edit Subject / Class"} —{" "}
            {rosterStudentName(students.find((student) => student.id === editor.studentId)?.name ?? "", showChineseNames)}
          </h2>
          <form className="create-student-form" onSubmit={saveEditor}>
            <fieldset disabled={busy}>
              {editor.kind === "grade"
                ? (
                  <label>
                    Percentage<input
                      required
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={editor.grade}
                      onChange={(e) =>
                        setEditor({ ...editor, grade: e.target.value })}
                    />
                  </label>
                )
                : editor.kind === "name" ? (
                  <>
                    <label>English name<input required maxLength={120} value={editNames.english} onChange={event => setEditNames({ ...editNames, english: event.target.value })} /></label>
                    <label>Chinese name (optional)<input maxLength={120} lang="zh" placeholder="Optional" value={editNames.chinese} onChange={event => setEditNames({ ...editNames, chinese: event.target.value })} /></label>
                  </>
                ) : (
                  <>
                    <label>
                      Subject<input
                        required
                        maxLength={120}
                        value={editor.subject}
                        onChange={(e) =>
                          setEditor({ ...editor, subject: e.target.value })}
                      />
                    </label>
                    <label>
                      Section / Class<input
                        required
                        maxLength={120}
                        value={editor.section}
                        onChange={(e) =>
                          setEditor({ ...editor, section: e.target.value })}
                      />
                    </label>
                  </>
                )}
              <div className="student-actions">
                <button type="submit">{busy ? "Saving…" : "Save"}</button>
                <button type="button" onClick={() => setEditor(null)}>
                  Cancel
                </button>
              </div>
            </fieldset>
          </form>
        </section>
      )}
      {assessmentStudent && (
        <AssessmentManager
          key={assessmentStudent.id}
          student={assessmentStudent}
          displayName={displayName(assessmentStudent)}
          onClose={() => setAssessmentStudent(null)}
        />
      )}
    </section>
  );
}
export default Teacher;
