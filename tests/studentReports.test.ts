import test from "node:test";
import assert from "node:assert/strict";
import { studentNameParts, combinedStudentName } from "../src/domain/studentDisplay.ts";
import { categoryBreakdown } from "../src/domain/gradebookReports.ts";
import { emptyGradebook } from "../src/domain/gradebook.ts";
import { getLetterGrade } from "../src/domain/grading.ts";
test("English and optional Chinese names round-trip without introducing a new student identity", () => {
  assert.equal(combinedStudentName(" Andrew ", " 安德鲁 "), "Andrew 安德鲁");
  assert.equal(combinedStudentName("Andrew", ""), "Andrew");
  assert.deepEqual(studentNameParts("Andrew 安德鲁"), { english: "Andrew", chinese: "安德鲁" });
  assert.throws(() => combinedStudentName("", "安德鲁"));
});
test("all overall letter grades use A/B/C/D with D as the floor", () => {
  for (const [score, letter] of [[100,"A"],[90,"A"],[89,"B"],[80,"B"],[70,"C"],[69,"D"],[0,"D"]] as const) assert.equal(getLetterGrade(score),letter);
});
test("report category totals exclude blank/excused work and include missing work at zero", () => {
  const book = emptyGradebook();
  book.assignments = ["a", "b", "c", "d"].map(id => ({ id, title:id, maxScore:10, categoryId:"daily", date:"2026-12-16" }));
  book.scores = { student: { a:5, b:"M", c:"EX" } };
  const category = categoryBreakdown(book, "student")[0];
  assert.equal(category.earned,5); assert.equal(category.possible,20); assert.equal(category.percent,25); assert.equal(category.graded,2);
});
