import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Globe, LogOut, Menu, X, Link2 } from 'lucide-react';
import { AarogyaLogo } from './AarogyaLogo';
import { useApp } from '../context/AppContext';
import { isAnonymousFirebaseUser, linkAnonymousWithGoogle } from '../lib/firebase';
import { upgradeLinkedDemoProfileInFirestore } from '../lib/firestoreApi';

export interface NavItem {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface DashboardShellProps {
  roleLabel: string;
  userIdCode?: string;
  navItems: NavItem[];
  activeKey: string;
  onSelectKey: (key: string) => void;
  banner?: React.ReactNode;
  children: React.ReactNode;
}

export const DashboardShell: React.FC<DashboardShellProps> = ({
  roleLabel,
  userIdCode,
  navItems,
  activeKey,
  onSelectKey,
  banner,
  children,
}) => {
  const { auth, logout, unreadCount, toggleLang, t, lowBandwidth, setLowBandwidth, refreshAuth, notify } = useApp();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const isAnonDemo = auth.provider === 'firebase' && isAnonymousFirebaseUser();

  const handleLinkGoogle = async () => {
    setLinkingGoogle(true);
    try {
      const linked = await linkAnonymousWithGoogle();
      await upgradeLinkedDemoProfileInFirestore(linked.email || undefined);
      await refreshAuth();
      notify('Google account linked! Your records are now persistent across devices.', 'success');
    } catch (err: any) {
      const msg = err?.message || 'Could not link Google account.';
      if (!msg.includes('popup-closed-by-user')) {
        notify(msg, 'error');
      }
    } finally {
      setLinkingGoogle(false);
    }
  };

  const todayLabel = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-[#FAFAFB] text-[#101114] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[256px] shrink-0 flex-col bg-white border-r border-[#E5E7EB] sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center border-b border-[#E5E7EB]">
          <Link to="/" aria-label="Aarogya Home">
            <AarogyaLogo brandText={t.brand} />
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeKey === item.key;
            return (
              <button
                key={item.key}
                onClick={() => onSelectKey(item.key)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EAF1FF] text-[#2457D6]'
                    : 'text-[#4B5563] hover:bg-[#F6F7F9] hover:text-[#101114]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="text-[11px] font-semibold font-mono tabular-nums bg-[#2457D6] text-white px-1.5 py-0.5 rounded-full">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E5E7EB] space-y-2">
          <button
            onClick={() => setLowBandwidth(!lowBandwidth)}
            className="w-full text-left px-3 py-2 rounded-lg text-[12px] text-[#727780] hover:bg-[#F6F7F9] transition-colors cursor-pointer"
          >
            Low-bandwidth mode: <strong className="text-[#101114]">{lowBandwidth ? 'On' : 'Off'}</strong>
          </button>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[14px] font-medium text-[#DC2626] hover:bg-red-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            {t.common.logout}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/30" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-10 w-[270px] bg-white h-full flex flex-col border-r border-[#E5E7EB]">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#E5E7EB]">
              <AarogyaLogo brandText={t.brand} />
              <button onClick={() => setSidebarOpen(false)} aria-label="Close menu" className="p-1.5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeKey === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => {
                      onSelectKey(item.key);
                      setSidebarOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-[14px] font-medium ${
                      active ? 'bg-[#EAF1FF] text-[#2457D6]' : 'text-[#4B5563]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="text-[11px] font-semibold bg-[#2457D6] text-white px-1.5 py-0.5 rounded-full">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#E5E7EB]">
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[14px] font-medium text-[#DC2626]"
              >
                <LogOut className="w-4 h-4" />
                {t.common.logout}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#E5E7EB] px-4 md:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#E5E7EB]"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="truncate text-[13px] text-[#727780] flex items-center gap-2">
              <span className="font-semibold text-[#101114]">{roleLabel}</span>
              {userIdCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#2457D6] font-medium">{userIdCode}</span>
                </>
              )}
              <span className="hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline tabular-nums">{todayLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] px-3 py-1.5 text-[12px] font-medium text-[#101114] hover:bg-[#F6F7F9] cursor-pointer"
              aria-label="Switch language"
            >
              <Globe className="w-3.5 h-3.5 text-[#2457D6]" />
              {t.nav.switchLang}
            </button>
            <button
              onClick={() => onSelectKey('notifications')}
              className="relative p-2 rounded-full border border-[#E5E7EB] hover:bg-[#F6F7F9] cursor-pointer"
              aria-label={`Notifications (${unreadCount} unread)`}
            >
              <Bell className="w-4 h-4 text-[#101114]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              onClick={() => onSelectKey('profile')}
              className="hidden sm:inline-flex items-center gap-2 pl-2 pr-3 py-1 rounded-full border border-[#E5E7EB] hover:bg-[#F6F7F9] cursor-pointer"
            >
              <span className="w-6 h-6 rounded-full bg-[#EAF1FF] text-[#2457D6] text-[11px] font-bold flex items-center justify-center">
                {(auth.user?.fullName || 'U').slice(0, 1).toUpperCase()}
              </span>
              <span className="text-[13px] font-medium text-[#101114] max-w-[130px] truncate">
                {auth.user?.fullName || 'Account'}
              </span>
            </button>
          </div>
        </header>

        {isAnonDemo && (
          <div className="bg-[#EAF1FF] border-b border-[#BFDBFE] px-4 md:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <span className="text-[#1E3A8A]">
              Demo Firestore session active. Link Google to save records persistently across devices.
            </span>
            <button
              type="button"
              onClick={handleLinkGoogle}
              disabled={linkingGoogle}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#2457D6] text-white px-3.5 py-1 text-[12px] font-medium hover:bg-[#1E47B0] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5" />
              {linkingGoogle ? 'Linking...' : 'Link Google Account'}
            </button>
          </div>
        )}

        {banner}

        <main className="flex-1 p-4 md:p-8 max-w-[1160px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
