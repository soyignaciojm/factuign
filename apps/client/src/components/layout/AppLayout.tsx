import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import TrialBanner from './TrialBanner';

export default function AppLayout() {
  return (
    <div className="app-shell flex h-screen overflow-hidden">
      <Sidebar />
      <main className="app-main flex-1 overflow-y-auto">
        <TrialBanner />
        <Outlet />
      </main>
    </div>
  );
}
