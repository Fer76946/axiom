import test from "node:test";
import assert from "node:assert/strict";
import { defaultClassSharing, sharingForClass, validateClassSharing, ownProgressReports } from "../src/domain/classSharing.ts";
import { classLeaderboards, emptyGradebook } from "../src/domain/gradebook.ts";
const student = { id: "student-a", name: "Andrew", subject: "Physics", section: "6A" };
const other = { ...student, id: "student-b", name: "Other student" };
function book() {
  const data = emptyGradebook(); data.students = [student, other];
  data.assignments = [{ id: "quiz", title: "Quiz", date: "2026-12-16", maxScore: 10, categoryId: "quizzes" }];
  data.scores = { [student.id]: { quiz: 9 }, [other.id]: { quiz: 8 } };
  return { id: "book", title: data.title, term: data.term, revision: 1, updatedAt: "2026-12-16", data };
}
test("sharing is off by default; limit is independently configurable by class", () => {
  const defaults = defaultClassSharing("Physics", "6A");
  assert.equal(defaults.reportsEnabled, false); assert.equal(defaults.leaderboardEnabled, false);
  assert.equal(sharingForClass([], "Physics", "6A").reportsEnabled, false);
  assert.throws(() => validateClassSharing({ ...defaults, leaderboardCount: 0 }));
  assert.throws(() => validateClassSharing({ ...defaults, leaderboardCount: 101 }));
  assert.throws(() => validateClassSharing({ ...defaults, leaderboardCount: 1.5 }));
  assert.throws(() => validateClassSharing({ ...defaults, reportsEnabled: "true" }));
  assert.equal(validateClassSharing({ ...defaults, leaderboardCount: 1 }).leaderboardCount, 1);
});
test("leaderboards omit disabled classes and honor teacher-set per-class counts", () => {
  const data = book();
  assert.deepEqual(classLeaderboards([data], [student, other], "1"), []);
  const settings = [{ ...defaultClassSharing("Physics", "6A"), leaderboardEnabled: true, leaderboardCount: 1 }];
  assert.deepEqual(classLeaderboards([data], [student, other], "1", settings)[0].students, [{ name: "Andrew", rank: 1 }]);
  assert.deepEqual(classLeaderboards([data], [student, other], "1", [{ ...settings[0], section: "6B" }]), []);
});
test("student reports are opt-in and redact other student identities and score rows", () => {
  const data = book();
  assert.deepEqual(ownProgressReports([data], student, []), []);
  const settings = [{ ...defaultClassSharing("Physics", "6A"), reportsEnabled: true }];
  const result = ownProgressReports([data], student, settings);
  assert.equal(result.length, 1); assert.equal(result[0].data.students.length, 1);
  assert.equal(result[0].data.students[0].id, student.id);
  assert.deepEqual(Object.keys(result[0].data.scores), [student.id]);
  assert.ok(!JSON.stringify(result).includes("Other student"));
  assert.deepEqual(ownProgressReports([{ ...data, data: { ...data.data, classSection: "6B" } }], student, settings), []);
  assert.equal(Object.keys(data.data.scores).length, 2, "Redaction must not mutate teacher data");
});
