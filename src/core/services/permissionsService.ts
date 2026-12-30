import type {
  Employee,
  CorporateRole,
  AppRoute,
  CompensationLockConfig,
  PerformLockConfig,
  GrattitudeAccountsAccessConfig,
} from '../types';

// ============================================================================
// PERMISSIONS & RBAC ENGINE (PermissionsService)
// ============================================================================
// Central authority for module routing, compensation lock enforcement,
// circular reporting prevention, and statutory identifier visibility.

export const PermissionsService = {
  /**
   * Determines whether an authenticated employee can access a given navigation module.
   * - The "Connect (CRM)" module is completely hidden if `hasCrmAccess` is false.
   * - Employee Management is visible to Admin, CEO, Manager, and Advisor (with role-scoped permissions).
   */
  isAccountsProfile(employee: Employee | null): boolean {
    if (!employee) return false;
    return employee.role === 'Accounts' || employee.id === 'ACC-001';
  },

  getDefaultRoute(employee: Employee | null): AppRoute {
    if (this.isAccountsProfile(employee)) return '/showup';
    return '/perform';
  },

  canAccessSalarySlipGeneration(
    employee: Employee | null,
    accountsAccess?: GrattitudeAccountsAccessConfig | null
  ): boolean {
    if (!employee) return false;
    if (this.isAdmin(employee)) return true;
    if (this.isAccountsProfile(employee)) {
      if (accountsAccess && !accountsAccess.isActive) return false;
      if (accountsAccess && !accountsAccess.canAccessSalarySlipGeneration) return false;
      return true;
    }
    return false;
  },

  canAccessStatutoryPayrollManager(
    employee: Employee | null,
    accountsAccess?: GrattitudeAccountsAccessConfig | null
  ): boolean {
    if (!employee) return false;
    if (this.isAdmin(employee) || this.isCEO(employee)) return true;
    if (this.isAccountsProfile(employee)) {
      if (accountsAccess && !accountsAccess.isActive) return false;
      if (accountsAccess && !accountsAccess.canAccessStatutoryPayroll) return false;
      return true;
    }
    return false;
  },

  canAccessModule(employee: Employee | null, route: AppRoute): boolean {
    if (!employee) return false;

    // Grattitude Accounts profile has access ONLY to Show Up (Payroll & Salary Slip Generation)
    if (this.isAccountsProfile(employee)) {
      return route === '/showup';
    }

    switch (route) {
      case '/perform':
      case '/showup':
      case '/profile':
        return true;

      case '/connect':
        return Boolean(employee.hasCrmAccess);

      case '/employee-management':
        return (
          employee.role === 'Admin' ||
          employee.role === 'CEO' ||
          employee.role === 'Manager' ||
          employee.role === 'Advisor'
        );

      default:
        return false;
    }
  },

  isAdmin(employee: Employee | null): boolean {
    return employee?.role === 'Admin';
  },

  isCEO(employee: Employee | null): boolean {
    return employee?.role === 'CEO';
  },

  isAdminOrCEO(employee: Employee | null): boolean {
    return employee?.role === 'Admin' || employee?.role === 'CEO';
  },

  canViewEmployeeKpiProgress(employee: Employee | null): boolean {
    if (!employee) return false;
    if (this.isAdminOrCEO(employee)) return true;
    const nameLower = (employee.name || '').trim().toLowerCase();
    return nameLower.includes('akshay pahade');
  },

  canViewMonthlyAttendanceRegister(employee: Employee | null): boolean {
    if (!employee) return false;
    if (employee.role === 'Admin' || employee.role === 'CEO') return true;
    const normId = this.normalizeEmpId(employee.id);
    const normEcode = this.normalizeEmpId(employee.ecode);
    const nameLower = (employee.name || '').trim().toLowerCase();
    const desigLower = (employee.designation || '').trim().toLowerCase();
    return (
      normId === 'GSLP04' ||
      normEcode === 'GSLP04' ||
      normId === 'GSLP03' ||
      normEcode === 'GSLP03' ||
      nameLower.includes('anindita roy') ||
      desigLower.includes('operations head') ||
      desigLower.includes('head of operations')
    );
  },

  isManager(employee: Employee | null): boolean {
    if (!employee) return false;
    return (
      employee.role === 'Manager' ||
      employee.isManager ||
      employee.role === 'Admin' ||
      employee.role === 'CEO'
    );
  },

  isIntern(employee: Employee | null): boolean {
    if (!employee) return false;
    return employee.level === 0 || employee.role === 'Intern';
  },

  /**
   * Level 0 is strictly Intern across the entire system (never Employee).
   */
  getEffectiveRole(employee: Pick<Employee, 'level' | 'role'>): CorporateRole {
    return employee.level === 0 ? 'Intern' : employee.role;
  },

  normalizeEmpId(id?: string): string {
    return (id || '').trim().toUpperCase().replace(/^#/, '');
  },

  /**
   * Checks whether a reportingManagerId string refers to a given employee (by id, ecode, email, or name).
   */
  matchesEmployeeRef(employee: Employee, ref?: string): boolean {
    if (!ref || !ref.trim()) return false;
    const normRef = this.normalizeEmpId(ref);
    if (!normRef) return false;
    if (
      normRef === this.normalizeEmpId(employee.id) ||
      normRef === this.normalizeEmpId(employee.ecode)
    ) {
      return true;
    }
    const lowerRef = ref.trim().toLowerCase();
    if (employee.email && employee.email.trim().toLowerCase() === lowerRef) {
      return true;
    }
    if (employee.name && employee.name.trim().toLowerCase() === lowerRef) {
      return true;
    }
    return false;
  },

  /**
   * Resolves the assigned Reporting Manager Employee record for a given employee.
   */
  getReportingManager(
    employee: Employee | null,
    allEmployees: Employee[]
  ): Employee | null {
    if (!employee || !employee.reportingManagerId) return null;
    return (
      allEmployees.find(
        (m) =>
          m.id !== employee.id &&
          this.matchesEmployeeRef(m, employee.reportingManagerId)
      ) || null
    );
  },

  /**
   * Returns strictly the direct reports whose reportingManagerId points to `viewer`.
   */
  getDirectReports(
    viewer: Employee | null,
    allEmployees: Employee[]
  ): Employee[] {
    if (!viewer) return [];
    const viewerNormId = this.normalizeEmpId(viewer.id);
    const viewerNormEcode = this.normalizeEmpId(viewer.ecode);

    return allEmployees.filter((emp) => {
      const empNormId = this.normalizeEmpId(emp.id);
      const empNormEcode = this.normalizeEmpId(emp.ecode);
      if (empNormId === viewerNormId || (empNormEcode && empNormEcode === viewerNormEcode)) {
        return false;
      }
      return this.matchesEmployeeRef(viewer, emp.reportingManagerId);
    });
  },

  /**
   * Returns true if `targetEmployeeId` belongs to a direct report of `viewer`.
   */
  isDirectReport(
    viewer: Employee | null,
    targetEmployeeId: string,
    allEmployees: Employee[]
  ): boolean {
    if (!viewer || !targetEmployeeId) return false;
    const targetNorm = this.normalizeEmpId(targetEmployeeId);
    if (!targetNorm) return false;
    return this.getDirectReports(viewer, allEmployees).some(
      (dr) =>
        this.normalizeEmpId(dr.id) === targetNorm ||
        this.normalizeEmpId(dr.ecode) === targetNorm
    );
  },

  /**
   * Returns true if `viewer` is the assigned Reporting Manager of the employee who submitted the request.
   * Always resolves against the employee's current reportingManagerId so previously submitted
   * pending requests are routed to their current Reporting Manager without getting orphaned.
   */
  isReportingManagerOfRequest(
    viewer: Employee | null,
    request: { employeeId: string; employeeName?: string; reportingManagerId?: string },
    allEmployees: Employee[]
  ): boolean {
    if (!viewer) return false;
    const viewerNormId = this.normalizeEmpId(viewer.id);
    const viewerNormEcode = this.normalizeEmpId(viewer.ecode);
    const reqEmpNormId = this.normalizeEmpId(request.employeeId);

    // An employee cannot be the approving reporting manager for their own request
    if (
      (reqEmpNormId && (viewerNormId === reqEmpNormId || viewerNormEcode === reqEmpNormId)) ||
      (request.employeeName &&
        viewer.name &&
        request.employeeName.trim().toLowerCase() === viewer.name.trim().toLowerCase())
    ) {
      return false;
    }

    const targetEmp = allEmployees.find(
      (e) =>
        (reqEmpNormId &&
          (this.normalizeEmpId(e.id) === reqEmpNormId ||
            this.normalizeEmpId(e.ecode) === reqEmpNormId)) ||
        (request.employeeName &&
          e.name.trim().toLowerCase() === request.employeeName.trim().toLowerCase())
    );

    // Prefer the employee's current reportingManagerId from the directory so previously
    // applied requests stay linked to their current Reporting Manager; fall back to
    // the request's stored reportingManagerId if the employee record is unavailable.
    const effectiveManagerRef =
      targetEmp?.reportingManagerId || request.reportingManagerId || '';

    if (!effectiveManagerRef) return false;
    return this.matchesEmployeeRef(viewer, effectiveManagerRef);
  },

  /**
   * Leave & Regularization requests in the approval queue are strictly visible and actionable
   * ONLY by the employee's Reporting Manager and Admin.
   */
  canManageLeaveOrRegularization(
    viewer: Employee | null,
    request: { employeeId: string; employeeName?: string; reportingManagerId?: string },
    allEmployees: Employee[]
  ): boolean {
    if (!viewer) return false;
    if (this.isAdmin(viewer)) return true;
    return this.isReportingManagerOfRequest(viewer, request, allEmployees);
  },

  /**
   * Strict RBAC for Attendance GPS Locations:
   * - ONLY authorized Admin users can view employee GPS locations and location history.
   * - Employees MUST NOT be able to view their own captured GPS location.
   * - Managers MUST NOT have access to any employee GPS location information.
   */
  canAccessEmployeeGpsLocations(viewer: Employee | null): boolean {
    if (!viewer) return false;
    return (
      viewer.role === 'Admin' ||
      viewer.role === 'CEO' ||
      viewer.id === 'EMP-001'
    );
  },

  /**
   * Strict RBAC for Bank & Statutory Tax Identifiers (PAN, Aadhaar, UAN, Bank Account, IFSC):
   * Viewable and editable ONLY by the employee themselves, Admin, or designated Accounts staff.
   */
  canViewBankAndStatutory(viewer: Employee | null, targetEmployee: Employee): boolean {
    if (!viewer) return false;
    if (viewer.role === 'Admin') return true;
    if (viewer.id === targetEmployee.id) return true;
    if (viewer.isAccountsStaff || viewer.department === 'Finance & Accounts') return true;
    return false;
  },

  canEditBankAndStatutory(viewer: Employee | null, targetEmployee: Employee): boolean {
    return this.canViewBankAndStatutory(viewer, targetEmployee);
  },

  /**
   * Checks whether Compensation / CTC / Payslip details are locked for a given viewer & target employee.
   * Admin always bypasses compensation locks.
   */
  isCompensationLockedForViewer(
    viewer: Employee | null,
    targetEmployeeId: string,
    lockConfig: CompensationLockConfig | null
  ): boolean {
    if (!viewer) return true;
    if (viewer.role === 'Admin' || this.isAccountsProfile(viewer)) return false;
    if (!lockConfig || lockConfig.mode === 'unlocked') return false;

    if (lockConfig.mode === 'all') {
      return true;
    }

    if (lockConfig.mode === 'selective') {
      const isSelected = lockConfig.selectedEmployeeIds.includes(targetEmployeeId);
      if (lockConfig.selectiveModeType === 'whitelist') {
        // Only whitelisted employees can view
        return !isSelected;
      } else {
        // Blacklisted employees are locked out
        return isSelected;
      }
    }

    return false;
  },

  /**
   * Checks whether the Perform (KPI Appraisal & OKR) module is locked for a given viewer/target employee.
   * Admin always bypasses Perform module locks.
   */
  isPerformLockedForViewer(
    viewer: Employee | null,
    targetEmployeeId: string,
    lockConfig: PerformLockConfig | null
  ): boolean {
    if (!viewer) return true;
    if (viewer.role === 'Admin' || this.isAccountsProfile(viewer)) return false;
    if (!lockConfig || lockConfig.mode === 'unlocked') return false;

    if (lockConfig.mode === 'all') {
      return true;
    }

    if (lockConfig.mode === 'selective') {
      const isSelected = lockConfig.selectedEmployeeIds.includes(targetEmployeeId);
      if (lockConfig.selectiveModeType === 'whitelist') {
        // Only whitelisted employees can access Perform
        return !isSelected;
      } else {
        // Blacklisted employees are locked out of Perform
        return isSelected;
      }
    }

    return false;
  },

  /**
   * Circular reporting prevention (`checkCircularReporting`):
   * Prevents an employee from being their own manager or creating a reporting loop
   * (e.g., A reports to B, and B is assigned to report to A or A's subordinate).
   */
  checkCircularReporting(
    employeeId: string,
    proposedManagerId: string,
    allEmployees: Employee[]
  ): { isCircular: boolean; chain: string[] } {
    if (!proposedManagerId) {
      return { isCircular: false, chain: [] };
    }
    if (employeeId && employeeId === proposedManagerId) {
      return { isCircular: true, chain: [employeeId, proposedManagerId] };
    }

    const empMap = new Map<string, Employee>();
    allEmployees.forEach((e) => empMap.set(e.id, e));

    const visited = new Set<string>();
    const chain: string[] = [employeeId || 'NEW', proposedManagerId];
    let currentId: string | undefined = proposedManagerId;

    while (currentId) {
      if (employeeId && currentId === employeeId) {
        return { isCircular: true, chain };
      }
      if (visited.has(currentId)) {
        // Existing loop in hierarchy
        return { isCircular: true, chain };
      }
      visited.add(currentId);

      const currentEmp = empMap.get(currentId);
      const nextManagerId = currentEmp?.reportingManagerId;
      if (!nextManagerId) break;

      chain.push(nextManagerId);
      if (employeeId && nextManagerId === employeeId) {
        return { isCircular: true, chain };
      }
      currentId = nextManagerId;
    }

    return { isCircular: false, chain };
  },
};
