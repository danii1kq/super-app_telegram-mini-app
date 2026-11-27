import { Route, Routes } from 'react-router-dom';
import { PulseHomePage } from './pages/PulseHomePage';
import { PulseMeetingPage } from './pages/PulseMeetingPage';

/** SruPulse space: routes mounted by the shell at /apps/pulse. */
export default function PulseRoutes() {
  return (
    <Routes>
      <Route index element={<PulseHomePage />} />
      <Route path="meetings/:id" element={<PulseMeetingPage />} />
    </Routes>
  );
}
