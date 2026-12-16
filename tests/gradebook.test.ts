import test from "node:test";
import assert from "node:assert/strict";
import { emptyGradebook, withGradebookRoster, classLeaderboards, bookSemester, gradebookAverage, gradebookLetter, parseGradebookScore, validateGradebook } from "../src/domain/gradebook.ts";
function fixture() {
  const book = emptyGradebook();
  book.students = [{ id: "student-a", name: "Andrew", section: "6A" }];
  book.assignments = [
    { id: "daily-1", title: "Homework", date: "2026-12-16", categoryId: "daily", maxScore: 10 },
    { id: "test-1", title: "Test", date: "2026-12-16", categoryId: "tests", maxScore: 100 },
    { id: "test-2", title: "Test 2", date: "2026-12-17", categoryId: "tests", maxScore: 50 },
  ];
  return book;
}
test("points grading distinguishes blank, zero, missing and excused work", () => {
  const book = fixture();
  assert.equal(gradebookAverage(book, "student-a"), null);
  book.scores["student-a"] = { "daily-1": 10, "test-1": 70, "test-2": "EX" };
  assert.equal(gradebookAverage(book, "student-a"), 100 * 80 / 110);
  book.scores["student-a"]["test-2"] = "M";
  assert.equal(gradebookAverage(book, "student-a"), 50);
  book.scores["student-a"]["test-2"] = 0;
  assert.equal(gradebookAverage(book, "student-a"), 50);
  book.scores["student-a"] = { "test-1": 0 };
  assert.equal(gradebookAverage(book, "student-a"), 0);
});
test("weighted grades normalize only categories with graded work and ignore zero-weight categories", () => {
  const book = fixture(); book.method = "weighted";
  book.scores["student-a"] = { "daily-1": 10, "test-1": 70 };
  assert.ok(Math.abs(gradebookAverage(book, "student-a")! - 100 * (30 + 28) / 70) < 1e-10);
  book.scores["student-a"] = { "daily-1": 10 };
  assert.equal(gradebookAverage(book, "student-a"), 100);
  book.categories[0].weight = 0;
  assert.equal(gradebookAverage(book, "student-a"), null);
});
test("score parsing rejects coercion, negatives, infinity and over-maximum scores", () => {
  for (const value of ["-1", "101", "NaN", "Infinity", "0x10", "1e2", "75%", "."]) assert.throws(() => parseGradebookScore(value, 100));
  assert.equal(parseGradebookScore("  ", 100), undefined);
  assert.equal(parseGradebookScore("0", 100), 0);
  assert.equal(parseGradebookScore(".5", 100), .5);
  assert.equal(parseGradebookScore("ex", 100), "EX");
  assert.equal(parseGradebookScore("x", 100), "EX");
  assert.equal(parseGradebookScore("m", 100), "M");
});
test("validation enforces score references, limits, unique IDs, date validity and category weights", () => {
  const book = fixture();
  assert.deepEqual(validateGradebook(book), book);
  const invalid = [
    { ...book, students: [book.students[0], book.students[0]] },
    { ...book, assignments: [{ ...book.assignments[0], date: "2026-02-30" }] },
    { ...book, assignments: [{ ...book.assignments[0], categoryId: "other" }] },
    { ...book, scores: { stranger: { "daily-1": 5 } } },
    { ...book, scores: { "student-a": { stranger: 5 } } },
    { ...book, scores: { "student-a": { "daily-1": 11 } } },
    { ...book, scores: { "student-a": { "daily-1": "5" } } },
    { ...book, categories: [{ id: "daily", name: "Daily", weight: 99 }], method: "weighted", assignments: [] },
    { ...book, students: Array.from({ length: 1001 }, (_, i) => ({ id: `s-${i}`, name: "A", section: "" })) },
    { ...book, students: [{ id: "constructor", name: "A", section: "" }] },
  ];
  for (const input of invalid) assert.throws(() => validateGradebook(input));
});
test("letter thresholds agree with the displayed rounded percentage", () => {
  assert.equal(gradebookLetter(null), "—");
  assert.equal(gradebookLetter(92.96), "A");
  assert.equal(gradebookLetter(89.94), "B");
  assert.equal(gradebookLetter(0), "D");
  assert.equal(gradebookLetter(100), "A");
});

test("live roster updates names and classes, adds new students, and preserves scores by student ID", () => {
  const book = fixture();
  book.scores["student-a"] = { "daily-1": 8 };
  book.scores["deleted-student"] = { "daily-1": 5 };
  const current = withGradebookRoster(book, [
    { id: "student-a", name: "Andrew renamed", subject: "Physics", section: "6B" },
    { id: "student-b", name: "New student", subject: "Physics", section: "6A" },
  ]);
  assert.equal(current.students.length, 2);
  assert.equal(current.students[0].name, "Andrew renamed");
  assert.equal(current.students[0].section, "6B");
  assert.equal(current.scores["student-a"]["daily-1"], 8);
  assert.equal(current.scores["deleted-student"], undefined);
  assert.equal(gradebookAverage(current, "student-b"), null);
  assert.deepEqual(validateGradebook(current), current);
});

test("class books retain only the chosen roster scope and semester detection preserves legacy books", () => {
  const book = fixture(); book.classSubject = "Physics"; book.classSection = "6A";
  const current = withGradebookRoster(book, [{ id: "student-a", name: "A", subject: "Physics", section: "6A" }, { id: "student-b", name: "B", subject: "Physics", section: "6B" }]);
  assert.equal(current.students.length, 1);
  assert.equal(bookSemester({ term: "Second semester" }), "2");
  assert.equal(bookSemester({ term: "" }), "1");
});
test("leaderboards choose semester and scoped class books, omit ungraded students, break ties by name and expose no grades", () => {
  const roster = ["Zed", "Anna", "Ben", "Cara", "Empty"].map((name, index) => ({ id: `s-${index}`, name, subject: "Physics", section: "6A" }));
  const data = withGradebookRoster({ ...fixture(), classSubject: "Physics", classSection: "6A", semester: "1" }, roster);
  data.scores = { "s-0": { "daily-1": 9 }, "s-1": { "daily-1": 9 }, "s-2": { "daily-1": 8 }, "s-3": { "daily-1": 7 } };
  const document = { id: "book", title: data.title, term: data.term, revision: 1, updatedAt: "2026-12-16", data };
  const settings = [{ subject: "Physics", section: "6A", leaderboardEnabled: true, leaderboardCount: 3 }];
  const leaders = classLeaderboards([document], roster, "1", settings);
  assert.deepEqual(leaders[0].students, [{ name: "Anna", rank: 1 }, { name: "Zed", rank: 2 }, { name: "Ben", rank: 3 }]);
  assert.deepEqual(classLeaderboards([document], roster, "2", settings)[0].students, []);
  assert.ok(!/percent|score|grade|studentId|accessCode/i.test(JSON.stringify(leaders)));
});
