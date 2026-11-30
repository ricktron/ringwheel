import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { DataRoot } from './data/DataRoot';
import { useData } from './data/context';
import { AdminPage } from './pages/AdminPage';
import { ClassesPage } from './pages/ClassesPage';
import { PresentDisplayPage } from './pages/PresentDisplayPage';
import { PresentPage } from './pages/PresentPage';
import { SpinPage } from './pages/SpinPage';

/**
 * The spin and admin pages are rebuilt from scratch whenever the storage mode
 * or the selected class changes. That is what keeps a queue, a history list or
 * an unsaved form from one place from ever showing up in another.
 */
function SpinRoute() {
  const { mode, workspace } = useData();
  return <SpinPage key={`${mode}:${workspace.id}`} />;
}

function AdminRoute() {
  const { mode, workspace } = useData();
  return <AdminPage key={`${mode}:${workspace.id}`} />;
}

/** Every page except the student display: they share the app's data root. */
function AppPages() {
  return (
    <DataRoot>
      <Routes>
        <Route path="/" element={<Navigate to="/spin" replace />} />
        <Route path="/spin" element={<SpinRoute />} />
        <Route path="/classes" element={<ClassesPage />} />
        <Route path="/present" element={<PresentPage />} />
        <Route path="/admin" element={<AdminRoute />} />
        {/* Any unknown address goes to the spinner instead of a blank page. */}
        <Route path="*" element={<Navigate to="/spin" replace />} />
      </Routes>
    </DataRoot>
  );
}

function App() {
  return (
    <Router>
      <Routes>
        {/* The student display reads browser storage on its own, read-only. It is kept outside DataRoot,
            which creates a starter class in an empty browser. */}
        <Route path="/present/display" element={<PresentDisplayPage />} />
        <Route path="*" element={<AppPages />} />
      </Routes>
    </Router>
  );
}

export default App;
