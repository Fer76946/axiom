import { useEffect, useState } from "react";
import { useAuth } from "../../contexts/useAuth";
import { errorMessage, studentExperienceService } from "../../services";
import type { StudentExperience } from "../../domain/types";
import StudentView from "../../components/StudentView/StudentView";
export default function Grades() {
  const { studentSession, logout } = useAuth();
  const [result, setResult] = useState<{ token: string; data: StudentExperience } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const token = studentSession?.token;
  const data = result && result.token === token ? result.data : null;
  useEffect(() => {
    if (!token) return;
    let active = true;
    studentExperienceService.get(token).then(data => { if (active) { setResult({ token, data }); setError(""); } }).catch(cause => { if (active) setError(errorMessage(cause)); });
    return () => { active = false; };
  }, [token, attempt]);
  if (!studentSession) return null;
  if (error) return <div className="feedback feedback--error" role="alert"><p>{error}</p><button onClick={() => { setError(""); setAttempt(value => value + 1); }}>Try again</button><button onClick={() => void logout()}>Sign out</button></div>;
  return data ? <StudentView experience={data} /> : <p className="loading-state" role="status">Loading grades…</p>;
}
