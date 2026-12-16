import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { lazy, Suspense } from "react";
import MainLayout from "./layouts/MainLayout/MainLayout";
import Grades from "./pages/Grades/Grades";
import Login from "./pages/Login/Login";
import Teacher from "./pages/Teacher/Teacher";
import ProtectedRoute from "./routes/ProtectedRoute";
const Reports = lazy(() => import("./pages/Reports/Reports"));
const Leaderboards = lazy(() => import("./pages/Leaderboards/Leaderboards"));
const Gradebook = lazy(() => import("./pages/Gradebook/Gradebook"));
const GradebookPreview = import.meta.env.DEV ? lazy(() => import("./dev/GradebookPreview")) : null;

function App() {
  return (
    <BrowserRouter>
      <MainLayout>
        <Routes>
          <Route path="/" element={<Login />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          {GradebookPreview && <Route path="/gradebook-preview" element={
            <Suspense fallback={<p className="loading-state">Loading sample gradebook…</p>}><GradebookPreview /></Suspense>
          } />}
          <Route
            path="/grades"
            element={
              <ProtectedRoute requiredRole="student">
                <Grades />
              </ProtectedRoute>
            }
          />
          <Route path="/leaderboards" element={<ProtectedRoute requiredRole="member"><Suspense fallback={<p>Loading Leader Boards…</p>}><Leaderboards /></Suspense></ProtectedRoute>} />
          <Route path="/reports" element={<ProtectedRoute requiredRole="teacher"><Suspense fallback={<p>Loading reports…</p>}><Reports /></Suspense></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
          <Route path="/gradebook" element={
            <ProtectedRoute requiredRole="teacher">
              <Suspense fallback={<p className="loading-state">Loading gradebook…</p>}><Gradebook /></Suspense>
            </ProtectedRoute>
          } />
          <Route
            path="/teacher"
            element={
              <ProtectedRoute requiredRole="teacher">
                <Teacher />
              </ProtectedRoute>
            }
          />
        </Routes>
      </MainLayout>
    </BrowserRouter>
  );
}
export default App;
