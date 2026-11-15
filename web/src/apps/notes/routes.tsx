import { Route, Routes } from 'react-router-dom';
import { NotesRetiredPage } from './NotesRetiredPage';

/**
 * SruNotes space: retired. Every path under /apps/notes shows the same notice,
 * including old deep links to a single note.
 */
export default function NotesRoutes() {
  return (
    <Routes>
      <Route path="*" element={<NotesRetiredPage />} />
    </Routes>
  );
}
