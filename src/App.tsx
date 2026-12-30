import React, { useState, useEffect, Suspense, lazy } from 'react';
import { AuthEngine, FirestoreEngine, type AuthSessionUser } from './core/firebase/firebaseConfig';
import { initializeSeedData } from './core/seedData';
import { FiscalService } from './core/services/fiscalService';
import { PermissionsService } from './core/services/permissionsService';
import { ErrorBoundary } from './core/components/ErrorBoundary';
import { ToastProvider } from './core/components/DesignSystem';
import { LoginScreen } from './core/auth/LoginScreen';
import { UnmappedUserScreen } from './core/auth/UnmappedUserScreen';
import { MustChangePasswordModal } from './core/auth/MustChangePasswordModal';
import { AppShell } from './core/components/AppShell';
import type { Employee, AppRoute, Quarter } from './core/types';

// Lazy-load feature modules so the initial login & shell download only a fraction of JS
const EmployeeMasterList = lazy(() =>
  import('./core/directory/EmployeeMasterList').then((m) => ({
    default: m.EmployeeMasterList,
  }))
);
const MyProfilePage = lazy(() =>
  import('./core/directory/MyProfilePage').then((m) => ({
    default: m.MyProfilePage,
  }))
);
const PerformModule = lazy(() =>
  import('./modules/perform/PerformModule').then((m) => ({
    default: m.PerformModule,
  }))
);
const ShowUpModule = lazy(() =>
  import('./modules/showup/ShowUpModule').then((m) => ({
    default: m.ShowUpModule,
  }))
);
const ConnectModule = lazy(() =>
  import('./modules/connect/ConnectModule').then((m) => ({
    default: m.ConnectModule,
  }))
);

export const App: React.FC = () => {
  const [bootstrapped, setBootstrapped] = useState(false);
  const [authUser, setAuthUser] = useState<AuthSessionUser | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [currentRoute, setCurrentRoute] = useState<AppRoute>('/perform');

  const initialFiscal = FiscalService.getInitialLocal();
  const [fiscalYear, setFiscalYear] = useState<string>(initialFiscal.fiscalYear);
  const [quarter, setQuarter] = useState<Quarter>(initialFiscal.quarter);

  useEffect(() => {
    let unsubAuth: (() => void) | null = null;
    let unsubEmp: (() => void) | null = null;
    let unsubFiscal: (() => void) | null = null;

    let mounted = true;
    const bootDone = () => {
      if (!mounted) return;
      setBootstrapped(true);
      if (!unsubAuth) {
        unsubAuth = AuthEngine.onAuthStateChanged((user) => {
          setAuthUser(user);
        });
      }
      if (!unsubEmp) {
        unsubEmp = FirestoreEngine.subscribeCollection<Employee>(
          'employees',
          (items) => {
            setEmployees(items);
          }
        );
      }
      if (!unsubFiscal) {
        unsubFiscal = FiscalService.subscribeFiscalContext((ctx) => {
          setFiscalYear(ctx.fiscalYear);
          setQuarter(ctx.quarter);
        });
      }
    };

    const safetyTimer = setTimeout(bootDone, 1200);
    initializeSeedData()
      .catch(() => {
        // Proceed with local cache even if a non-critical seed step fails
      })
      .finally(() => {
        clearTimeout(safetyTimer);
        bootDone();
      });

    return () => {
      mounted = false;
      clearTimeout(safetyTimer);
      if (unsubAuth) unsubAuth();
      if (unsubEmp) unsubEmp();
      if (unsubFiscal) unsubFiscal();
    };
  }, []);

  if (!bootstrapped) {
    return (
      <div className="min-h-screen bg-neutral-50 text-neutral-900 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-lg bg-white border border-neutral-200 flex items-center justify-center mx-auto p-1 shadow-2xs">
            <img
              src="/logo.png"
              alt="Grattitude Synergy Logo"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="text-sm font-bold text-neutral-900">
            Grattitude Synergy — Employee Portal
          </div>
          <div className="text-xs text-neutral-500">
            Initializing Persistent Firestore Multi-Tab Cache & 75 Master KPIs
          </div>
        </div>
      </div>
    );
  }

  // 1. Unauthenticated -> Render Standard Login Screen
  if (!authUser) {
    return (
      <ErrorBoundary>
        <ToastProvider>
          <LoginScreen />
        </ToastProvider>
      </ErrorBoundary>
    );
  }

  // Resolve matching employee record in `employees` collection by UID or Email
  const currentEmployee =
    employees.find(
      (e) =>
        e.id.toLowerCase() === authUser.uid.toLowerCase() ||
        e.email.toLowerCase() === authUser.email.toLowerCase()
    ) || null;

  // 2. Unmapped User Barrier (UnmappedUserScreen.tsx)
  if (!currentEmployee) {
    return (
      <ErrorBoundary>
        <UnmappedUserScreen
          email={authUser.email}
          uid={authUser.uid}
          onSignOut={() => AuthEngine.signOut()}
        />
      </ErrorBoundary>
    );
  }

  // Ensure route is permitted for currentEmployee
  const safeRoute: AppRoute = PermissionsService.canAccessModule(
    currentEmployee,
    currentRoute
  )
    ? currentRoute
    : PermissionsService.getDefaultRoute(currentEmployee);

  return (
    <ErrorBoundary>
      <ToastProvider>
        {/* 3. First-Login Mandatory Password Reset Modal */}
        {currentEmployee.mustChangePassword && (
          <MustChangePasswordModal
            employee={currentEmployee}
            onPasswordUpdated={() => {}}
          />
        )}

        <AppShell
          currentEmployee={currentEmployee}
          currentRoute={safeRoute}
          onNavigate={(r) => setCurrentRoute(r)}
          fiscalYear={fiscalYear}
          quarter={quarter}
          onFiscalChange={(fy, q) => {
            setFiscalYear(fy);
            setQuarter(q);
          }}
          onSignOut={() => AuthEngine.signOut()}
        >
          <Suspense
            fallback={
              <div className="p-8 bg-white border border-neutral-200 rounded-xl text-center text-xs text-neutral-500">
                Loading module...
              </div>
            }
          >
            {safeRoute === '/perform' && (
              <PerformModule
                currentEmployee={currentEmployee}
                fiscalYear={fiscalYear}
                quarter={quarter}
                onQuarterChange={(q) => setQuarter(q)}
              />
            )}

            {safeRoute === '/showup' && (
              <ShowUpModule currentEmployee={currentEmployee} />
            )}

            {safeRoute === '/connect' && (
              <ConnectModule currentEmployee={currentEmployee} />
            )}

            {safeRoute === '/profile' && (
              <MyProfilePage currentEmployee={currentEmployee} />
            )}

            {safeRoute === '/employee-management' && (
              <EmployeeMasterList
                currentEmployee={currentEmployee}
                fiscalYear={fiscalYear}
              />
            )}
          </Suspense>
        </AppShell>
      </ToastProvider>
    </ErrorBoundary>
  );
};

export default App;
