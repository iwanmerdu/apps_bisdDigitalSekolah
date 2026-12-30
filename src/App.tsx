/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { BookOpenCheck, Loader2 } from 'lucide-react';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LoginPage } from './components/auth/LoginPage';
import { SupabaseConfigModal } from './components/config/SupabaseConfigModal';
import { MainLayout } from './components/layout/MainLayout';
import { DashboardView } from './components/views/DashboardView';
import { ActivityLogsView } from './components/views/ActivityLogsView';
import { SchoolSettingsView } from './components/views/SchoolSettingsView';
import { UserManagementView } from './components/views/UserManagementView';
import { AcademicYearsView } from './components/views/AcademicYearsView';
import { TeachersView } from './components/views/TeachersView';
import { ClassesView } from './components/views/ClassesView';
import { StudentsView } from './components/views/StudentsView';
import { AdmissionsView } from './components/views/AdmissionsView';
import { ParentsDirectoryView } from './components/views/ParentsDirectoryView';
import { EducationHistoryView } from './components/views/EducationHistoryView';
import { PromotionsView } from './components/views/PromotionsView';
import { TransfersView } from './components/views/TransfersView';
import { GraduationsView } from './components/views/GraduationsView';
import { AlumniView } from './components/views/AlumniView';
import { ImportDapodikView } from './components/views/ImportDapodikView';
import { PrintBukuIndukView } from './components/views/PrintBukuIndukView';
import { ReportsView } from './components/views/ReportsView';
import { BackupRestoreView } from './components/views/BackupRestoreView';
import { ModulePlaceholderView } from './components/views/ModulePlaceholderView';
import { getNavItemById } from './config/navigation';
import type { MenuId } from './types/database';

function BisdApplicationShell() {
  const {
    isLoading,
    session,
    profile,
    school,
    activeAcademicYear,
    signOut,
    notifyConfigUpdated,
  } = useAuth();

  const [activeMenu, setActiveMenu] = useState<MenuId>('dashboard');
  const [selectedPrintStudentId, setSelectedPrintStudentId] = useState<string | null>(null);
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [configModalTab, setConfigModalTab] = useState<'connection' | 'sql'>('connection');

  const openConfigModal = (tab: 'connection' | 'sql' = 'connection') => {
    setConfigModalTab(tab);
    setConfigModalOpen(true);
  };

  const handleShortcutPrint = (studentId: string) => {
    setSelectedPrintStudentId(studentId);
    setActiveMenu('cetak-buku-induk');
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#0F172A] px-6 text-white">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1E3A8A]">
          <BookOpenCheck className="h-6 w-6" />
        </div>
        <div className="mt-5 flex items-center gap-2.5 text-sm font-medium text-slate-200">
          <Loader2 className="h-4 w-4 animate-spin text-blue-300" />
          Memuat Buku Induk Siswa Digital...
        </div>
      </div>
    );
  }

  const isAuthenticated = Boolean(session && profile && profile.is_active);
  const activeNavConfig = getNavItemById(activeMenu);

  const renderActiveView = () => {
    if (!profile) return null;

    switch (activeMenu) {
      case 'dashboard':
        return <DashboardView onSelectMenu={setActiveMenu} onOpenConfig={openConfigModal} />;
      case 'data-induk-siswa':
        return (
          <StudentsView
            onSelectMenu={setActiveMenu}
            onShortcutPrint={handleShortcutPrint}
          />
        );
      case 'penerimaan-siswa-baru':
        return (
          <AdmissionsView
            onSelectMenu={setActiveMenu}
            onShortcutPrint={handleShortcutPrint}
          />
        );
      case 'orang-tua-wali':
        return <ParentsDirectoryView onShortcutPrint={handleShortcutPrint} />;
      case 'riwayat-pendidikan':
        return <EducationHistoryView onShortcutPrint={handleShortcutPrint} />;
      case 'kenaikan-kelas':
        return <PromotionsView onSelectMenu={setActiveMenu} />;
      case 'mutasi':
        return <TransfersView onShortcutPrint={handleShortcutPrint} />;
      case 'kelulusan':
        return <GraduationsView onSelectMenu={setActiveMenu} />;
      case 'alumni':
        return <AlumniView onShortcutPrint={handleShortcutPrint} />;
      case 'import-dapodik':
        return <ImportDapodikView />;
      case 'laporan':
        return <ReportsView />;
      case 'cetak-buku-induk':
        return (
          <PrintBukuIndukView
            initialStudentId={selectedPrintStudentId}
            onClearInitialStudent={() => setSelectedPrintStudentId(null)}
          />
        );
      case 'pengaturan-sekolah':
        return <SchoolSettingsView />;
      case 'manajemen-pengguna':
        return <UserManagementView />;
      case 'tahun-pelajaran':
        return <AcademicYearsView onSelectMenu={setActiveMenu} />;
      case 'guru-ptk':
        return <TeachersView onSelectMenu={setActiveMenu} />;
      case 'kelas-rombel':
        return <ClassesView onSelectMenu={setActiveMenu} />;
      case 'log-aktivitas':
        return <ActivityLogsView />;
      case 'backup-restore':
        return <BackupRestoreView />;
      default:
        return (
          <ModulePlaceholderView
            item={activeNavConfig}
            userRole={profile.role}
            onSelectMenu={setActiveMenu}
            onOpenConfig={openConfigModal}
            selectedStudentId={
              activeMenu === 'cetak-buku-induk' ? selectedPrintStudentId : null
            }
            onClearSelectedStudent={() => setSelectedPrintStudentId(null)}
          />
        );
    }
  };

  return (
    <>
      {isAuthenticated && profile ? (
        <MainLayout
          activeMenu={activeMenu}
          profile={profile}
          school={school}
          activeAcademicYear={activeAcademicYear}
          onSelectMenu={setActiveMenu}
          onOpenConfig={openConfigModal}
          onSignOut={signOut}
        >
          {renderActiveView()}
        </MainLayout>
      ) : (
        <LoginPage onOpenConfig={openConfigModal} />
      )}

      <SupabaseConfigModal
        isOpen={configModalOpen}
        initialTab={configModalTab}
        onClose={() => setConfigModalOpen(false)}
        onConfigSaved={notifyConfigUpdated}
      />
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BisdApplicationShell />
      </AuthProvider>
    </ToastProvider>
  );
}
