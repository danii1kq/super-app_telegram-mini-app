import { Route, Routes } from 'react-router-dom';
import { SkidHomePage } from './SkidHomePage';

export default function SkidRoutes() {
  return <Routes><Route index element={<SkidHomePage />} /></Routes>;
}
