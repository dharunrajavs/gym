import {
  Activity,
  Apple,
  BarChart3,
  Brain,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Dumbbell,
  LayoutDashboard,
  MessageSquareText,
  Ruler,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import type { UserRole } from '../../types';

export interface NavItemConfig {
  label: string;
  to: string;
  icon: LucideIcon;
  roles: UserRole[];
}

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { user, getDashboardHome } = useAuth();
  const role = user?.role ?? 'trainee';

  const navItems: NavItemConfig[] = [
    {
      label: 'Dashboard',
      to: getDashboardHome(role),
      icon: LayoutDashboard,
      roles: ['admin', 'trainer', 'trainee'],
    },
    {
      label: 'Trainees',
      to: '/trainees',
      icon: Users,
      roles: ['admin', 'trainer'],
    },
    {
      label: 'Trainers',
      to: '/trainers',
      icon: UserCheck,
      roles: ['admin'],
    },
    {
      label: 'Workout Plans',
      to: '/workout-plans',
      icon: Dumbbell,
      roles: ['admin', 'trainer', 'trainee'],
    },
    {
      label: 'Nutrition Plans',
      to: '/nutrition-plans',
      icon: Apple,
      roles: ['admin', 'trainer', 'trainee', 'nutrition_professional'],
    },
    {
      label: 'Meal Logs',
      to: '/meal-logs',
      icon: Utensils,
      roles: ['admin', 'trainer', 'trainee', 'nutrition_professional'],
    },
    {
      label: 'Workout Schedule',
      to: '/schedule',
      icon: CalendarDays,
      roles: ['admin', 'trainer', 'trainee'],
    },
    {
      label: 'Workout Logs',
      to: '/workout-logs',
      icon: ClipboardCheck,
      roles: ['admin', 'trainer', 'trainee'],
    },
    {
      label: 'Body Measurements',
      to: '/measurements',
      icon: Ruler,
      roles: ['admin', 'trainer', 'trainee', 'nutrition_professional'],
    },
    {
      label: 'Progress Reports',
      to: '/progress',
      icon: BarChart3,
      roles: ['admin', 'trainer', 'trainee', 'nutrition_professional'],
    },
    {
      label: 'AI Insights',
      to: '/ai-insights',
      icon: Brain,
      roles: ['admin', 'trainer', 'nutrition_professional', 'trainee'],
    },
    {
      label: 'Feedback',
      to: '/feedback',
      icon: MessageSquareText,
      roles: ['admin', 'trainer', 'trainee'],
    },
    {
      label: 'Audit & Access',
      to: '/audit-logs',
      icon: ShieldCheck,
      roles: ['admin'],
    },
    {
      label: 'Settings',
      to: '/settings',
      icon: Settings,
      roles: ['admin', 'trainer', 'trainee', 'nutrition_professional'],
    },
  ];

  const visibleItems = navItems.filter((item) => item.roles.includes(role));

  const renderNavContent = (isMobileDrawer: boolean) => {
    const isCollapsed = !isMobileDrawer && collapsed;
    return (
      <div className="flex h-full flex-col bg-zinc-950 border-r border-zinc-800/90">
        {/* Brand Header */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-zinc-800/80 px-4 ${
            isCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-xs">
              <Activity className="h-5 w-5" />
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold tracking-tight text-zinc-50">
                  PulseTrack
                </span>
                <span className="block truncate text-[11px] font-medium text-zinc-400">
                  Follow-Up Intelligence
                </span>
              </div>
            )}
          </div>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary sidebar navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={isMobileDrawer ? onCloseMobile : undefined}
                title={isCollapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isCollapsed ? 'justify-center px-2' : ''
                  } ${
                    isActive
                      ? 'bg-red-500/15 text-red-400'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-red-500"
                      />
                    )}
                    <Icon
                      className={`h-4.5 w-4.5 shrink-0 ${
                        isActive ? 'text-red-500' : 'text-zinc-500 group-hover:text-zinc-300'
                      }`}
                    />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}

                    {/* Tooltip when collapsed */}
                    {isCollapsed && (
                      <span className="pointer-events-none absolute left-full z-40 ml-3 hidden whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-100 shadow-lg group-hover:block">
                        {item.label}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Collapse Button (Desktop) */}
        {!isMobileDrawer && (
          <div className="border-t border-zinc-800/80 p-3">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 cursor-pointer ${
                isCollapsed ? 'justify-center px-2' : ''
              }`}
            >
              {collapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <>
                  <ChevronLeft className="h-4 w-4" />
                  <span>Collapse sidebar</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block transition-all duration-200 ${
          collapsed ? 'lg:w-[72px]' : 'lg:w-64'
        }`}
      >
        {renderNavContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            {renderNavContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
