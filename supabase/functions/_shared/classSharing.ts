import { bookSemester, withGradebookRoster } from "./gradebook.ts";
import type { GradebookDocument } from "./gradebook.ts";
export type ClassSharing = {
  subject: string;
  section: string;
  reportsEnabled: boolean;
  leaderboardEnabled: boolean;
  leaderboardCount: number;
  revision: number | null;
};
export const defaultClassSharing = (subject: string, section: string): ClassSharing => ({ subject, section, reportsEnabled: false, leaderboardEnabled: false, leaderboardCount: 3, revision: null });
export function sharingForClass(settings: ClassSharing[], subject: string, section: string): ClassSharing {
  return settings.find(item => item.subject === subject && item.section === section) ?? defaultClassSharing(subject, section);
}
export function validateClassSharing(input: unknown): ClassSharing {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid class sharing settings.");
  const item = input as Record<string, unknown>;
  for (const key of ["subject", "section"] as const) if (typeof item[key] !== "string" || !(item[key] as string).trim() || (item[key] as string).trim().length > 120) throw new Error("Choose a subject and class.");
  if (typeof item.reportsEnabled !== "boolean" || typeof item.leaderboardEnabled !== "boolean") throw new Error("Sharing switches must be on or off.");
  if (typeof item.leaderboardCount !== "number" || !Number.isInteger(item.leaderboardCount) || item.leaderboardCount < 1 || item.leaderboardCount > 100) throw new Error("Show between 1 and 100 students in a class leaderboard.");
  if (item.revision !== null && (typeof item.revision !== "number" || !Number.isSafeInteger(item.revision) || item.revision < 1)) throw new Error("Invalid sharing settings revision.");
  return { subject: (item.subject as string).trim(), section: (item.section as string).trim(), reportsEnabled: item.reportsEnabled, leaderboardEnabled: item.leaderboardEnabled, leaderboardCount: item.leaderboardCount, revision: item.revision as number | null };
}
export function ownProgressReports(documents: GradebookDocument[], student: { id: string; name: string; subject: string | null; section: string | null }, settings: ClassSharing[]): GradebookDocument[] {
  const sharing = sharingForClass(settings, student.subject ?? "", student.section ?? "");
  if (!sharing.reportsEnabled) return [];
  const matching = documents.filter(item => (!item.data.classSubject || item.data.classSubject === student.subject) && (!item.data.classSection || item.data.classSection === student.section))
    .sort((a, b) => Number(!!b.data.classSection && !!b.data.classSubject) - Number(!!a.data.classSection && !!a.data.classSubject) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  return (["1", "2"] as const).flatMap(semester => {
    const item = matching.find(book => bookSemester(book.data) === semester);
    // Never return another student's identity or score row, even in legacy all-roster books.
    return item ? [{ ...item, data: withGradebookRoster(item.data, [student]) }] : [];
  });
}
