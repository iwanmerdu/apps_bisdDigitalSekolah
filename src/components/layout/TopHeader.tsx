import React from 'react';
import { Database, LogOut, Menu } from 'lucide-react';
import { getNavItemById } from '../../config/navigation';
import { ROLE_LABELS, type AcademicYear, type MenuId, type School, type UserProfile } from '../../types/database';

interface TopHeaderProps {
  activeMenu: MenuId;
  profile: UserProfile;
  school: School | null;
  activeAcademicYear: AcademicYear | null;
  onOpenMobileMenu: () => void;
  onOpenConfig: () => void;
  onSignOut: () => void;
}

export function TopHeader({
  activeMenu,
  profile,
  school,
  activeAcademicYear,
  onOpenMobileMenu,
  onOpenConfig,
  onSignOut,
}: TopHeaderProps) {
  const navItem = getNavItemById(activeMenu);
  const initials = profile.full_name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const [logoError, setLogoError] = React.useState(false);

  React.useEffect(() => {
    setLogoError(false);
  }, [school?.logo_url]);

  const safeLogoUrl =
    school?.logo_url && /^https?:\/\//i.test(school.logo_url) && !logoError
      ? school.logo_url
      : null;

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
      {/* Zona Kiri: Hamburger Mobile + Logo Sekolah (jika ada) + Breadcrumb Kontekstual */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Buka menu navigasi"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        {safeLogoUrl && (
          <div className="hidden h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1 md:flex">
            <img
              src={safeLogoUrl}
              alt={`Logo ${school?.name ?? 'Sekolah'}`}
              referrerPolicy="no-referrer"
              onError={() => setLogoError(true)}
              className="h-full w-full object-contain"
            />
          </div>
        )}

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <span className="hidden truncate sm:inline">{navItem.section}</span>
            <span className="hidden sm:inline" aria-hidden="true">/</span>
            <span className="truncate font-semibold text-slate-900">{navItem.label}</span>
          </div>
          <p className="hidden truncate text-[11px] text-slate-500 md:block">
            {school ? `${school.name} (NPSN ${school.npsn})` : 'Identitas sekolah belum diisi'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">
              {activeAcademicYear
                ? `TP ${activeAcademicYear.name} Semester ${activeAcademicYear.semester === 1 ? 'Ganjil' : 'Genap'}`
                : 'Tahun Pelajaran belum aktif'}
            </span>
          </p>
        </div>
      </div>

      {/* Zona Kanan: Konfigurasi & Profil Pengguna */}
      <div className="flex shrink-0 items-center gap-3 sm:gap-4">
        <button
          type="button"
          onClick={onOpenConfig}
          className="hidden h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 sm:inline-flex"
        >
          <Database className="h-3.5 w-3.5 text-[#1E3A8A]" />
          Supabase
        </button>

        <div className="hidden h-6 w-px bg-slate-200 sm:block" aria-hidden="true" />

        <div className="flex items-center gap-2.5">
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F172A] text-xs font-semibold text-white"
          >
            {initials || 'US'}
          </div>
          <div className="hidden max-w-44 text-left sm:block">
            <p className="truncate text-xs font-semibold text-slate-900">{profile.full_name}</p>
            <p className="truncate text-[11px] text-slate-500">
              {ROLE_LABELS[profile.role]}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          aria-label="Keluar dari akun"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Keluar</span>
        </button>
      </div>
    </header>
  );
}
