// Shared by the browser and Edge Function: one definition of grading rules.
export type GradebookScore = number | "M" | "EX";
export type GradebookCategory = { id: string; name: string; weight: number };
export type GradebookStudent = { id: string; name: string; subject?: string; section: string };
export type GradebookAssignment = { id: string; title: string; date: string; categoryId: string; maxScore: number };
export type GradebookData = {
  title: string;
  term: string;
  semester?: "1" | "2";
  classSubject?: string;
  classSection?: string;
  method: "points" | "weighted";
  categories: GradebookCategory[];
  students: GradebookStudent[];
  assignments: GradebookAssignment[];
  scores: Record<string, Record<string, GradebookScore>>;
};
export type GradebookSummary = { id: string; title: string; term: string; revision: number; updatedAt: string; semester?: "1" | "2"; classSubject?: string; classSection?: string };
export type GradebookDocument = GradebookSummary & { data: GradebookData };

// Roster identities always come from Axiom, never a second editable student list.
export function withGradebookRoster(book: GradebookData, roster: { id: string; name: string; subject: string | null; section: string | null }[]): GradebookData {
  roster = roster.filter(student => (!book.classSubject || student.subject === book.classSubject) && (!book.classSection || student.section === book.classSection));
  const ids = new Set(roster.map(student => student.id));
  return {
    ...book,
    students: roster.map(({ id, name, subject, section }) => ({ id, name, subject: subject ?? "", section: section ?? "" })),
    scores: Object.fromEntries(Object.entries(book.scores).filter(([id]) => ids.has(id))),
  };
}

export function emptyGradebook(): GradebookData {
  return {
    title: "New gradebook", term: "1st Semester", semester: "1", classSubject: "", classSection: "", method: "points",
    categories: [
      { id: "daily", name: "Daily work", weight: 30 },
      { id: "quizzes", name: "Quizzes", weight: 20 },
      { id: "tests", name: "Tests", weight: 40 },
      { id: "projects", name: "Projects", weight: 10 },
    ],
    students: [], assignments: [], scores: {},
  };
}
export function parseGradebookScore(raw: string, max: number): GradebookScore | undefined {
  const value = raw.trim().toUpperCase();
  if (!value) return undefined;
  // Keep the stored value compatible with existing gradebooks and the hosted API.
  if (value === "X") return "EX";
  if (value === "M" || value === "EX") return value;
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || !Number.isFinite(Number(value)) || Number(value) > max) {
    throw new Error(`Enter 0–${max}, M for missing, X for excused, or leave blank.`);
  }
  return Number(value);
}
export function gradebookAverage(book: GradebookData, studentId: string): number | null {
  const groups = new Map<string, { earned: number; possible: number }>();
  const scores = book.scores[studentId] ?? {};
  for (const assignment of book.assignments) {
    const score = scores[assignment.id];
    if (score === undefined || score === "EX") continue;
    const key = book.method === "points" ? "all" : assignment.categoryId;
    const group = groups.get(key) ?? { earned: 0, possible: 0 };
    group.earned += score === "M" ? 0 : score;
    group.possible += assignment.maxScore;
    groups.set(key, group);
  }
  if (book.method === "points") {
    const total = groups.get("all");
    return total ? 100 * total.earned / total.possible : null;
  }
  let earned = 0, weight = 0;
  for (const category of book.categories) {
    const group = groups.get(category.id);
    if (!group || category.weight === 0) continue;
    earned += group.earned / group.possible * category.weight;
    weight += category.weight;
  }
  return weight ? 100 * earned / weight : null;
}
export function gradebookLetter(percent: number | null): string {
  if (percent === null) return "—";
  // Use the same one-decimal value for display and letter cutoffs.
  const rounded = Math.round((percent + Number.EPSILON) * 10) / 10;
  return rounded >= 90 ? "A" : rounded >= 80 ? "B" : rounded >= 70 ? "C" : "D";
}

export function validateGradebook(value: unknown): GradebookData {
  function fail(message: string): never { throw new Error(message); }
  function object(input: unknown): Record<string, unknown> {
    if (!input || typeof input !== "object" || Array.isArray(input)) fail("Invalid gradebook data.");
    return input as Record<string, unknown>;
  }
  function text(input: unknown, label: string, optional = false): string {
    if (typeof input !== "string" || input.trim().length > 120 || (!optional && !input.trim())) fail(`${label} is required and must be at most 120 characters.`);
    return input.trim();
  }
  function id(input: unknown): string {
    if (typeof input !== "string" || !/^[a-zA-Z0-9-]{1,64}$/.test(input) || Object.hasOwn(Object.prototype, input) || input === "prototype") fail("Invalid gradebook record ID.");
    return input;
  }
  function list(input: unknown, limit: number): Record<string, unknown>[] {
    if (!Array.isArray(input) || input.length > limit) fail(`Gradebook limit exceeded (${limit} records).`);
    const items = input.map(object);
    if (new Set(items.map(item => id(item.id))).size !== items.length) fail("Duplicate gradebook record IDs.");
    return items;
  }
  function numeric(input: unknown, min: number, max: number): number {
    if (typeof input !== "number" || !Number.isFinite(input) || input < min || input > max) fail(`Enter a number between ${min} and ${max}.`);
    return input;
  }
  const input = object(value);
  const categories = list(input.categories, 20).map(item => ({ id: id(item.id), name: text(item.name, "Category"), weight: numeric(item.weight, 0, 100) }));
  if (!categories.length) fail("Add at least one category.");
  if (input.method !== "points" && input.method !== "weighted") fail("Choose a grading method.");
  if (input.method === "weighted" && Math.abs(categories.reduce((sum, item) => sum + item.weight, 0) - 100) > 0.001) fail("Category weights must add up to 100%.");
  const students = list(input.students, 1000).map(item => ({ id: id(item.id), name: text(item.name, "Student name"), ...(item.subject !== undefined ? { subject: text(item.subject, "Subject", true) } : {}), section: text(item.section, "Class", true) }));
  const assignments = list(input.assignments, 100).map(item => {
    const date = text(item.date, "Date");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) fail("Enter a valid assignment date.");
    const categoryId = id(item.categoryId);
    if (!categories.some(category => category.id === categoryId)) fail("Unknown assignment category.");
    return { id: id(item.id), title: text(item.title, "Assignment title"), date, categoryId, maxScore: numeric(item.maxScore, 0.01, 100000) };
  });
  const studentIds = new Set(students.map(item => item.id));
  const assignmentMap = new Map(assignments.map(item => [item.id, item]));
  const scores: GradebookData["scores"] = {};
  for (const [studentId, values] of Object.entries(object(input.scores))) {
    if (!studentIds.has(studentId)) fail("Score belongs to an unknown student.");
    const row: Record<string, GradebookScore> = {};
    for (const [assignmentId, score] of Object.entries(object(values))) {
      const assignment = assignmentMap.get(assignmentId);
      if (!assignment) fail("Score belongs to an unknown assignment.");
      row[assignmentId] = score === "M" || score === "EX" ? score : numeric(score, 0, assignment.maxScore);
    }
    scores[studentId] = row;
  }
  if (input.semester !== undefined && input.semester !== "1" && input.semester !== "2") fail("Choose first or second semester.");
  return { ...(input.semester !== undefined ? { semester: input.semester as "1" | "2" } : {}), ...(input.classSubject !== undefined ? { classSubject: text(input.classSubject, "Subject", true) } : {}), ...(input.classSection !== undefined ? { classSection: text(input.classSection, "Class", true) } : {}), title: text(input.title, "Gradebook title"), term: text(input.term, "Term", true), method: input.method, categories, students, assignments, scores };
}

export type Semester = "1" | "2";
export function bookSemester(book: { semester?: unknown; term?: string | null }): Semester {
  return book.semester === "1" || book.semester === "2" ? book.semester : /second|2nd|第二/i.test(book.term ?? "") ? "2" : "1";
}
export const semesterLabel = (semester: Semester) => semester === "1" ? "1st Semester" : "2nd Semester";
export type ClassLeaders = { subject: string; section: string; students: { name: string; rank: number }[] };
// Numeric results stay inside the calculation; only names and rank leave this boundary.
export function classLeaderboards(documents: GradebookDocument[], roster: { id: string; name: string; subject: string | null; section: string | null }[], semester: Semester, settings: { subject: string; section: string; leaderboardEnabled: boolean; leaderboardCount: number }[] = []): ClassLeaders[] {
  const classes = new Map<string, typeof roster>();
  for (const student of roster) {
    const key = JSON.stringify([student.subject ?? "", student.section ?? ""]);
    classes.set(key, [...(classes.get(key) ?? []), student]);
  }
  const books = documents.filter(item => bookSemester(item.data) === semester).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  return [...classes.values()].filter(students => settings.some(item => item.subject === (students[0].subject ?? "") && item.section === (students[0].section ?? "") && item.leaderboardEnabled)).map(students => {
    const subject = students[0].subject ?? "", section = students[0].section ?? "";
    const scoped = books.find(item => item.data.classSubject === subject && item.data.classSection === section);
    const book = scoped ?? books.find(item => !item.data.classSubject && !item.data.classSection);
    const limit = Math.max(1, Math.min(100, settings.find(item => item.subject === subject && item.section === section)?.leaderboardCount ?? 3));
    const ranked = book ? students.map(student => ({ name: student.name, id: student.id, percent: gradebookAverage(book.data, student.id) })).filter((item): item is { name: string; id: string; percent: number } => item.percent !== null).sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(0, limit) : [];
    return { subject, section, students: ranked.map(({ name }, index) => ({ name, rank: index + 1 })) };
  }).sort((a, b) => a.section.localeCompare(b.section, undefined, { numeric: true }) || a.subject.localeCompare(b.subject));
}
