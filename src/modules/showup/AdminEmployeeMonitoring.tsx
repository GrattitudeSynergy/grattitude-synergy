import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Search,
  CheckCircle2,
  AlertTriangle,
  Eye,
  ShieldAlert,
  ShieldCheck,
  Calendar,
  Clock,
  UserCheck,
  Filter,
  X,
} from 'lucide-react';
import {
  Card,
  Button,
  Badge,
  Table,
  EmptyState,
} from '../../core/components/DesignSystem';
import { FirestoreEngine } from '../../core/firebase/firebaseConfig';
import { PermissionsService } from '../../core/services/permissionsService';
import {
  PolicyEngine,
  formatDecimalHoursToHHMM,
} from './policyEngine';
import { AdminEmployeeCompleteProfileModal } from './AdminEmployeeCompleteProfileModal';
import type {
  Employee,
  ShowupAttendanceRecord,
  ShowupLeaveBalance,
  ShowupLeaveRequest,
  ShowupDocument,
  OpeningLeaveBalanceRecord,
} from '../../core/types';

interface AdminEmployeeMonitoringProps {
  currentAdmin: Employee;
  employees: Employee[];
  attendanceRecords: ShowupAttendanceRecord[];
  leaveBalances: ShowupLeaveBalance[];
  leaveRequests: ShowupLeaveRequest[];
  documents: ShowupDocument[];
}

function evaluateProfileCompletion(emp: Employee): {
  percent: number;
  completedCount: number;
  totalCount: number;
  isComplete: boolean;
  missingFields: string[];
} {
  const checks: Array<{ label: string; filled: boolean }> = [
    { label: 'Phone', filled: Boolean(emp.personal?.phone?.trim()) },
    { label: 'Address', filled: Boolean(emp.personal?.address?.trim()) },
    { label: 'Date of Birth', filled: Boolean(emp.personal?.dateOfBirth?.trim()) },
    {
      label: 'Emergency Contact Name',
      filled: Boolean(emp.personal?.emergencyContactName?.trim()),
    },
    {
      label: 'Emergency Contact Phone',
      filled: Boolean(emp.personal?.emergencyContactPhone?.trim()),
    },
    {
      label: 'Work Location',
      filled: Boolean(emp.employment?.workLocation?.trim()),
    },
    {
      label: 'Reporting Manager',
      filled: Boolean(emp.reportingManagerId?.trim()),
    },
    { label: 'Bank Name', filled: Boolean(emp.bank?.bankName?.trim()) },
    {
      label: 'Bank Account No.',
      filled: Boolean(emp.bank?.accountNumber?.trim()),
    },
    { label: 'IFSC Code', filled: Boolean(emp.bank?.ifscCode?.trim()) },
    { label: 'PAN Number', filled: Boolean(emp.legalIdentity?.panNumber?.trim()) },
    {
      label: 'Aadhaar Number',
      filled: Boolean(emp.legalIdentity?.aadhaarNumber?.trim()),
    },
  ];

  const missingFields = checks.filter((c) => !c.filled).map((c) => c.label);
  const completedCount = checks.length - missingFields.length;
  const percent = Math.round((completedCount / checks.length) * 100);

  return {
    percent,
    completedCount,
    totalCount: checks.length,
    isComplete: missingFields.length === 0,
    missingFields,
  };
}

export const AdminEmployeeMonitoring: React.FC<AdminEmployeeMonitoringProps> = ({
  currentAdmin,
  employees,
  attendanceRecords,
  leaveBalances,
  leaveRequests,
  documents,
}) => {
  const isStrictAdmin = PermissionsService.isAdmin(currentAdmin);
  const [openingBalances, setOpeningBalances] = useState<
    OpeningLeaveBalanceRecord[]
  >([]);

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [profileStatusFilter, setProfileStatusFilter] = useState<
    'ALL' | 'COMPLETE' | 'INCOMPLETE'
  >('ALL');
  const [monthFilter, setMonthFilter] = useState<string>(
    new Date().toISOString().slice(0, 7)
  );
  const [inspectEmpId, setInspectEmpId] = useState<string | null>(null);

  useEffect(() => {
    if (!isStrictAdmin) return;
    const unsub = FirestoreEngine.subscribeCollection<OpeningLeaveBalanceRecord>(
      'showup_opening_leave_balances',
      setOpeningBalances
    );
    return () => unsub();
  }, [isStrictAdmin]);

  if (!isStrictAdmin) {
    return (
      <Card
        title="Access Restricted — Admin Only"
        subtitle="Employee Monitoring is strictly restricted to authorized Admin users."
      >
        <div className="p-6 flex items-center gap-3 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl">
          <ShieldAlert className="w-6 h-6 shrink-0" />
          <div className="text-sm font-semibold">
            You do not have permission to view the Admin Employee Monitoring Dashboard.
          </div>
        </div>
      </Card>
    );
  }

  const monitoredEmployees = useMemo(() => {
    return employees
      .filter((e) => e.id !== 'EMP-001' && e.id !== 'ACC-001' && e.role !== 'Accounts')
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [employees]);

  const departments = useMemo(
    () => Array.from(new Set(monitoredEmployees.map((e) => e.department))).sort(),
    [monitoredEmployees]
  );

  const monitoringRows = useMemo(() => {
    return monitoredEmployees.map((emp) => {
      const empNormId = PermissionsService.normalizeEmpId(emp.id);
      const empNormEcode = PermissionsService.normalizeEmpId(emp.ecode);
      const matchesEmp = (rawId?: string) => {
        const n = PermissionsService.normalizeEmpId(rawId);
        return Boolean(n && (n === empNormId || n === empNormEcode));
      };

      // 1. Profile Completion
      const profile = evaluateProfileCompletion(emp);

      // 2. Leave Summary (merging openingBalances + leaveBalances)
      const balDoc =
        leaveBalances.find((b) => matchesEmp(b.employeeId || b.id)) || null;
      const openDoc =
        openingBalances.find(
          (o) => matchesEmp(o.employeeId) || matchesEmp(o.employeeEcode)
        ) || null;

      const effectiveBal: ShowupLeaveBalance | null =
        balDoc || openDoc
          ? {
              ...(balDoc || {
                id: emp.id,
                employeeId: emp.id,
                balances: {},
                elMonthlyCredits: 0,
                cslMonthlyCredits: 0,
                lateMarksCount: 0,
                lateLeaveDeducted: 0,
                transactions: [],
                updatedAt: openDoc?.updatedAt || '',
              }),
              elOpeningBalance: openDoc?.openingEL ?? balDoc?.elOpeningBalance ?? 0,
              cslOpeningBalance: openDoc?.openingCSL ?? balDoc?.cslOpeningBalance ?? 0,
              cslMonthlyCredits: 0,
            }
          : null;

      const leaveSummary = PolicyEngine.computeEmployeeLeaveSummary(
        emp.id,
        effectiveBal,
        leaveRequests
      );

      const alAfterDeduction =
        openDoc?.openingAL?.['Additional Leaves'] ??
        balDoc?.balances?.['Additional Leaves'] ??
        Math.round(
          ((openDoc?.openingAL?.['Carryforward Leaves'] ?? 0) -
            (openDoc?.openingAL?.['Leaves Deducted'] ?? 0)) *
            100
        ) / 100;

      const empLeaves = leaveRequests.filter((r) => matchesEmp(r.employeeId));
      const leaveAvailedDays =
        Math.round(
          empLeaves
            .filter((r) => r.status === 'Approved')
            .reduce((s, r) => s + (r.days || 0), 0) * 100
        ) / 100;
      const pendingLeaveCount = empLeaves.filter(
        (r) => r.status === 'Pending'
      ).length;

      // 3. Attendance Summary (filtered by monthFilter or all-time if empty)
      const empAttendance = attendanceRecords.filter(
        (a) =>
          matchesEmp(a.employeeId) &&
          (!monthFilter || a.date.startsWith(monthFilter))
      );
      const presentDays = empAttendance.filter(
        (a) => a.status === 'Present' || a.status === 'Late'
      ).length;
      const halfDays = empAttendance.filter(
        (a) => a.status === 'Half-Day' || a.isHalfDay
      ).length;
      const absentDays = empAttendance.filter(
        (a) => a.status === 'Absent'
      ).length;
      const lateMarks = empAttendance.filter((a) => a.isLate).length;
      const totalHours = empAttendance.reduce(
        (s, a) => s + (a.totalHours || 0),
        0
      );
      const avgHours =
        empAttendance.length > 0
          ? Math.round((totalHours / empAttendance.length) * 10) / 10
          : 0;

      // 4. Documents relevant to employee
      const empDocs = documents.filter(
        (d) => d.employeeId === 'ALL_EMPLOYEES' || matchesEmp(d.employeeId)
      );

      return {
        emp,
        profile,
        elAvailable: leaveSummary.el.available,
        clAvailable: leaveSummary.csl.available,
        alAfterDeduction,
        lateMarksRecorded: leaveSummary.csl.lateMarksCount,
        cslPendingDeduction: leaveSummary.csl.pendingLateMarkDeductions,
        cslApprovedDeduction: leaveSummary.csl.lateMarkDeductions,
        leaveAvailedDays,
        pendingLeaveCount,
        empLeaves,
        empAttendance: [...empAttendance].sort((a, b) =>
          b.date.localeCompare(a.date)
        ),
        presentDays,
        halfDays,
        absentDays,
        lateMarks,
        avgHours,
        empDocs,
      };
    });
  }, [
    monitoredEmployees,
    leaveBalances,
    openingBalances,
    leaveRequests,
    attendanceRecords,
    documents,
    monthFilter,
  ]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monitoringRows.filter((row) => {
      if (deptFilter !== 'ALL' && row.emp.department !== deptFilter) return false;
      if (profileStatusFilter === 'COMPLETE' && !row.profile.isComplete)
        return false;
      if (profileStatusFilter === 'INCOMPLETE' && row.profile.isComplete)
        return false;
      if (!q) return true;
      return (
        row.emp.name.toLowerCase().includes(q) ||
        row.emp.ecode.toLowerCase().includes(q) ||
        row.emp.email.toLowerCase().includes(q) ||
        row.emp.department.toLowerCase().includes(q) ||
        row.emp.designation.toLowerCase().includes(q)
      );
    });
  }, [monitoringRows, search, deptFilter, profileStatusFilter]);

  const inspectedRow = useMemo(
    () => monitoringRows.find((r) => r.emp.id === inspectEmpId) || null,
    [monitoringRows, inspectEmpId]
  );

  const completeProfilesCount = monitoringRows.filter(
    (r) => r.profile.isComplete
  ).length;
  const incompleteProfilesCount = monitoringRows.length - completeProfilesCount;
  const totalPendingLeaves = monitoringRows.reduce(
    (s, r) => s + r.pendingLeaveCount,
    0
  );
  const totalLateMarks = monitoringRows.reduce((s, r) => s + r.lateMarks, 0);
  const totalPendingCsl =
    Math.round(
      monitoringRows.reduce((s, r) => s + r.cslPendingDeduction, 0) * 100
    ) / 100;
  const hasActiveFilters =
    search.trim() !== '' ||
    deptFilter !== 'ALL' ||
    profileStatusFilter !== 'ALL';

  return (
    <div className="space-y-5">
      {/* Page Header Bar — Matches Grattitude Synergy Enterprise Theme */}
      <div className="bg-white border border-neutral-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 bg-neutral-50/70 border-b border-neutral-200">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-neutral-900 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-neutral-900 tracking-tight">
                  Employee Monitoring
                </h2>
                <Badge variant="neutral">
                  <ShieldCheck className="w-3 h-3 text-neutral-600" />
                  Admin Only
                </Badge>
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                Unified overview of profile completion, leave balances, attendance, and late-mark CSL deductions across all employees.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-neutral-300 rounded-lg shadow-2xs">
              <Calendar className="w-3.5 h-3.5 text-neutral-400" />
              <span className="text-[11px] font-semibold text-neutral-500">
                Period:
              </span>
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                title="Filter attendance summary by month (clear for All Time)"
                className="text-xs font-mono font-semibold text-neutral-800 bg-transparent focus:outline-none"
              />
            </div>
            {monthFilter && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setMonthFilter('')}
              >
                All Time
              </Button>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 bg-white">
          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                Monitored Workforce
              </div>
              <div className="text-2xl font-mono font-extrabold text-neutral-900 mt-1">
                {monitoringRows.length}
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                Active employee profiles
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5 text-sky-700" />
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                Profile Completion
              </div>
              <div className="text-2xl font-mono font-extrabold text-neutral-900 mt-1 flex items-baseline gap-1.5">
                <span className="text-emerald-700">{completeProfilesCount}</span>
                <span className="text-xs font-sans font-semibold text-neutral-400">
                  complete
                </span>
                <span className="text-neutral-300">/</span>
                <span className="text-amber-600">{incompleteProfilesCount}</span>
                <span className="text-xs font-sans font-semibold text-neutral-400">
                  pending
                </span>
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                12-point profile verification
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5 text-emerald-700" />
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                Pending Leave Requests
              </div>
              <div className="text-2xl font-mono font-extrabold text-amber-700 mt-1">
                {totalPendingLeaves}
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                Awaiting manager/admin action
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5 text-amber-700" />
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                Late Marks ({monthFilter || 'All Time'})
              </div>
              <div className="text-2xl font-mono font-extrabold text-rose-700 mt-1">
                {totalLateMarks}
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                Pending CSL deduction:{' '}
                <strong className="font-mono text-amber-700">
                  {totalPendingCsl} d
                </strong>
              </div>
            </div>
            <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-rose-700" />
            </div>
          </div>
        </div>
      </div>

      {/* Main Monitoring Directory Card */}
      <Card
        title="Workforce Status Directory"
        subtitle={`Showing ${filteredRows.length} of ${monitoringRows.length} employee(s)`}
        bodyClassName="p-0"
      >
        {/* Dedicated Filter Toolbar */}
        <div className="px-5 py-3.5 bg-neutral-50/70 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code, email, dept..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-900/10 focus:border-neutral-400"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-neutral-400 hidden sm:block" />
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-semibold border border-neutral-300 rounded-lg bg-white text-neutral-800 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented Profile Status Filter */}
            <div className="inline-flex rounded-lg border border-neutral-300 bg-white p-0.5 shadow-2xs">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'COMPLETE', label: 'Complete' },
                  { id: 'INCOMPLETE', label: 'Incomplete' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setProfileStatusFilter(opt.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    profileStatusFilter === opt.id
                      ? 'bg-neutral-900 text-white'
                      : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {hasActiveFilters && (
              <Button
                size="xs"
                variant="ghost"
                icon={<X className="w-3 h-3" />}
                onClick={() => {
                  setSearch('');
                  setDeptFilter('ALL');
                  setProfileStatusFilter('ALL');
                }}
              >
                Reset
              </Button>
            )}
          </div>
        </div>

        {/* Table Content */}
        <div className="p-4">
          {filteredRows.length === 0 ? (
            <EmptyState
              title="No Employees Match Selected Filters"
              description="Adjust your search, department, or profile completion filters."
            />
          ) : (
            <Table
              headers={[
                'Employee',
                'Profile Completion',
                'Leaves (Balances & Availed)',
                `Attendance (${monthFilter || 'All Time'})`,
                'Late Marks & CSL Deduction',
                'Action',
              ]}
            >
              {filteredRows.map((row) => {
                const initials = row.emp.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <tr
                    key={row.emp.id}
                    className="hover:bg-neutral-50/90 transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-neutral-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-neutral-900">
                              {row.emp.name}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-neutral-100 text-neutral-700 border border-neutral-200 rounded">
                              {row.emp.ecode}
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-600 mt-0.5">
                            {row.emp.designation} • {row.emp.department}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-400">
                            {row.emp.email}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <div className="w-24 h-2 bg-neutral-200 rounded-sm overflow-hidden">
                          <div
                            className={`h-full rounded-sm transition-all ${
                              row.profile.isComplete
                                ? 'bg-emerald-600'
                                : row.profile.percent >= 60
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                            }`}
                            style={{ width: `${row.profile.percent}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono font-bold text-neutral-900">
                          {row.profile.percent}%
                        </span>
                      </div>
                      {row.profile.isComplete ? (
                        <div className="text-[11px] text-emerald-700 font-semibold mt-1.5 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>12/12 Complete</span>
                        </div>
                      ) : (
                        <div
                          className="text-[11px] text-amber-700 font-semibold mt-1.5 flex items-center gap-1"
                          title={row.profile.missingFields.join(', ')}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate max-w-[170px]">
                            Missing: {row.profile.missingFields.slice(0, 2).join(', ')}
                            {row.profile.missingFields.length > 2
                              ? ` +${row.profile.missingFields.length - 2}`
                              : ''}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1.5 font-mono">
                        <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-sky-50 text-sky-800 border border-sky-200">
                          EL {row.elAvailable}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] font-bold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                          CL {row.clAvailable}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-bold rounded-md border ${
                            row.alAfterDeduction < 0
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          AL {row.alAfterDeduction}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                        <span className="text-neutral-600 font-mono">
                          Availed: <strong className="text-neutral-900">{row.leaveAvailedDays}d</strong>
                        </span>
                        {row.pendingLeaveCount > 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">
                            {row.pendingLeaveCount} pending
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                          P {row.presentDays}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-bold">
                          A {row.absentDays}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                          L {row.lateMarks}
                        </span>
                        {row.halfDays > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 font-bold">
                            HD {row.halfDays}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-neutral-500 mt-1.5 font-mono">
                        Avg: <strong className="text-neutral-800">{formatDecimalHoursToHHMM(row.avgHours)}</strong>/day
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <div className="p-2 rounded-lg bg-neutral-50 border border-neutral-200 space-y-1 text-[11px] min-w-[185px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-600">Late Marks:</span>
                          <strong className="font-mono text-amber-700">
                            {row.lateMarksRecorded}
                          </strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-600">CSL Pending:</span>
                          <strong
                            className={`font-mono ${
                              row.cslPendingDeduction > 0
                                ? 'text-amber-700'
                                : 'text-neutral-500'
                            }`}
                          >
                            {row.cslPendingDeduction} day(s)
                          </strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-neutral-600">CSL Deducted:</span>
                          <strong
                            className={`font-mono ${
                              row.cslApprovedDeduction > 0
                                ? 'text-rose-700'
                                : 'text-neutral-500'
                            }`}
                          >
                            {row.cslApprovedDeduction} day(s)
                          </strong>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-3.5">
                      <Button
                        size="xs"
                        variant="primary"
                        icon={<Eye className="w-3.5 h-3.5" />}
                        onClick={() => setInspectEmpId(row.emp.id)}
                      >
                        View Profile
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </div>
      </Card>

      {/* COMPLETE ADMIN-ONLY 360° EMPLOYEE PROFILE MODAL */}
      <AdminEmployeeCompleteProfileModal
        isOpen={Boolean(inspectedRow)}
        onClose={() => setInspectEmpId(null)}
        currentAdmin={currentAdmin}
        employee={inspectedRow?.emp || null}
        employees={employees}
        attendanceRecords={attendanceRecords}
        leaveBalances={leaveBalances}
        leaveRequests={leaveRequests}
        openingBalances={openingBalances}
        documents={documents}
      />
    </div>
  );
};
