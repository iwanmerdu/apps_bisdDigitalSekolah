import React, { useState } from 'react';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';
import type { AcademicYear, MenuId, School, UserProfile } from '../../types/database';

interface MainLayoutProps {
  activeMenu: MenuId;
  profile: UserProfile;
  school: School | null;
  activeAcademicYear: AcademicYear | null;
  onSelectMenu: (menu: MenuId) => void;
  onOpenConfig: (tab?: 'connection' | 'sql') => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export function MainLayout({
  activeMenu,
  profile,
  school,
  activeAcademicYear,
  onSelectMenu,
  onOpenConfig,
  onSignOut,
  children,
}: MainLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 print:bg-white">
      <div className="print:hidden">
        <Sidebar
          activeMenu={activeMenu}
          userRole={profile.role}
          schoolName={school?.name ?? null}
          schoolLevel={school?.level ?? null}
          schoolLogoUrl={school?.logo_url ?? null}
          mobileOpen={mobileOpen}
          onSelectMenu={onSelectMenu}
          onCloseMobile={() => setMobileOpen(false)}
          onOpenConfig={() => onOpenConfig('connection')}
          onSignOut={onSignOut}
        />
      </div>

      <div className="flex min-h-screen flex-col lg:pl-68 print:pl-0">
        <div className="print:hidden">
          <TopHeader
            activeMenu={activeMenu}
            profile={profile}
            school={school}
            activeAcademicYear={activeAcademicYear}
            onOpenMobileMenu={() => setMobileOpen(true)}
            onOpenConfig={() => onOpenConfig('connection')}
            onSignOut={onSignOut}
          />
        </div>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 print:max-w-none print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}
