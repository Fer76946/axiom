// Development-only preview. No backend operations or real student records.
import { NavLink, useSearchParams } from "react-router-dom";
import StudentView from "../components/StudentView/StudentView";
import { ownProgressReports, sharingForClass, validateClassSharing } from "../domain/classSharing";
import type { ClassSharing } from "../domain/classSharing";
import { errorMessage } from "../services";
import Teacher from "../pages/Teacher/Teacher";
import Reports from "../pages/Reports/Reports";
import Leaderboards from "../pages/Leaderboards/Leaderboards";
import { studentsService, gradesService } from "../services";
import { useEffect, useState } from "react";
import Gradebook from "../pages/Gradebook/Gradebook";
import type { GradebookSource } from "../pages/Gradebook/Gradebook";
import { classLeaderboards, gradebookAverage, bookSemester, semesterLabel, validateGradebook, emptyGradebook, withGradebookRoster } from "../domain/gradebook";
import type { GradebookDocument, Semester } from "../domain/gradebook";
import type { StudentExperience, Student, StudentIdentity, StudentInput } from "../domain/types";

function previewSource() {
  const names = ["Andrew", "Anna", "Charles", "Eason", "Enya", "Grace", "Isaac", "Jacob", "Jayden", "Jeremy", "Loic", "Lucas", "Manny", "Sophia", "Yody", "Emma", "Noemie", "Reyna", "Shu", "Simon"];
  let roster: StudentIdentity[] = names.map((name, index) => ({ id: `sample-student-${index}`, name: index < 3 ? `${name} ${["安德鲁", "安娜", "查尔斯"][index]}` : name, subject: "Physics & Astronomy", section: index < 8 ? "6A" : index < 15 ? "6B" : "10A" }));
  const data = withGradebookRoster({ ...emptyGradebook(), title: "Physics & Astronomy", term: "First semester · Sample class" }, roster);
  data.assignments = [
    ["Understanding machines", "daily", 10], ["Midterm exam", "tests", 100], ["Binder check", "projects", 10],
    ["What is energy?", "daily", 10], ["Energy front cover", "projects", 10], ["Forms of energy", "quizzes", 20],
    ["Daily work · Part 1", "daily", 10], ["Energy transfer", "quizzes", 20], ["Graph rough draft", "projects", 25],
    ["Daily work · Part 2", "daily", 10], ["Motion & forces", "tests", 100], ["Desmos activity", "daily", 10],
    ["Lab observations", "projects", 25], ["Chapter review", "daily", 10], ["Final project", "projects", 100],
  ].map(([title, categoryId, maxScore], index) => ({ id: `sample-assignment-${index}`, title: String(title), categoryId: String(categoryId), maxScore: Number(maxScore), date: `2026-11-${String(index + 1).padStart(2, "0")}` }));
  for (let row = 0; row < roster.length; row++) {
    const scores: typeof data.scores[string] = {};
    for (let column = 0; column < data.assignments.length - 2; column++) {
      const assignment = data.assignments[column];
      scores[assignment.id] = Math.round(assignment.maxScore * (0.65 + ((row * 7 + column * 3) % 36) / 100));
    }
    if (row === 3) scores["sample-assignment-2"] = "EX";
    if (row === 7) scores["sample-assignment-3"] = "M";
    data.scores[roster[row].id] = scores;
  }
  const documents = new Map<string, GradebookDocument>();
  for (const semester of ["1", "2"] as const) {
    for (const section of ["6A", "6B", "10A"]) {
      const next = withGradebookRoster({ ...structuredClone(data), semester, term: semesterLabel(semester), classSubject: "Physics & Astronomy", classSection: section }, roster);
      if (semester === "2") {
        next.assignments = next.assignments.map(item => ({ ...item, date: item.date.replace("2026-11", "2027-03") }));
        for (const scores of Object.values(next.scores)) for (const [id, score] of Object.entries(scores)) if (typeof score === "number") scores[id] = Math.min(next.assignments.find(item => item.id === id)!.maxScore, score + 1);
      }
      const id = `sample-${section}-${semester}`;
      documents.set(id, { id, title: next.title, term: next.term, semester, classSubject: next.classSubject, classSection: section, revision: 1, updatedAt: new Date().toISOString(), data: next });
    }
  }
  const sharing = new Map<string, ClassSharing>();
  const sharingApi = {
    list: async () => structuredClone([...sharing.values()]),
    save: async (input: ClassSharing) => {
      input = validateClassSharing(input); const key = JSON.stringify([input.subject, input.section]);
      if ((sharing.get(key)?.revision ?? null) !== input.revision) throw new Error("Sharing settings changed. Reload settings.");
      const saved = { ...input, revision: (input.revision ?? 0) + 1 }; sharing.set(key, saved); return structuredClone(saved);
    },
  };
  const codes = new Map(roster.map((student, index) => [student.id, String(1000000 + index)]));
  const manualGrades = new Map<string, number>();
  function teacherStudent(student: StudentIdentity): Student {
    const book = [...documents.values()].find(item => bookSemester(item.data) === "1" && item.data.classSection === student.section);
    return { ...student, accessCode: codes.get(student.id) ?? "1000000", overallGrade: manualGrades.get(student.id) ?? (book && gradebookAverage(book.data, student.id) !== null ? Number(gradebookAverage(book.data, student.id)!.toFixed(1)) : null) };
  }
  const unavailable = async () => { throw new Error("This action is unavailable in the sample preview."); };
  const studentsApi = Object.fromEntries(Object.keys(studentsService).map(key => [key, unavailable])) as unknown as typeof studentsService;
  const gradesApi = Object.fromEntries(Object.keys(gradesService).map(key => [key, unavailable])) as unknown as typeof gradesService;
  Object.assign(studentsApi, {
    getStudents: async () => structuredClone(roster.map(teacherStudent)),
    createStudent: async (input: StudentInput) => { const student = { ...input, id: crypto.randomUUID() }; roster.push(student); codes.set(student.id, String(1000000 + roster.length)); return teacherStudent(student); },
    updateStudentName: async (id: string, name: string) => { roster = roster.map(item => item.id === id ? { ...item, name } : item); return teacherStudent(roster.find(item => item.id === id)!); },
    updateStudentClass: async (id: string, subject: string, section: string) => { roster = roster.map(item => item.id === id ? { ...item, subject, section } : item); return teacherStudent(roster.find(item => item.id === id)!); },
    deleteStudent: async (id: string) => { roster = roster.filter(item => item.id !== id); return { success: true }; },
    resetStudentAccessCode: async (id: string) => { const accessCode = String(Number(codes.get(id) ?? 1000000) + 100); codes.set(id, accessCode); return { accessCode }; },
  });
  gradesApi.updateOverallGrade = async (id, grade) => { manualGrades.set(id, grade); return { success: true }; };
  const source: GradebookSource = {
    manageRosterHref: "/gradebook-preview?view=teacher",
    roster: async () => structuredClone(roster),
    gradebooks: {
      list: async () => [...documents.values()].map(({ id, title, term, revision, updatedAt, data }) => ({ id, title, term, revision, updatedAt, semester: bookSemester(data), classSubject: data.classSubject ?? "", classSection: data.classSection ?? "" })),
      get: async id => {
        const item = documents.get(id);
        if (!item) throw new Error("Sample gradebook not found.");
        return { ...structuredClone(item), data: withGradebookRoster(item.data, roster) };
      },
      save: async (id, revision, next) => {
        next = validateGradebook(withGradebookRoster(next, roster));
        if (next.classSubject && next.classSection && [...documents.values()].some(item => item.id !== id && bookSemester(item.data) === bookSemester(next) && item.data.classSubject === next.classSubject && item.data.classSection === next.classSection)) throw new Error("A gradebook already exists for this class and semester.");
        const current = documents.get(id);
        if ((current?.revision ?? null) !== revision) throw new Error("Sample gradebook changed. Reload the saved version.");
        const item: GradebookDocument = { id, title: next.title, term: next.term, revision: (revision ?? 0) + 1, updatedAt: new Date().toISOString(), semester: bookSemester(next), classSubject: next.classSubject, classSection: next.classSection, data: structuredClone(next) };
        documents.set(id, item);
        return { ...structuredClone(item), data: withGradebookRoster(item.data, roster) };
      },
      delete: async (id, revision) => {
        if (documents.get(id)?.revision !== revision) throw new Error("Sample gradebook changed. Reload the saved version.");
        documents.delete(id);
        return { success: true };
      },
    },
  };
  async function experience(id: string): Promise<StudentExperience> {
    const student = roster.find(item => item.id === id); if (!student) throw new Error("Student not found.");
    const settings = [...sharing.values()];
    return { grades: { student: structuredClone(student), overallGrade: teacherStudent(student).overallGrade, assessments: [], testsQuizzes: [] },
      progressReports: structuredClone(ownProgressReports([...documents.values()], student, settings)),
      progressReportsEnabled: sharingForClass(settings, student.subject ?? "", student.section ?? "").reportsEnabled,
      leaderboardEnabled: settings.some(item => item.leaderboardEnabled && roster.some(student => student.subject === item.subject && student.section === item.section)) };
  }
  return { source, studentsApi, gradesApi, sharingApi, experience, leaders: async (semester: Semester) => classLeaderboards([...documents.values()], roster, semester, [...sharing.values()]) };
}

function SampleStudent({ store }: { store: ReturnType<typeof previewSource> }) {
  const [students, setStudents] = useState<StudentIdentity[]>([]);
  const [id, setId] = useState("");
  const [data, setData] = useState<StudentExperience | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { let active = true; store.source.roster().then(items => { if (active) { setStudents(items); setId(items[0]?.id ?? ""); } }); return () => { active = false; }; }, [store]);
  useEffect(() => { if (!id) return; let active = true; store.experience(id).then(value => { if (active) setData(value); }).catch(cause => { if (active) setError(errorMessage(cause)); }); return () => { active = false; }; }, [id, store]);
  return <><div className="sample-student-controls"><label>Preview student<select value={id} onChange={event => { setId(event.target.value); setData(null); setError(""); }}>{students.map(student => <option key={student.id} value={student.id}>{student.name} · {student.section}</option>)}</select></label></div>{error && <p role="alert">{error}</p>}{data ? <StudentView experience={data} leaderboardsHref="/gradebook-preview?view=leaders" /> : <p role="status">Loading sample student view…</p>}</>;
}

export default function GradebookPreview() {
  const [store] = useState(previewSource);
  const [params] = useSearchParams();
  const view = params.get("view") ?? "gradebook";
  return <div className="gb-preview-page">
    <p className="feedback feedback--success preview-notice" role="status">Local preview · Sample students and scores only. Changes stay in this tab and reset when you refresh.</p>
    <nav className="preview-navigation" aria-label="Sample workspace">{[["teacher", "Teacher"], ["gradebook", "Gradebook"], ["leaders", "Leader Boards"], ["reports", "Reports"], ["student", "Student view"]].map(([key, label]) => <NavLink key={key} to={`?view=${key}`} className={view === key ? "preview-active" : ""}>{label}</NavLink>)}</nav>
    {view === "teacher" ? <Teacher studentsApi={store.studentsApi} gradesApi={store.gradesApi} preview sharingApi={store.sharingApi} previewStudent={store.experience} reportsHref="/gradebook-preview?view=reports" /> : view === "student" ? <SampleStudent store={store} /> : view === "leaders" ? <Leaderboards load={store.leaders} /> : view === "reports" ? <Reports service={store.source.gradebooks} /> : <Gradebook source={store.source} />}
  </div>;
}
