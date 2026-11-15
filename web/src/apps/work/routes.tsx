import { useNavigate } from 'react-router-dom';
import { Route, Routes } from 'react-router-dom';
import { WorkHomePage } from './pages/WorkHomePage';
import { WorkTaskPage } from './pages/WorkTaskPage';
import { WorkCreatePage } from './pages/WorkCreatePage';
import { WorkMinePage } from './pages/WorkMinePage';

/** SruWork space: routes mounted by the shell at /apps/work. */
export default function WorkRoutes() {
  return (
    <Routes>
      <Route index element={<WorkHomePage />} />
      <Route path="new" element={<WorkCreatePage />} />
      <Route path="mine" element={<WorkMinePage />} />
      <Route path="task/:id" element={<WorkTaskPage />} />
      <Route path="*" element={<WorkHomePage />} />
    </Routes>
  );
}
