import React, { useEffect } from 'react';
import {
  Activity,
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  BarChart3,
  BookOpenCheck,
  Building2,
  CalendarRange,
  Database,
  FileSpreadsheet,
  GraduationCap,
  HardDriveDownload,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Printer,
  School,
  ShieldUser,
  UserCheck,
  UserPlus,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { NAVIGATION_ITEMS, NAV_SECTIONS } from '../../config/navigation';
import type { MenuId, UserRole } from '../../types/database';

const MENU_ICONS: Record<MenuId, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  'data-induk-siswa': Users,
  'penerimaan-siswa-baru': UserPlus,
  'orang-tua-wali': UsersRound,
  'riwayat-pendidikan': History,
  'guru-ptk': UserCheck,
  'kelas-rombel': Building2,
  'tahun-pelajaran': CalendarRange,
  'kenaikan-kelas': ArrowUpRight,
  mutasi: ArrowLeftRight,
  kelulusan: GraduationCap,
  alumni: Award,
  'import-dapodik': FileSpreadsheet,
  laporan: BarChart3,
  'cetak-buku-induk': Printer,
  'pengaturan-sekolah': School,
  'manajemen-pengguna': ShieldUser,
  'log-aktivitas': Activity,
  'backup-restore': HardDriveDownload,
};

interface SidebarProps {
  activeMenu: MenuId;
  userRole: UserRole;
  schoolName: string | null;
  schoolLevel: string | null;
  schoolLogoUrl: string | null;
  mobileOpen: boolean;
  onSelectMenu: (menu: MenuId) => void;
  onCloseMobile: () => void;
  onOpenConfig: () => void;
  onSignOut: () => void;
}

export function Sidebar({
  activeMenu,
  userRole,
  schoolName,
  schoolLevel,
  schoolLogoUrl,
  mobileOpen,
  onSelectMenu,
  onCloseMobile,
  onOpenConfig,
  onSignOut,
}: SidebarProps) {
  const [logoError, setLogoError] = React.useState(false);

  useEffect(() => {
    setLogoError(false);
  }, [schoolLogoUrl]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileOpen, onCloseMobile]);

  const handleNavClick = (menuId: MenuId) => {
    onSelectMenu(menuId);
    onCloseMobile();
  };

  const safeLogoUrl =
    schoolLogoUrl && /^https?:\/\//i.test(schoolLogoUrl) && !logoError ? schoolLogoUrl : null;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0F172A] text-slate-100">
      {/* Brand Header */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800 px-5">
        <div className="flex min-w-0 items-center gap-3">
          {safeLogoUrl ? (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-1 ring-1 ring-white/15">
              <img
                src={safeLogoUrl}
                alt={`Logo ${schoolName ?? 'Sekolah'}`}
                referrerPolicy="no-referrer"
                onError={() => setLogoError(true)}
                className="h-full w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1E3A8A] text-white">
              <BookOpenCheck className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">
              {schoolName || 'BISD'}
            </p>
            <p className="truncate text-[11px] text-slate-400">
              {schoolName
                ? `${schoolLevel ?? 'Sekolah'} · Buku Induk Digital`
                : 'Buku Induk Siswa Digital'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu navigasi"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* 19 Menu Navigasi dalam 5 Kelompok */}
      <nav
        aria-label="Navigasi Utama BISD"
        className="sidebar-scroll flex-1 space-y-6 overflow-y-auto px-3 py-5"
      >
        {NAV_SECTIONS.map((section) => {
          const items = NAVIGATION_ITEMS.filter((item) => item.section === section);
          return (
            <div key={section}>
              <p className="px-3 pb-2 text-[11px] font-semibold tracking-wide text-slate-400">
                {section}
              </p>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const Icon = MENU_ICONS[item.id];
                  const isActive = activeMenu === item.id;
                  const isAllowed = item.allowedRoles.includes(userRole);

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => handleNavClick(item.id)}
                        className={`group flex min-h-10 w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-400 ${
                          isActive
                            ? 'bg-[#1E3A8A] text-white'
                            : isAllowed
                              ? 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                              : 'text-slate-500 hover:bg-slate-800/40 hover:text-slate-400'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive
                                ? 'text-white'
                                : isAllowed
                                  ? 'text-slate-400 group-hover:text-slate-200'
                                  : 'text-slate-600'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {!isAllowed && (
                          <Lock
                            className="h-3.5 w-3.5 shrink-0 text-slate-600"
                            aria-label="Akses terbatas"
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Footer Aksi Sidebar */}
      <div className="shrink-0 space-y-1 border-t border-slate-800 p-3">
        <button
          type="button"
          onClick={() => {
            onOpenConfig();
            onCloseMobile();
          }}
          className="flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          <Database className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="truncate">Konfigurasi Supabase & SQL</span>
        </button>
        <button
          type="button"
          onClick={onSignOut}
          className="flex h-10 w-full items-center gap-2.5 rounded-lg px-3 text-xs font-medium text-slate-300 transition-colors hover:bg-red-950/60 hover:text-red-200"
        >
          <LogOut className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="truncate">Keluar Sesi</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-68 lg:border-r lg:border-slate-800">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu Navigasi">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs transition-opacity"
            onClick={onCloseMobile}
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
