import { studentNameParts } from "../../domain/studentDisplay";
export default function StudentName({ name, showChinese = true }: { name: string; showChinese?: boolean }) {
  const parts = studentNameParts(name);
  return <span className="student-name-lines"><strong>{parts.english || parts.chinese}</strong>{showChinese && parts.english && parts.chinese && <span lang="zh">{parts.chinese}</span>}</span>;
}
