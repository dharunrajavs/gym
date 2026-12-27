import {
  Bell,
  ChevronRight,
  LogOut,
  Menu,
  Search,
  Settings,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import { notificationService, traineeService } from '../../services/apiService';
import type { Notification, Trainee } from '../../types';
import { formatDateTime, ROLE_LABELS } from '../../utils/formatters';
import { Avatar } from '../ui/Avatar';

interface NavbarProps {
  onOpenMobileMenu: () => void;
}

interface RouteMeta {
  title: string;
  breadcrumb: string[];
}

function getRouteMeta(pathname: string): RouteMeta {
  if (pathname.startsWith('/admin/dashboard')) {
    return { title: 'Administrator Dashboard', breadcrumb: ['Home', 'Admin Dashboard'] };
  }
  if (pathname.startsWith('/trainer/trainees')) {
    return { title: 'Trainee Management', breadcrumb: ['Home', 'Trainees'] };
  }
  if (pathname.startsWith('/trainer/workout-plans')) {
    return { title: 'Workout Plans & Logs', breadcrumb: ['Home', 'Workout Plans'] };
  }
  if (pathname.startsWith('/trainer/nutrition-plans')) {
    return { title: 'Nutrition Plans & Meal Logs', breadcrumb: ['Home', 'Nutrition Plans'] };
  }
  if (pathname.startsWith('/trainer/dashboard')) {
    return { title: 'Trainer Dashboard', breadcrumb: ['Home', 'Trainer Dashboard'] };
  }
  if (pathname.startsWith('/trainee/workouts')) {
    return { title: 'Workouts & Logs', breadcrumb: ['Home', 'Workouts'] };
  }
  if (pathname.startsWith('/trainee/nutrition')) {
    return { title: 'Nutrition & Meal Logs', breadcrumb: ['Home', 'Nutrition'] };
  }
  if (pathname.startsWith('/trainee/dashboard')) {
    return { title: 'My Fitness Dashboard', breadcrumb: ['Home', 'Trainee Dashboard'] };
  }
  if (pathname.match(/^\/trainees\/.+/)) {
    return { title: 'Trainee Profile', breadcrumb: ['Home', 'Trainees', 'Detail'] };
  }
  if (pathname.startsWith('/trainees')) {
    return { title: 'Trainee Management', breadcrumb: ['Home', 'Trainees'] };
  }
  if (pathname.startsWith('/trainers')) {
    return { title: 'Trainer Directory', breadcrumb: ['Home', 'Trainers'] };
  }
  if (pathname.startsWith('/workout-plans')) {
    return { title: 'Workout Plans', breadcrumb: ['Home', 'Workout Plans'] };
  }
  if (pathname.startsWith('/nutrition-plans')) {
    return { title: 'Nutrition Plans', breadcrumb: ['Home', 'Nutrition Plans'] };
  }
  if (pathname.startsWith('/meal-logs')) {
    return { title: 'Meal Logs', breadcrumb: ['Home', 'Meal Logs'] };
  }
  if (pathname.startsWith('/audit-logs')) {
    return { title: 'Audit & Access Control', breadcrumb: ['Home', 'Audit & Access'] };
  }
  if (pathname.startsWith('/schedule')) {
    return { title: 'Workout Schedule', breadcrumb: ['Home', 'Schedule'] };
  }
  if (pathname.startsWith('/workout-logs')) {
    return { title: 'Workout Logs', breadcrumb: ['Home', 'Workout Logs'] };
  }
  if (pathname.startsWith('/measurements')) {
    return { title: 'Body Measurements', breadcrumb: ['Home', 'Measurements'] };
  }
  if (pathname.startsWith('/progress')) {
    return { title: 'Progress Reports', breadcrumb: ['Home', 'Progress Reports'] };
  }
  if (pathname.startsWith('/ai-insights')) {
    return { title: 'AI Progress Intelligence', breadcrumb: ['Home', 'AI Insights'] };
  }
  if (pathname.startsWith('/feedback')) {
    return { title: 'Feedback & Follow-Up', breadcrumb: ['Home', 'Feedback'] };
  }
  if (pathname.startsWith('/profile')) {
    return { title: 'My Profile', breadcrumb: ['Home', 'Profile'] };
  }
  if (pathname.startsWith('/settings')) {
    return { title: 'Settings', breadcrumb: ['Home', 'Settings'] };
  }
  return { title: 'PulseTrack Pro', breadcrumb: ['Home'] };
}

const ADMIN_HIDDEN_PREFIXES = [
  '/workout-plans',
  '/nutrition-plans',
  '/meal-logs',
  '/workout-logs',
  '/measurements',
  '/progress',
  '/ai-insights',
];

const TRAINER_REDIRECT_MAP: Array<[string, string]> = [
  ['/meal-logs', '/trainer/nutrition-plans?tab=logs'],
  ['/workout-logs', '/trainer/workout-plans?tab=logs'],
  ['/measurements', '/trainer/trainees'],
  ['/progress', '/trainer/trainees'],
  ['/feedback', '/trainer/dashboard'],
];

const TRAINEE_REDIRECT_MAP: Array<[string, string]> = [
  ['/workout-logs', '/trainee/workouts?tab=logs'],
  ['/workout-plans', '/trainee/workouts'],
  ['/meal-logs', '/trainee/nutrition?tab=logs'],
  ['/nutrition-plans', '/trainee/nutrition'],
  ['/measurements', '/trainee/dashboard#measurements'],
  ['/progress', '/trainee/dashboard#progress'],
  ['/feedback', '/trainee/dashboard#feedback'],
];

export function Navbar({ onOpenMobileMenu }: NavbarProps) {
  const { user, logout, getDashboardHome } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [trainees, setTrainees] = useState<Trainee[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const meta = getRouteMeta(location.pathname);

  useEffect(() => {
    void notificationService.list().then((res) => setNotifications(res.data)).catch(() => {});
    if (user?.role === 'admin' || user?.role === 'trainer') {
      void traineeService.list().then((res) => setTrainees(res.data)).catch(() => {});
    }
    return notificationService.subscribe((next) => setNotifications(next));
  }, [user?.id, user?.role]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setProfileOpen(false);
      if (searchRef.current && !searchRef.current.contains(target)) setSearchOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const quickLinks = useMemo(() => {
    const role = user?.role;
    const pages =
      role === 'admin'
        ? [
            { label: 'Dashboard', to: '/admin/dashboard', hint: 'Studio oversight' },
            { label: 'Trainees', to: '/trainees', hint: 'Roster & profiles' },
            { label: 'Trainers', to: '/trainers', hint: 'Coaching staff' },
            { label: 'Workout Schedule', to: '/schedule', hint: 'Calendar & sessions' },
            { label: 'Feedback & Follow-Up', to: '/feedback', hint: 'Unresolved follow-ups' },
            { label: 'Audit & Access', to: '/audit-logs', hint: 'Security logs & staff' },
            { label: 'Settings', to: '/settings', hint: 'Preferences & profile' },
          ]
        : role === 'trainer'
          ? [
              { label: 'Dashboard', to: '/trainer/dashboard', hint: 'Coaching overview' },
              { label: 'Trainees', to: '/trainees', hint: 'Measurements & progress tabs' },
              { label: 'Workout Plans', to: '/workout-plans', hint: 'Includes Workout Logs tab' },
              { label: 'Nutrition Plans', to: '/nutrition-plans', hint: 'Includes Meal Logs tab' },
              { label: 'Workout Schedule', to: '/schedule', hint: 'Calendar & sessions' },
              { label: 'AI Insights', to: '/ai-insights', hint: 'Assigned AI coaching briefs' },
              { label: 'Settings', to: '/settings', hint: 'Preferences & profile' },
            ]
          : role === 'trainee'
          ? [
              { label: 'Dashboard', to: '/trainee/dashboard', hint: 'Progress, measurements & coach' },
              { label: 'Workouts', to: '/trainee/workouts', hint: 'Plans, Start/Finish & logs' },
              { label: 'Nutrition', to: '/trainee/nutrition', hint: 'Meal plans & logs' },
              { label: 'Schedule', to: '/schedule', hint: 'Upcoming workout sessions' },
              { label: 'AI Insights', to: '/ai-insights', hint: 'Personal session coach' },
              { label: 'Settings', to: '/settings', hint: 'Preferences & profile' },
            ]
          : [
              { label: 'Nutrition Plans', to: '/nutrition-plans', hint: 'Daily meal schedules' },
              { label: 'Meal Logs', to: '/meal-logs', hint: 'Meal adherence & intake' },
              { label: 'Body Measurements', to: '/measurements', hint: 'Weight, BMI & circumference' },
              { label: 'Progress Reports', to: '/progress', hint: 'Analytics & trends' },
              { label: 'AI Insights', to: '/ai-insights', hint: 'Staff nutrition analytics' },
              { label: 'Settings', to: '/settings', hint: 'Preferences & profile' },
            ];

    const q = searchQuery.trim().toLowerCase();
    if (!q) return { pages: pages.slice(0, 6), matchedTrainees: [] as Trainee[] };

    return {
      pages: pages.filter(
        (p) => p.label.toLowerCase().includes(q) || p.hint.toLowerCase().includes(q)
      ),
      matchedTrainees: trainees
        .filter(
          (t) =>
            t.name.toLowerCase().includes(q) || t.email.toLowerCase().includes(q)
        )
        .slice(0, 4),
    };
  }, [searchQuery, trainees, user?.role]);

  const handleMarkAllRead = async () => {
    const res = await notificationService.markAllRead();
    setNotifications(res.data);
  };

  const handleLogout = async () => {
    setProfileOpen(false);
    await logout();
    navigate('/login');
  };

  const handleNavigateSearch = (to: string) => {
    setSearchOpen(false);
    setMobileSearchOpen(false);
    setSearchQuery('');
    navigate(to);
  };

  const renderSearchResults = () => (
    <>
      {quickLinks.matchedTrainees.length > 0 && (
        <div className="mb-2">
          <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Trainees
          </p>
          {quickLinks.matchedTrainees.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleNavigateSearch(`/trainees/${t.id}`)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-zinc-800 cursor-pointer"
            >
              <Avatar name={t.name} size="xs" />
              <div className="min-w-0">
                <p className="truncate font-medium text-zinc-100">{t.name}</p>
                <p className="truncate text-xs text-zinc-400">{t.email}</p>
              </div>
            </button>
          ))}
        </div>
      )}

      <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        Navigation
      </p>
      {quickLinks.pages.length === 0 ? (
        <p className="px-2.5 py-3 text-xs text-zinc-400">No matching results.</p>
      ) : (
        quickLinks.pages.map((p) => (
          <button
            key={p.to}
            type="button"
            onClick={() => handleNavigateSearch(p.to)}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-zinc-800 cursor-pointer"
          >
            <span className="font-medium text-zinc-200">{p.label}</span>
            <span className="text-xs text-zinc-500">{p.hint}</span>
          </button>
        ))
      )}
    </>
  );

  return (
    <header className="sticky top-0 z-20 shrink-0 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-xs">
      <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
        {/* Left: Mobile trigger + Breadcrumb & Title */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 lg:hidden cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1 text-xs text-zinc-500">
              {meta.breadcrumb.map((crumb, idx) => (
                <span key={crumb} className="inline-flex items-center gap-1">
                  {idx > 0 && <ChevronRight className="h-3 w-3" />}
                  {idx === 0 ? (
                    <Link
                      to={getDashboardHome()}
                      className="hover:text-red-400 transition-colors"
                    >
                      {crumb}
                    </Link>
                  ) : (
                    <span
                      className={
                        idx === meta.breadcrumb.length - 1
                          ? 'font-medium text-zinc-300'
                          : ''
                      }
                    >
                      {crumb}
                    </span>
                  )}
                </span>
              ))}
            </nav>
            <h2 className="truncate text-sm font-semibold text-zinc-50 sm:text-base">
              {meta.title}
            </h2>
          </div>
        </div>

        {/* Right: Global Search + Notifications + Profile */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Mobile Search Trigger */}
          <button
            type="button"
            onClick={() => setMobileSearchOpen((prev) => !prev)}
            aria-label={mobileSearchOpen ? 'Close search' : 'Open search'}
            aria-expanded={mobileSearchOpen}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50 md:hidden cursor-pointer"
          >
            {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>

          {/* Desktop Global Search */}
          <div ref={searchRef} className="relative hidden md:block w-64 lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="Search pages or trainees..."
              aria-label="Global search"
              className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors focus:border-red-500 focus:bg-zinc-950 focus:outline-none focus:ring-2 focus:ring-red-500/20"
            />

            {searchOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-xl border border-zinc-800 bg-zinc-900 p-2 shadow-2xl z-40">
                {renderSearchResults()}
              </div>
            )}
          </div>

        {/* Notifications */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            aria-label="Notifications"
            className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-50 cursor-pointer"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
                {unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-zinc-800 bg-zinc-900 shadow-2xl z-40">
              <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
                <span className="text-sm font-semibold text-zinc-100">Notifications</span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="text-xs font-medium text-red-400 hover:text-red-300 cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-80 divide-y divide-zinc-800 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="p-6 text-center text-xs text-zinc-400">No notifications yet.</p>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        if (!n.link) return;
                        if (
                          user?.role === 'admin' &&
                          ADMIN_HIDDEN_PREFIXES.some((prefix) => n.link?.startsWith(prefix))
                        ) {
                          navigate('/admin/dashboard');
                          return;
                        }
                        if (user?.role === 'trainer') {
                          const mapped = TRAINER_REDIRECT_MAP.find(([prefix]) =>
                            n.link?.startsWith(prefix)
                          );
                          if (mapped) {
                            navigate(mapped[1]);
                            return;
                          }
                        }
                        if (user?.role === 'trainee') {
                          const mapped = TRAINEE_REDIRECT_MAP.find(([prefix]) =>
                            n.link?.startsWith(prefix)
                          );
                          if (mapped) {
                            navigate(mapped[1]);
                            return;
                          }
                        }
                        navigate(n.link);
                      }}
                      className={`flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-zinc-800/70 cursor-pointer ${
                        n.isRead ? 'bg-zinc-900' : 'bg-red-950/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-100">{n.title}</span>
                        {!n.isRead && (
                          <span className="h-2 w-2 rounded-full bg-red-500 shrink-0" />
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 leading-relaxed">{n.message}</p>
                      <span className="text-[11px] text-zinc-500">
                        {formatDateTime(n.createdAt)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Dropdown */}
        {user && (
          <div ref={profileRef} className="relative">
            <button
              type="button"
              onClick={() => setProfileOpen((prev) => !prev)}
              aria-label="Open profile menu"
              className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900 py-1 pl-1.5 pr-2.5 transition-colors hover:bg-zinc-800 cursor-pointer"
            >
              <Avatar name={user.name} src={user.avatarUrl} size="xs" />
              <div className="hidden sm:block text-left leading-tight">
                <p className="text-xs font-semibold text-zinc-100">{user.name}</p>
                <p className="text-[11px] text-zinc-400">{ROLE_LABELS[user.role]}</p>
              </div>
            </button>

            {profileOpen && (
              <div className="absolute right-0 mt-2 w-56 rounded-xl border border-zinc-800 bg-zinc-900 p-1.5 shadow-2xl z-40">
                <div className="border-b border-zinc-800 px-3 py-2 mb-1">
                  <p className="truncate text-sm font-semibold text-zinc-100">{user.name}</p>
                  <p className="truncate text-xs text-zinc-400">{user.email}</p>
                </div>
                <Link
                  to="/profile"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
                >
                  <UserIcon className="h-4 w-4 text-zinc-400" />
                  <span>My Profile</span>
                </Link>
                <Link
                  to="/settings"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
                >
                  <Settings className="h-4 w-4 text-zinc-400" />
                  <span>Settings</span>
                </Link>
                <div className="my-1 border-t border-zinc-800" />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Mobile Global Search Drawer */}
      {mobileSearchOpen && (
        <div className="border-t border-zinc-800 bg-zinc-950 px-4 py-3 md:hidden">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pages or trainees..."
              aria-label="Mobile global search"
              className="h-10 w-full rounded-lg border border-zinc-800 bg-zinc-900 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/20"
            />
          </div>
          <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900 p-2">
            {renderSearchResults()}
          </div>
        </div>
      )}
    </header>
  );
}
