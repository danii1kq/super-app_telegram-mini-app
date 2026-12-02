import { lazy } from 'react';
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { validShareId } from '@/core/social/shareLinks';
import { useT } from '@/shared/i18n';
import { ReceiptLoadState, receiptUnavailable } from './ReceiptLoadState';
import { useReceipt } from './receipts';
import { SplitHomePage } from './pages/SplitHomePage';

const SplitGroupPage = lazy(() => import('./pages/SplitGroupPage').then(module => ({ default: module.SplitGroupPage })));
const SplitReceiptPage = lazy(() => import('./pages/SplitReceiptPage').then(module => ({ default: module.SplitReceiptPage })));
const SplitDebtsPage = lazy(() => import('./pages/SplitDebtsPage').then(module => ({ default: module.SplitDebtsPage })));
const SplitReportPage = lazy(() => import('./pages/SplitReportPage').then(module => ({ default: module.SplitReportPage })));
const ReceiptDetailsPage = lazy(() => import('./pages/ReceiptDetailsPage').then(module => ({ default: module.ReceiptDetailsPage })));
const SplitInvitePage = lazy(() => import('./pages/SplitInvitePage').then(module => ({ default: module.SplitInvitePage })));
const SplitSettlementsPage = lazy(() => import('./pages/SplitSettlementsPage').then(module => ({ default: module.SplitSettlementsPage })));

/** SruSplit space: routes mounted by the shell at /apps/split. */
export default function SplitRoutes() {
  return (
    <Routes>
      <Route index element={<SplitHomePage />} />
      <Route path="report" element={<SplitReportPage />} />
      <Route path="join/:token" element={<SplitInvitePage />} />
      <Route path="open/:receiptId" element={<OpenReceipt />} />
      <Route path=":groupId" element={<SplitGroupPage />} />
      <Route path=":groupId/receipt" element={<SplitReceiptPage />} />
      <Route path=":groupId/receipts/:receiptId" element={<ReceiptDetailsPage />} />
      <Route path=":groupId/debts" element={<SplitDebtsPage />} />
      <Route path=":groupId/settlements" element={<SplitSettlementsPage />} />
    </Routes>
  );
}

function OpenReceipt() {
  const { receiptId = '' } = useParams();
  const valid = validShareId(receiptId);
  const receipt = useReceipt(valid ? receiptId : '', false);
  const navigate = useNavigate();
  const t = useT();
  const unavailable = !valid || receiptUnavailable(receipt.error);
  if (!unavailable && receipt.isSuccess) {
    return <Navigate replace to={`/apps/split/${receipt.data.group_id}/receipts/${receiptId}`} />;
  }
  return <ReceiptLoadState unavailable={unavailable} failed={receipt.isError} retry={() => void receipt.refetch()}
    back={() => navigate('/apps/split', { replace: true })} backLabel={t('splitBackToGroups')} />;
}
