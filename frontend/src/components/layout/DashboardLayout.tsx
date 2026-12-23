import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';

export function DashboardLayout() {
  const { user, isDemoMode } = useAuth();
  const [collapsed, setCollapsed] = useState(() => Boolean(user?.preferences?.compactSidebar));
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-50">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div
        className={`flex min-h-screen flex-col transition-all duration-200 ${
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-64'
        }`}
      >
        <Navbar onOpenMobileMenu={() => setMobileOpen(true)} />

        {isDemoMode && (
          <div className="border-b border-red-500/20 bg-red-950/25 px-4 py-1.5 text-center text-xs text-red-200/90 sm:px-6">
            Demo Testing Mode active — displaying sample data locally. Frontend route guards do not substitute for backend security.
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
