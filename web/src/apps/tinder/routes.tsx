import { Route, Routes } from 'react-router-dom';
import { TinderPage } from './pages/TinderPage';
import { MatchesPage } from './pages/MatchesPage';
import { LikesPage } from './pages/LikesPage';
import { CardPage } from './pages/CardPage';

/** SruTinder space: routes mounted by the shell at /apps/tinder. */
export default function TinderRoutes() {
  return (
    <Routes>
      <Route index element={<TinderPage />} />
      <Route path="matches" element={<MatchesPage />} />
      <Route path="likes" element={<LikesPage />} />
      <Route path="u/:id" element={<CardPage />} />
    </Routes>
  );
}
