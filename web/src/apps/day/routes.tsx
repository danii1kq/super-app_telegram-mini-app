import { Route, Routes } from 'react-router-dom';
import { DayHomePage } from './pages/DayHomePage';
import { DayWeatherPage } from './pages/DayWeatherPage';
import { ForwardDraftPage } from './pages/ForwardDraftPage';

/** SruDay space: routes mounted by the shell at /apps/day. */
export default function DayRoutes() {
  return (
    <Routes>
      <Route index element={<DayHomePage />} />
      <Route path="weather" element={<DayWeatherPage />} />
      <Route path="forward/:token" element={<ForwardDraftPage />} />
    </Routes>
  );
}
