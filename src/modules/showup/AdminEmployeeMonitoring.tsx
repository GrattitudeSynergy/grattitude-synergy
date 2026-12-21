import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Search,
  CheckCircle2,
  AlertTriangle,
  Eye,
  ShieldAlert,
  Calendar,
  Clock,
  UserCheck,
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

  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-white border border-neutral-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>Monitored Employees</span>
            <Users className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-mono font-extrabold text-neutral-900 mt-1">
            {monitoringRows.length}
          </div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            Active workforce profiles
          </div>
        </div>

        <div className="p-4 bg-white border border-neutral-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>Profile Completion</span>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-mono font-extrabold text-emerald-700 mt-1">
            {completeProfilesCount}{' '}
            <span className="text-xs font-normal text-neutral-500">
              Complete /
            </span>{' '}
            <span className="text-amber-600">{incompleteProfilesCount}</span>{' '}
            <span className="text-xs font-normal text-neutral-500">
              Pending
            </span>
          </div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            Personal, Bank, PAN &amp; Aadhaar checks
          </div>
        </div>

        <div className="p-4 bg-white border border-neutral-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>Pending Leave Requests</span>
            <Calendar className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-mono font-extrabold text-amber-700 mt-1">
            {totalPendingLeaves}
          </div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            Across all employees
          </div>
        </div>

        <div className="p-4 bg-white border border-neutral-200 rounded-xl shadow-2xs">
          <div className="flex items-center justify-between text-xs font-bold text-neutral-500">
            <span>Late Marks ({monthFilter || 'All Time'})</span>
            <Clock className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-mono font-extrabold text-rose-700 mt-1">
            {totalLateMarks}
          </div>
          <div className="text-[11px] text-neutral-500 mt-0.5">
            Attendance punctuality monitor
          </div>
        </div>
      </div>

      {/* Main Monitoring Table Card */}
      <Card
        title="Admin Employee Monitoring Dashboard"
        subtitle="Strictly Admin-Only: Complete overview of every employee's profile completion, finalized leave balances & availed days, and attendance performance."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee..."
                className="pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
              />
            </div>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <select
              value={profileStatusFilter}
              onChange={(e) => setProfileStatusFilter(e.target.value as any)}
              className="px-2.5 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
            >
              <option value="ALL">All Profile Statuses</option>
              <option value="COMPLETE">Complete (100%)</option>
              <option value="INCOMPLETE">Incomplete / Missing Info</option>
            </select>

            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              title="Filter attendance summary by month (clear for All Time)"
              className="px-2.5 py-1.5 text-xs font-mono border border-neutral-300 rounded-lg bg-white"
            />
            {monthFilter && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => setMonthFilter('')}
              >
                All Time
              </Button>
            )}
          </div>
        }
      >
        {filteredRows.length === 0 ? (
          <EmptyState
            title="No Employees Match Selected Filters"
            description="Adjust your search, department, or profile completion filters."
          />
        ) : (
          <Table
            headers={[
              'Employee Details',
              'Profile Completion',
              'Leave Balances (EL / CL / AL)',
              'Leave Availed',
              `Attendance (${monthFilter || 'All Time'})`,
              'Late Marks & CSL Deduction',
              'Full Profile',
            ]}
          >
            {filteredRows.map((row) => (
              <tr key={row.emp.id} className="hover:bg-neutral-50">
                <td className="px-3 py-3">
                  <div className="text-xs font-bold text-neutral-900">
                    {row.emp.name} ({row.emp.ecode})
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    {row.emp.designation} • {row.emp.department}
                  </div>
                  <div className="text-[10px] font-mono text-neutral-400">
                    {row.emp.email}
                  </div>
                </td>

                <td className="px-3 py-3">
                  <div className="flex items-center gap-2">
                    <div className="w-20 h-2 bg-neutral-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          row.profile.isComplete
                            ? 'bg-emerald-600'
                            : row.profile.percent >= 60
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${row.profile.percent}%` }}
                      />
                    </div>
                    <span className="text-xs font-mono font-bold">
                      {row.profile.percent}%
                    </span>
                  </div>
                  {row.profile.isComplete ? (
                    <div className="text-[10px] text-emerald-700 font-semibold mt-1 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Complete
                    </div>
                  ) : (
                    <div className="text-[10px] text-amber-700 font-semibold mt-1 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[180px]" title={row.profile.missingFields.join(', ')}>
                        Missing: {row.profile.missingFields.slice(0, 2).join(', ')}
                        {row.profile.missingFields.length > 2
                          ? ` +${row.profile.missingFields.length - 2}`
                          : ''}
                      </span>
                    </div>
                  )}
                </td>

                <td className="px-3 py-3 text-xs font-mono">
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="info">EL: {row.elAvailable}</Badge>
                    <Badge variant="success">CL: {row.clAvailable}</Badge>
                    <Badge
                      variant={row.alAfterDeduction < 0 ? 'danger' : 'warning'}
                    >
                      AL: {row.alAfterDeduction}
                    </Badge>
                  </div>
                </td>

                <td className="px-3 py-3 text-xs font-mono">
                  <div className="font-bold text-neutral-900">
                    {row.leaveAvailedDays} d availed
                  </div>
                  {row.pendingLeaveCount > 0 && (
                    <div className="text-[10px] text-amber-700 font-semibold">
                      {row.pendingLeaveCount} pending request(s)
                    </div>
                  )}
                </td>

                <td className="px-3 py-3 text-xs font-mono">
                  <div className="flex flex-wrap gap-1.5">
                    <span className="text-emerald-700 font-bold">
                      P: {row.presentDays}
                    </span>
                    <span className="text-rose-700 font-bold">
                      A: {row.absentDays}
                    </span>
                    <span className="text-amber-700 font-bold">
                      Late: {row.lateMarks}
                    </span>
                    {row.halfDays > 0 && (
                      <span className="text-sky-700 font-bold">
                        HD: {row.halfDays}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-neutral-500 mt-0.5 font-mono">
                    Avg: {formatDecimalHoursToHHMM(row.avgHours)}/day
                  </div>
                </td>

                <td className="px-3 py-3 text-xs">
                  <div className="text-neutral-700 whitespace-nowrap">
                    Late Marks Recorded:{' '}
                    <strong className="font-mono text-amber-700">
                      {row.lateMarksRecorded}
                    </strong>
                  </div>
                  <div className="text-[11px] text-neutral-600 mt-0.5 whitespace-nowrap">
                    CSL Pending:{' '}
                    <strong className="font-mono text-amber-700">
                      {row.cslPendingDeduction} day(s)
                    </strong>
                  </div>
                  <div className="text-[11px] text-neutral-600 mt-0.5 whitespace-nowrap">
                    CSL Deducted (Approved):{' '}
                    <strong className="font-mono text-rose-700">
                      {row.cslApprovedDeduction} day(s)
                    </strong>
                  </div>
                </td>

                <td className="px-3 py-3">
                  <Button
                    size="xs"
                    variant="primary"
                    icon={<Eye className="w-3 h-3" />}
                    onClick={() => setInspectEmpId(row.emp.id)}
                  >
                    View Profile
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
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
