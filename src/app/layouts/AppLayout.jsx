import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';

export default function AppLayout() {
  return <Suspense fallback={<p role="status">Đang tải…</p>}><Outlet /></Suspense>;
}
