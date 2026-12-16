import { lazy, Suspense, useMemo } from "react";
import { Link } from "react-router-dom";
import type { StudentExperience } from "../../domain/types";
import GradeDisplay from "../GradeDisplay/GradeDisplay";
import StudentName from "../Students/StudentName";
import TestQuizResults from "../Assessments/TestQuizResults";
import "../../pages/Grades/Grades.css";
const Reports = lazy(() => import("../../pages/Reports/Reports"));
export default function StudentView({ experience, leaderboardsHref = "/leaderboards" }: { experience: StudentExperience; leaderboardsHref?: string }) {
  const data = experience.grades;
  const reportService = useMemo(() => ({
    list: async () => experience.progressReports.map(item => ({ id: item.id, title: item.title, term: item.term, revision: item.revision, updatedAt: item.updatedAt, semester: item.semester, classSubject: item.classSubject, classSection: item.classSection })),
    get: async (id: string) => {
      const book = experience.progressReports.find(item => item.id === id);
      if (!book) throw new Error("This progress report is not available.");
      return book;
    },
  }), [experience.progressReports]);
  return <section className="grades-page student-view">
    <header className="grades-heading"><span className="student-avatar" aria-hidden="true">{data.student.name.slice(0, 1).toUpperCase()}</span><div><p className="eyebrow">Your classroom</p><h1>My Grades</h1><StudentName name={data.student.name} /></div></header>
    <div className="grades-grid">
      <article className="grade-card"><div className="grade-card__header"><span>Assigned class</span><h2>{[data.student.subject, data.student.section].filter(Boolean).join(" · ") || "No class assigned"}</h2></div><div className="grade-card__current"><span>Overall grade</span><GradeDisplay grade={data.overallGrade} /></div><p className="grade-card__note">Your current overall grade, entered by your teacher.</p></article>
      <article className="grade-card assessments-card"><div className="section-heading"><div><h2>Tests &amp; Quizzes</h2><p>Your scores and upcoming grading.</p></div></div>
        {!!data.testsQuizzes.length && <TestQuizResults items={data.testsQuizzes} />}
        {!data.testsQuizzes.length && !data.assessments.length && <p>Your teacher has not added any results yet.</p>}
        <ul className="assessment-list">{data.assessments.map(item => <li key={item.id}><div><strong>{item.title}</strong><p>{item.date}</p></div><span>{Math.round(item.score / item.maxScore * 1000) / 10}% <small>({item.score}/{item.maxScore})</small></span></li>)}</ul>
      </article>
    </div>
    <div className="student-extras">{experience.leaderboardEnabled && <Link className="gb-roster-link" to={leaderboardsHref}>Leader Boards</Link>}</div>
    {experience.progressReportsEnabled ? experience.progressReports.length ? <Suspense fallback={<p role="status">Loading progress report…</p>}><Reports service={reportService} studentMode /></Suspense> : <p>Your teacher has enabled progress reports. A saved semester report will appear when available.</p> : <p className="student-sharing-note">Your teacher has not shared progress reports for this class.</p>}
  </section>;
}
