import { splitStudentName } from "./studentNameDetection.ts";
export function studentNameParts(name: string) {
  const parts = splitStudentName(name);
  if (!parts.error) return { english: parts.english, chinese: parts.chinese };
  const chinese = (name.match(/\p{Script=Han}+/gu) ?? []).join("");
  const english = name.replace(/[（(][\p{Script=Han}·\s]+[）)]/gu, "").replace(/[\p{Script=Han}·]+/gu, "").replace(/\s+/g, " ").trim();
  return { english, chinese };
}
export function combinedStudentName(english: string, chinese: string) {
  if (!english.trim()) throw new Error("Enter an English name.");
  const name = [english.trim(), chinese.trim()].filter(Boolean).join(" ");
  if (name.length > 120) throw new Error("The combined student name must be at most 120 characters.");
  return name;
}
