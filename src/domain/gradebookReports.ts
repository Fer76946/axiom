import type { GradebookData } from "./gradebook.ts";
export function categoryBreakdown(book: GradebookData, studentId: string) {
  return book.categories.map(category => {
    let earned = 0, possible = 0, graded = 0;
    for (const assignment of book.assignments.filter(item => item.categoryId === category.id)) {
      const score = book.scores[studentId]?.[assignment.id];
      if (score === undefined || score === "EX") continue;
      earned += score === "M" ? 0 : score; possible += assignment.maxScore; graded++;
    }
    return { ...category, earned, possible, graded, percent: possible ? earned / possible * 100 : null };
  });
}
