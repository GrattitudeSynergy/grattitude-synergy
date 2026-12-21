import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  User,
  Clock,
  Calendar,
  Target,
  FileText,
  IndianRupee,
  LogOut,
  History,
  ShieldCheck,
  ShieldAlert,
  Eye,
  Download,
  ChevronDown,
  ChevronUp,
  Briefcase,
  PhoneCall,
  Landmark,
  Users,
} from 'lucide-react';
import {
  Badge,
  Button,
  Table,
  Modal,
  EmptyState,
} from '../../core/components/DesignSystem';
import { FirestoreEngine } from '../../core/firebase/firebaseConfig';
import { PermissionsService } from '../../core/services/permissionsService';
import {
  PolicyEngine,
  formatDecimalHoursToHHMM,
  getRecordNetDurationMs,
} from './policyEngine';
import { DailyAttendanceDetailsTable } from './DailyAttendanceDetailsTable';
import type {
  Employee,
  ShowupAttendanceRecord,
  ShowupLeaveBalance,
  ShowupLeaveRequest,
  ShowupWfhRequest,
  ShowupRegularization,
  ShowupDocument,
  OpeningLeaveBalanceRecord,
  CslDeductionAuditEntry,
  PerformScorecard,
  ShowupSalaryStructure,
  ShowupPayslip,
  SalarySlipRecord,
  EmployeeExitRecord,
  AuditLogEntry,
} from '../../core/types';

type ProfileTab =
  | 'overview'
  | 'attendance'
  | 'leaves'
  | 'performance'
  | 'documents'
  | 'payroll'
  | 'exit'
  | 'audit';

interface AdminEmployeeCompleteProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentAdmin: Employee;
  employee: Employee | null;
  employees: Employee[];
  attendanceRecords: ShowupAttendanceRecord[];
  leaveBalances: ShowupLeaveBalance[];
  leaveRequests: ShowupLeaveRequest[];
  openingBalances: OpeningLeaveBalanceRecord[];
  documents: ShowupDocument[];
}

function matchesEmployee(
  candidateEmpId: string | undefined,
  candidateEcode: string | undefined,
  targetIdNorm: string,
  targetEcodeNorm: string
): boolean {
  const cId = PermissionsService.normalizeEmpId(candidateEmpId);
  const cEc = PermissionsService.normalizeEmpId(candidateEcode);
  return Boolean(
    (cId && (cId === targetIdNorm || cId === targetEcodeNorm)) ||
      (cEc && (cEc === targetIdNorm || cEc === targetEcodeNorm))
  );
}

function formatINR(val?: number): string {
  if (val === undefined || val === null || Number.isNaN(Number(val))) return '—';
  return `₹${Number(val).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function evaluateProfileCompletion(emp: Employee) {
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
  return {
    percent: Math.round((completedCount / checks.length) * 100),
    completedCount,
    totalCount: checks.length,
    isComplete: missingFields.length === 0,
    missingFields,
  };
}

const InfoRow: React.FC<{
  label: string;
  value?: React.ReactNode;
  mono?: boolean;
}> = ({ label, value, mono }) => {
  const isEmpty = value === undefined || value === null || value === '';
  return (
    <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 py-1.5 border-b border-neutral-100 last:border-b-0">
      <span className="text-[11px] font-semibold text-neutral-500">{label}</span>
      <span
        className={`text-xs font-semibold sm:text-right break-words ${
          mono ? 'font-mono' : ''
        } ${isEmpty ? 'text-amber-600 italic font-normal' : 'text-neutral-900'}`}
      >
        {isEmpty ? 'Not provided' : value}
      </span>
    </div>
  );
};

export const AdminEmployeeCompleteProfileModal: React.FC<
  AdminEmployeeCompleteProfileModalProps
> = ({
  isOpen,
  onClose,
  currentAdmin,
  employee,
  employees,
  attendanceRecords,
  leaveBalances,
  leaveRequests,
  openingBalances,
  documents,
}) => {
  const isStrictAdmin = PermissionsService.isAdmin(currentAdmin);
  const [activeTab, setActiveTab] = useState<ProfileTab>('overview');
  const [expandedScorecardIds, setExpandedScorecardIds] = useState<Record<string, boolean>>({});
  const [previewFile, setPreviewFile] = useState<{
    title: string;
    fileName: string;
    fileSizeKb?: number;
    dataUrl: string;
  } | null>(null);

  // Additional live collections loaded ONLY when an Admin opens this modal
  const [wfhRequests, setWfhRequests] = useState<ShowupWfhRequest[]>([]);
  const [regularizations, setRegularizations] = useState<ShowupRegularization[]>([]);
  const [cslAuditLogs, setCslAuditLogs] = useState<CslDeductionAuditEntry[]>([]);
  const [scorecards, setScorecards] = useState<PerformScorecard[]>([]);
  const [salaryStructures, setSalaryStructures] = useState<ShowupSalaryStructure[]>([]);
  const [payslips, setPayslips] = useState<ShowupPayslip[]>([]);
  const [salarySlips, setSalarySlips] = useState<SalarySlipRecord[]>([]);
  const [exitRecords, setExitRecords] = useState<EmployeeExitRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  useEffect(() => {
    setActiveTab('overview');
    setExpandedScorecardIds({});
    setPreviewFile(null);
  }, [employee?.id]);

  useEffect(() => {
    if (!isOpen || !isStrictAdmin) return;
    const unsubs = [
      FirestoreEngine.subscribeCollection<ShowupWfhRequest>('showup_wfh_requests', setWfhRequests),
      FirestoreEngine.subscribeCollection<ShowupRegularization>('showup_regularizations', setRegularizations),
      FirestoreEngine.subscribeCollection<CslDeductionAuditEntry>('showup_csl_audit_logs', setCslAuditLogs),
      FirestoreEngine.subscribeCollection<PerformScorecard>('perform_scorecards', setScorecards),
      FirestoreEngine.subscribeCollection<ShowupSalaryStructure>('showup_salary_structures', setSalaryStructures),
      FirestoreEngine.subscribeCollection<ShowupPayslip>('showup_payslips', setPayslips),
      FirestoreEngine.subscribeCollection<SalarySlipRecord>('showup_salary_slips', setSalarySlips),
      FirestoreEngine.subscribeCollection<EmployeeExitRecord>('showup_exit_requests', setExitRecords),
      FirestoreEngine.subscribeCollection<AuditLogEntry>('audit_logs', setAuditLogs),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isOpen, isStrictAdmin]);

  const targetIdNorm = useMemo(
    () => (employee ? PermissionsService.normalizeEmpId(employee.id) : ''),
    [employee]
  );
  const targetEcodeNorm = useMemo(
    () => (employee ? PermissionsService.normalizeEmpId(employee.ecode) : ''),
    [employee]
  );

  const reportingManager = useMemo(() => {
    if (!employee?.reportingManagerId) return null;
    const mgrNorm = PermissionsService.normalizeEmpId(employee.reportingManagerId);
    return (
      employees.find(
        (e) =>
          PermissionsService.normalizeEmpId(e.id) === mgrNorm ||
          PermissionsService.normalizeEmpId(e.ecode) === mgrNorm
      ) || null
    );
  }, [employee, employees]);

  const directReports = useMemo(() => {
    if (!employee) return [];
    return PermissionsService.getDirectReports(employee, employees);
  }, [employee, employees]);

  const empAttendance = useMemo(() => {
    if (!employee) return [];
    return attendanceRecords
      .filter((a) =>
        matchesEmployee(a.employeeId, a.employeeEcode, targetIdNorm, targetEcodeNorm)
      )
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [attendanceRecords, employee, targetIdNorm, targetEcodeNorm]);

  const empRegularizations = useMemo(() => {
    if (!employee) return [];
    return regularizations
      .filter((r) => matchesEmployee(r.employeeId, undefined, targetIdNorm, targetEcodeNorm))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [regularizations, employee, targetIdNorm, targetEcodeNorm]);

  const empLeaveBalance = useMemo(() => {
    if (!employee) return undefined;
    return leaveBalances.find((b) =>
      matchesEmployee(b.employeeId || b.id, undefined, targetIdNorm, targetEcodeNorm)
    );
  }, [leaveBalances, employee, targetIdNorm, targetEcodeNorm]);

  const empOpeningBalance = useMemo(() => {
    if (!employee) return undefined;
    return openingBalances.find((o) =>
      matchesEmployee(o.employeeId, o.employeeEcode, targetIdNorm, targetEcodeNorm)
    );
  }, [openingBalances, employee, targetIdNorm, targetEcodeNorm]);

  const empLeaveRequests = useMemo(() => {
    if (!employee) return [];
    return leaveRequests
      .filter((r) => matchesEmployee(r.employeeId, undefined, targetIdNorm, targetEcodeNorm))
      .sort((a, b) => (b.appliedAt || b.startDate || '').localeCompare(a.appliedAt || a.startDate || ''));
  }, [leaveRequests, employee, targetIdNorm, targetEcodeNorm]);

  const empWfhRequests = useMemo(() => {
    if (!employee) return [];
    return wfhRequests
      .filter((w) => matchesEmployee(w.employeeId, w.employeeEcode, targetIdNorm, targetEcodeNorm))
      .sort((a, b) => (b.appliedAt || b.startDate || '').localeCompare(a.appliedAt || a.startDate || ''));
  }, [wfhRequests, employee, targetIdNorm, targetEcodeNorm]);

  const empCslLogs = useMemo(() => {
    if (!employee) return [];
    return cslAuditLogs
      .filter((l) => matchesEmployee(l.employeeId, l.employeeEcode, targetIdNorm, targetEcodeNorm))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [cslAuditLogs, employee, targetIdNorm, targetEcodeNorm]);

  const empLeaveSummary = useMemo(() => {
    if (!employee) return null;
    return PolicyEngine.computeEmployeeLeaveSummary(
      employee.id,
      empLeaveBalance,
      leaveRequests
    );
  }, [employee, empLeaveBalance, leaveRequests]);

  const empAlSummary = useMemo(() => {
    const r2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
    const carryForward = r2(
      empOpeningBalance?.openingAL?.['Carryforward Leaves'] ??
        empLeaveBalance?.balances?.['Carryforward Leaves'] ??
        0
    );
    const deducted = r2(
      empOpeningBalance?.openingAL?.['Leaves Deducted'] ??
        empLeaveBalance?.balances?.['Leaves Deducted'] ??
        0
    );
    const explicit =
      empOpeningBalance?.openingAL?.['Additional Leaves'] ??
      empLeaveBalance?.balances?.['Additional Leaves'];
    return {
      carryForward,
      deducted,
      net: explicit !== undefined ? r2(explicit) : r2(carryForward - deducted),
    };
  }, [empOpeningBalance, empLeaveBalance]);

  const empScorecards = useMemo(() => {
    if (!employee) return [];
    return scorecards
      .filter((sc) =>
        matchesEmployee(sc.employeeId, sc.employeeEcode, targetIdNorm, targetEcodeNorm)
      )
      .sort((a, b) => {
        const fyCmp = (b.fiscalYear || '').localeCompare(a.fiscalYear || '');
        if (fyCmp !== 0) return fyCmp;
        return (a.quarter || '').localeCompare(b.quarter || '');
      });
  }, [scorecards, employee, targetIdNorm, targetEcodeNorm]);

  const empDocuments = useMemo(() => {
    if (!employee) return [];
    return documents
      .filter(
        (d) =>
          matchesEmployee(d.employeeId, undefined, targetIdNorm, targetEcodeNorm)
      )
      .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
  }, [documents, employee, targetIdNorm, targetEcodeNorm]);

  const orgWideDocuments = useMemo(
    () => documents.filter((d) => d.employeeId === 'ALL_EMPLOYEES'),
    [documents]
  );

  const empSalaryStructure = useMemo(() => {
    if (!employee) return null;
    return (
      salaryStructures.find((s) =>
        matchesEmployee(s.employeeId || s.id, s.employeeEcode, targetIdNorm, targetEcodeNorm)
      ) || null
    );
  }, [salaryStructures, employee, targetIdNorm, targetEcodeNorm]);

  const empSalarySlips = useMemo(() => {
    if (!employee) return [];
    return salarySlips
      .filter((s) =>
        matchesEmployee(s.employeeId, s.employeeNo, targetIdNorm, targetEcodeNorm)
      )
      .sort((a, b) => (b.monthKey || '').localeCompare(a.monthKey || ''));
  }, [salarySlips, employee, targetIdNorm, targetEcodeNorm]);

  const empPayslips = useMemo(() => {
    if (!employee) return [];
    return payslips
      .filter((p) =>
        matchesEmployee(p.employeeId, p.employeeEcode, targetIdNorm, targetEcodeNorm)
      )
      .sort((a, b) => (b.month || '').localeCompare(a.month || ''));
  }, [payslips, employee, targetIdNorm, targetEcodeNorm]);

  const empExitRecords = useMemo(() => {
    if (!employee) return [];
    return exitRecords
      .filter((x) =>
        matchesEmployee(x.employeeId, x.employeeEcode, targetIdNorm, targetEcodeNorm)
      )
      .sort((a, b) => (b.resignationDate || '').localeCompare(a.resignationDate || ''));
  }, [exitRecords, employee, targetIdNorm, targetEcodeNorm]);

  const empAuditLogs = useMemo(() => {
    if (!employee) return [];
    const nameLower = employee.name.toLowerCase();
    const ecodeLower = (employee.ecode || '').toLowerCase();
    return auditLogs
      .filter((log) => {
        if (matchesEmployee(log.actorId, undefined, targetIdNorm, targetEcodeNorm)) return true;
        if (matchesEmployee(log.targetId, undefined, targetIdNorm, targetEcodeNorm)) return true;
        const detailsLower = (log.details || '').toLowerCase();
        if (nameLower && detailsLower.includes(nameLower)) return true;
        if (ecodeLower && ecodeLower.length >= 4 && detailsLower.includes(ecodeLower)) return true;
        return false;
      })
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
      .slice(0, 200);
  }, [auditLogs, employee, targetIdNorm, targetEcodeNorm]);

  const attendanceStats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let halfDay = 0;
    let totalMs = 0;
    empAttendance.forEach((a) => {
      if (a.status === 'Present') present++;
      else if (a.status === 'Absent') absent++;
      else if (a.status === 'Half-Day') halfDay++;
      else if (a.status === 'Late') {
        present++;
        late++;
      }
      if (a.isLate && a.status !== 'Late') late++;
      totalMs += getRecordNetDurationMs(a);
    });
    const avgHours = empAttendance.length > 0 ? totalMs / (1000 * 60 * 60) / empAttendance.length : 0;
    return { present, absent, late, halfDay, avgHours, total: empAttendance.length };
  }, [empAttendance]);

  if (!isOpen || !employee) return null;

  if (!isStrictAdmin) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} title="Access Restricted" size="sm">
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-700 text-xs">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>The Complete Employee Profile is strictly restricted to Admin users.</span>
        </div>
      </Modal>
    );
  }

  const profile = evaluateProfileCompletion(employee);
  const initials = employee.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const tabs: Array<{ id: ProfileTab; label: string; icon: React.ReactNode; count?: number }> = [
    { id: 'overview', label: 'Overview & Profile', icon: <User className="w-3.5 h-3.5" /> },
    { id: 'attendance', label: 'Attendance & Reg.', icon: <Clock className="w-3.5 h-3.5" />, count: empAttendance.length },
    { id: 'leaves', label: 'Leaves, WFH & CSL', icon: <Calendar className="w-3.5 h-3.5" />, count: empLeaveRequests.length + empWfhRequests.length },
    { id: 'performance', label: 'KPIs & Perform', icon: <Target className="w-3.5 h-3.5" />, count: empScorecards.length },
    { id: 'documents', label: 'Documents', icon: <FileText className="w-3.5 h-3.5" />, count: empDocuments.length },
    { id: 'payroll', label: 'Payroll & Slips', icon: <IndianRupee className="w-3.5 h-3.5" />, count: empSalarySlips.length + empPayslips.length },
    { id: 'exit', label: 'Exit / Offboarding', icon: <LogOut className="w-3.5 h-3.5" />, count: empExitRecords.length || undefined },
    { id: 'audit', label: 'Activity & Audit', icon: <History className="w-3.5 h-3.5" />, count: empAuditLogs.length },
  ];

  const statusBadgeVariant = (status?: string): 'success' | 'danger' | 'warning' | 'neutral' => {
    if (status === 'Approved' || status === 'Present' || status === 'Verified' || status === 'Active') return 'success';
    if (status === 'Rejected' || status === 'Absent') return 'danger';
    if (status === 'Withdrawn') return 'neutral';
    return 'warning';
  };

  const customAttrEntries = Object.entries(employee.customAttributes || {}).filter(
    ([, v]) => v !== undefined && v !== null && v !== ''
  );

  const cslApproved = Math.max(
    0,
    empLeaveBalance?.cslApprovedDeductions ?? empLeaveBalance?.lateLeaveDeducted ?? 0
  );
  const cslPending = Math.max(0, empLeaveBalance?.cslPendingDeduction ?? empLeaveSummary?.csl.pendingLateMarkDeductions ?? 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-neutral-950/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Complete Employee Profile — ${employee.name}`}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-neutral-200 w-full max-w-7xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* PINNED HEADER — Matches Light Enterprise Theme */}
        <div className="px-5 py-4 bg-neutral-50/90 border-b border-neutral-200 text-neutral-900 shrink-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-lg bg-neutral-900 text-white flex items-center justify-center text-sm font-extrabold shrink-0 shadow-xs">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-neutral-900 truncate">
                    {employee.name}
                  </h2>
                  <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-white text-neutral-700 border border-neutral-300 rounded-md">
                    {employee.ecode}
                  </span>
                  <Badge variant={employee.status === 'Active' ? 'success' : 'warning'}>
                    {employee.status}
                  </Badge>
                  <Badge variant="neutral">
                    <ShieldCheck className="w-3 h-3 text-neutral-600" />
                    Admin-Only Complete Profile
                  </Badge>
                </div>
                <div className="text-xs text-neutral-600 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="font-semibold text-neutral-800">{employee.designation}</span>
                  <span>•</span>
                  <span>{employee.department}</span>
                  {employee.vertical && (
                    <>
                      <span>•</span>
                      <span>{employee.vertical}</span>
                    </>
                  )}
                  <span>•</span>
                  <span className="font-mono text-neutral-500">{employee.email}</span>
                  {employee.personal?.phone && (
                    <>
                      <span>•</span>
                      <span className="font-mono text-neutral-500">{employee.personal.phone}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200/70 transition-colors cursor-pointer shrink-0"
              aria-label="Close complete profile"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Profile Completion Strip */}
          <div className="mt-3 pt-3 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3 flex-1 min-w-[220px]">
              <span className="text-neutral-700 font-bold whitespace-nowrap">
                Profile Completion: {profile.percent}% ({profile.completedCount}/{profile.totalCount})
              </span>
              <div className="flex-1 max-w-xs h-2 bg-neutral-200 rounded-sm overflow-hidden">
                <div
                  className={`h-full rounded-sm transition-all ${
                    profile.isComplete ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
                  style={{ width: `${profile.percent}%` }}
                />
              </div>
            </div>
            {profile.missingFields.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {profile.missingFields.slice(0, 6).map((f) => (
                  <span
                    key={f}
                    className="px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded-md"
                  >
                    Missing: {f}
                  </span>
                ))}
                {profile.missingFields.length > 6 && (
                  <span className="px-2 py-0.5 text-[10px] font-semibold bg-neutral-100 text-neutral-700 border border-neutral-200 rounded-md">
                    +{profile.missingFields.length - 6} more
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* PINNED TAB BAR — Wraps cleanly with zero horizontal scroll */}
        <div className="px-5 py-2.5 bg-white border-b border-neutral-200 flex flex-wrap items-center gap-1.5 shrink-0">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-neutral-900 text-white border-neutral-900 shadow-2xs'
                    : 'bg-white text-neutral-600 border-neutral-200 hover:bg-neutral-100 hover:text-neutral-900'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`ml-0.5 px-1.5 py-0.2 rounded-sm text-[10px] font-mono ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-neutral-100 text-neutral-700'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* SCROLLABLE BODY */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-neutral-50/40">
          {/* TAB 1: OVERVIEW & PROFILE */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Quick KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">EL Available</div>
                  <div className="text-lg font-mono font-extrabold text-sky-700 mt-0.5">
                    {empLeaveSummary?.el.available ?? 0} d
                  </div>
                </div>
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">CSL Available</div>
                  <div className="text-lg font-mono font-extrabold text-emerald-700 mt-0.5">
                    {empLeaveSummary?.csl.available ?? 0} d
                  </div>
                </div>
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">Additional Leaves</div>
                  <div className="text-lg font-mono font-extrabold text-amber-700 mt-0.5">
                    {empAlSummary.net} d
                  </div>
                </div>
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">Late Marks</div>
                  <div className="text-lg font-mono font-extrabold text-rose-700 mt-0.5">
                    {empLeaveBalance?.lateMarksCount ?? 0}
                  </div>
                  <div className="text-[10px] text-neutral-500">
                    Pending CSL: {cslPending} d
                  </div>
                </div>
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">Attendance Logs</div>
                  <div className="text-lg font-mono font-extrabold text-neutral-900 mt-0.5">
                    {attendanceStats.total}
                  </div>
                  <div className="text-[10px] text-neutral-500">
                    {attendanceStats.present}P / {attendanceStats.absent}A / {attendanceStats.late}L
                  </div>
                </div>
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">Documents</div>
                  <div className="text-lg font-mono font-extrabold text-indigo-700 mt-0.5">
                    {empDocuments.length}
                  </div>
                  <div className="text-[10px] text-neutral-500">
                    +{orgWideDocuments.length} org-wide
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Identity & Access */}
                <div className="bg-white p-4 rounded-xl border border-neutral-200">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-2 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-neutral-500" />
                    Identity &amp; System Access
                  </h3>
                  <InfoRow label="System ID" value={employee.id} mono />
                  <InfoRow label="Employee Code" value={employee.ecode} mono />
                  <InfoRow label="Full Name" value={employee.name} />
                  <InfoRow label="Official Email" value={employee.email} />
                  <InfoRow label="Corporate Role" value={`${employee.role} (Level ${employee.level})`} />
                  <InfoRow label="Account Status" value={employee.status} />
                  <InfoRow
                    label="Access Flags"
                    value={
                      <div className="flex flex-wrap justify-end gap-1">
                        {employee.isManager && <Badge variant="info">Manager</Badge>}
                        {employee.hasCrmAccess && <Badge variant="success">CRM Access</Badge>}
                        {employee.isAssociate && <Badge variant="warning">Associate</Badge>}
                        {employee.isAccountsStaff && <Badge variant="info">Accounts</Badge>}
                        {!employee.isManager &&
                          !employee.hasCrmAccess &&
                          !employee.isAssociate &&
                          !employee.isAccountsStaff && <span className="text-neutral-400">Standard</span>}
                      </div>
                    }
                  />
                  <InfoRow label="Last Updated" value={formatDateTime(employee.updatedAt)} />
                </div>

                {/* Employment & Reporting */}
                <div className="bg-white p-4 rounded-xl border border-neutral-200">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-2 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-neutral-500" />
                    Employment &amp; Reporting Structure
                  </h3>
                  <InfoRow label="Department" value={employee.department} />
                  <InfoRow label="Designation" value={employee.designation} />
                  <InfoRow label="Vertical" value={employee.vertical} />
                  <InfoRow label="Date of Joining" value={employee.dateOfJoining} mono />
                  <InfoRow
                    label="Reporting Manager"
                    value={
                      reportingManager
                        ? `${reportingManager.name} (${reportingManager.ecode})`
                        : employee.reportingManagerId || undefined
                    }
                  />
                  <InfoRow label="Primary Work Location" value={employee.employment?.workLocation} />
                  <InfoRow
                    label="Probation Period"
                    value={`${employee.employment?.probationPeriodMonths ?? 0} month(s)`}
                  />
                  <InfoRow
                    label="Notice Period"
                    value={`${employee.employment?.noticePeriodDays ?? 0} day(s)`}
                  />
                  <InfoRow
                    label={`Direct Reports (${directReports.length})`}
                    value={
                      directReports.length > 0
                        ? directReports.map((d) => `${d.name} (${d.ecode})`).join(', ')
                        : 'None'
                    }
                  />
                </div>

                {/* Personal & Emergency */}
                <div className="bg-white p-4 rounded-xl border border-neutral-200">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-2 flex items-center gap-1.5">
                    <PhoneCall className="w-3.5 h-3.5 text-neutral-500" />
                    Personal &amp; Emergency Contact
                  </h3>
                  <InfoRow label="Primary Phone" value={employee.personal?.phone} mono />
                  <InfoRow label="Date of Birth" value={employee.personal?.dateOfBirth} mono />
                  <InfoRow label="Residential Address" value={employee.personal?.address} />
                  <InfoRow label="Emergency Contact Name" value={employee.personal?.emergencyContactName} />
                  <InfoRow label="Emergency Contact Phone" value={employee.personal?.emergencyContactPhone} mono />
                </div>

                {/* Bank & Statutory */}
                <div className="bg-white p-4 rounded-xl border border-neutral-200">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-2 flex items-center gap-1.5">
                    <Landmark className="w-3.5 h-3.5 text-neutral-500" />
                    Bank &amp; Statutory Identifiers
                  </h3>
                  <InfoRow label="Bank Name" value={employee.bank?.bankName} />
                  <InfoRow label="Account Number" value={employee.bank?.accountNumber} mono />
                  <InfoRow label="IFSC Code" value={employee.bank?.ifscCode} mono />
                  <InfoRow label="Branch Name" value={employee.bank?.branchName} />
                  <InfoRow label="PAN Number" value={employee.legalIdentity?.panNumber} mono />
                  <InfoRow label="Aadhaar Number" value={employee.legalIdentity?.aadhaarNumber} mono />
                  <InfoRow label="UAN Number" value={employee.legalIdentity?.uanNumber} mono />
                  <InfoRow label="Passport Number" value={employee.legalIdentity?.passportNumber} mono />
                </div>
              </div>

              {/* Shift Configuration & History */}
              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-2 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-neutral-500" />
                  Shift Configuration &amp; History
                </h3>
                {employee.shiftConfig ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-3">
                    <div className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-lg">
                      <div className="text-[10px] text-neutral-500 font-bold">Shift Timing</div>
                      <div className="font-mono font-bold text-neutral-900">
                        {employee.shiftConfig.shiftStart} – {employee.shiftConfig.shiftEnd}
                      </div>
                    </div>
                    <div className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-lg">
                      <div className="text-[10px] text-neutral-500 font-bold">Grace Period</div>
                      <div className="font-mono font-bold text-neutral-900">
                        {employee.shiftConfig.graceMinutes ?? 35} mins
                      </div>
                    </div>
                    <div className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-lg">
                      <div className="text-[10px] text-neutral-500 font-bold">Effective Date</div>
                      <div className="font-mono font-bold text-neutral-900">
                        {employee.shiftConfig.effectiveDate || '—'}
                      </div>
                    </div>
                    <div className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-lg">
                      <div className="text-[10px] text-neutral-500 font-bold">Type</div>
                      <div className="font-bold text-neutral-900">
                        {employee.shiftConfig.isCustomShift ? 'Custom Shift' : 'Default Shift'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-neutral-500">Using organization default shift timings.</p>
                )}
                {employee.shiftHistory && employee.shiftHistory.length > 0 && (
                  <Table headers={['Effective', 'Previous', 'New', 'Action', 'Changed By', 'Remarks']}>
                    {employee.shiftHistory.map((sh) => (
                      <tr key={sh.id} className="text-xs">
                        <td className="px-3 py-2 font-mono">{sh.effectiveDate}</td>
                        <td className="px-3 py-2 font-mono">{sh.previousShiftStart}–{sh.previousShiftEnd}</td>
                        <td className="px-3 py-2 font-mono font-bold">{sh.newShiftStart}–{sh.newShiftEnd}</td>
                        <td className="px-3 py-2"><Badge variant="info">{sh.action}</Badge></td>
                        <td className="px-3 py-2">{sh.changedBy}</td>
                        <td className="px-3 py-2 text-neutral-600">{sh.remarks || '—'}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>

              {/* Custom Attributes */}
              {customAttrEntries.length > 0 && (
                <div className="bg-white p-4 rounded-xl border border-neutral-200">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-2 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-neutral-500" />
                    Additional / Custom Profile Attributes
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                    {customAttrEntries.map(([k, v]) => (
                      <InfoRow key={k} label={k} value={typeof v === 'object' ? JSON.stringify(v) : String(v)} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ATTENDANCE & REGULARISATION */}
          {activeTab === 'attendance' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">Total Days Logged</div>
                  <div className="text-lg font-mono font-extrabold text-neutral-900">{attendanceStats.total}</div>
                </div>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-emerald-700">Present</div>
                  <div className="text-lg font-mono font-extrabold text-emerald-900">{attendanceStats.present}</div>
                </div>
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-rose-700">Absent</div>
                  <div className="text-lg font-mono font-extrabold text-rose-900">{attendanceStats.absent}</div>
                </div>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-amber-700">Late Marks</div>
                  <div className="text-lg font-mono font-extrabold text-amber-900">{attendanceStats.late}</div>
                </div>
                <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-sky-700">Half-Days</div>
                  <div className="text-lg font-mono font-extrabold text-sky-900">{attendanceStats.halfDay}</div>
                </div>
                <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">Avg Work / Day</div>
                  <div className="text-lg font-mono font-extrabold text-neutral-900">
                    {formatDecimalHoursToHHMM(attendanceStats.avgHours)}
                  </div>
                </div>
              </div>

              <DailyAttendanceDetailsTable
                records={empAttendance}
                employee={employee}
                regularizations={empRegularizations}
              />

              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  Regularisation Request History ({empRegularizations.length})
                </h3>
                {empRegularizations.length === 0 ? (
                  <EmptyState
                    title="No Regularisation Requests"
                    description="This employee has not submitted any attendance regularisation requests."
                  />
                ) : (
                  <Table headers={['Date', 'Requested In / Out', 'Reason', 'Status', 'Reviewed By', 'Submitted']}>
                    {empRegularizations.map((reg) => (
                      <tr key={reg.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-mono font-bold">{reg.date}</td>
                        <td className="px-3 py-2 font-mono">{reg.requestedPunchIn} – {reg.requestedPunchOut}</td>
                        <td className="px-3 py-2 text-neutral-600 max-w-xs">{reg.reason}</td>
                        <td className="px-3 py-2">
                          <Badge variant={statusBadgeVariant(reg.status)}>{reg.status}</Badge>
                        </td>
                        <td className="px-3 py-2 text-neutral-600">
                          {reg.reviewedBy ? `${reg.reviewedBy} (${formatDateTime(reg.reviewedAt)})` : '—'}
                        </td>
                        <td className="px-3 py-2 text-neutral-500 whitespace-nowrap">{formatDateTime(reg.createdAt)}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: LEAVES, WFH & CSL */}
          {activeTab === 'leaves' && (
            <div className="space-y-4">
              {/* Balances */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                  <div className="font-bold text-sky-800">EL Available</div>
                  <div className="text-lg font-mono font-extrabold text-sky-950">
                    {empLeaveSummary?.el.available ?? 0} d
                  </div>
                  <div className="text-[10px] text-sky-700">
                    Open: {empLeaveSummary?.el.opening ?? 0} • Used: {empLeaveSummary?.el.used ?? 0}
                  </div>
                </div>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <div className="font-bold text-emerald-800">CSL Available</div>
                  <div className="text-lg font-mono font-extrabold text-emerald-950">
                    {empLeaveSummary?.csl.available ?? 0} d
                  </div>
                  <div className="text-[10px] text-emerald-700">
                    Open: {empLeaveSummary?.csl.opening ?? 0} • Used: {empLeaveSummary?.csl.used ?? 0}
                  </div>
                </div>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                  <div className="font-bold text-amber-800">Additional Leaves</div>
                  <div className="text-lg font-mono font-extrabold text-amber-950">
                    {empAlSummary.net} d
                  </div>
                  <div className="text-[10px] text-amber-700">
                    CF: {empAlSummary.carryForward} • Ded: {empAlSummary.deducted}
                  </div>
                </div>
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl">
                  <div className="font-bold text-rose-800">Late Marks</div>
                  <div className="text-lg font-mono font-extrabold text-rose-950">
                    {empLeaveBalance?.lateMarksCount ?? 0}
                  </div>
                  <div className="text-[10px] text-rose-700">3 marks = 0.5 CSL</div>
                </div>
                <div className="p-3 bg-orange-50 border border-orange-200 rounded-xl">
                  <div className="font-bold text-orange-800">CSL Pending Ded.</div>
                  <div className="text-lg font-mono font-extrabold text-orange-950">
                    {cslPending} d
                  </div>
                  <div className="text-[10px] text-orange-700">Awaiting approval</div>
                </div>
                <div className="p-3 bg-neutral-100 border border-neutral-200 rounded-xl">
                  <div className="font-bold text-neutral-700">CSL Approved Ded.</div>
                  <div className="text-lg font-mono font-extrabold text-neutral-900">
                    -{cslApproved} d
                  </div>
                  <div className="text-[10px] text-neutral-500">Deducted from CSL</div>
                </div>
              </div>

              {/* Leave Applications */}
              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  Leave Applications ({empLeaveRequests.length})
                </h3>
                {empLeaveRequests.length === 0 ? (
                  <EmptyState title="No Leave Applications" description="No leave requests submitted by this employee." />
                ) : (
                  <Table headers={['Section', 'Type', 'Dates & Days', 'Reason', 'Proof', 'Status', 'Applied / Reviewed']}>
                    {empLeaveRequests.map((req) => (
                      <tr key={req.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-mono">{req.section || '—'}</td>
                        <td className="px-3 py-2"><Badge variant="info">{req.leaveType}</Badge></td>
                        <td className="px-3 py-2 font-mono whitespace-nowrap">
                          {req.startDate} → {req.endDate} ({req.days}d)
                        </td>
                        <td className="px-3 py-2 text-neutral-600 max-w-xs">{req.reason || '—'}</td>
                        <td className="px-3 py-2">
                          {req.proofDataUrl ? (
                            <Button
                              size="xs"
                              variant="outline"
                              icon={<Eye className="w-3 h-3" />}
                              onClick={() =>
                                setPreviewFile({
                                  title: `Leave Proof — ${req.leaveType}`,
                                  fileName: req.proofFileName || 'proof',
                                  fileSizeKb: req.proofFileSizeKb,
                                  dataUrl: req.proofDataUrl!,
                                })
                              }
                            >
                              View
                            </Button>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant={statusBadgeVariant(req.status)}>{req.status}</Badge>
                        </td>
                        <td className="px-3 py-2 text-[11px] text-neutral-500 whitespace-nowrap">
                          <div>Applied: {formatDateTime(req.appliedAt)}</div>
                          {req.reviewedBy && <div>By: {req.reviewedBy}</div>}
                          {req.withdrawnAt && <div>Withdrawn: {formatDateTime(req.withdrawnAt)}</div>}
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>

              {/* WFH Applications */}
              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  Work From Home (WFH) Applications ({empWfhRequests.length})
                </h3>
                {empWfhRequests.length === 0 ? (
                  <EmptyState title="No WFH Applications" description="No WFH requests submitted by this employee." />
                ) : (
                  <Table headers={['Month', 'Dates & Days', 'Reason', 'Approval Proof', 'Status', 'Reviewed By']}>
                    {empWfhRequests.map((w) => (
                      <tr key={w.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-mono font-bold">{w.monthKey}</td>
                        <td className="px-3 py-2 font-mono whitespace-nowrap">
                          {w.startDate} → {w.endDate} ({w.days}d)
                          {(w.isHalfDay || w.days === 0.5) && (
                            <Badge variant="info" className="ml-1.5">Half Day</Badge>
                          )}
                        </td>
                        <td className="px-3 py-2 text-neutral-600 max-w-xs">{w.reason || '—'}</td>
                        <td className="px-3 py-2">
                          {w.managerApprovalDataUrl ? (
                            <Button
                              size="xs"
                              variant="outline"
                              icon={<Eye className="w-3 h-3" />}
                              onClick={() =>
                                setPreviewFile({
                                  title: 'WFH Approval from Manager',
                                  fileName: w.managerApprovalFileName || 'approval',
                                  fileSizeKb: w.managerApprovalFileSizeKb,
                                  dataUrl: w.managerApprovalDataUrl!,
                                })
                              }
                            >
                              View
                            </Button>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant={statusBadgeVariant(w.status)}>{w.status}</Badge>
                        </td>
                        <td className="px-3 py-2 text-neutral-600">
                          {w.reviewedBy || (w.status === 'Withdrawn' ? 'Withdrawn' : '—')}
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>

              {/* Leave Transaction Ledger */}
              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  Leave Transaction Ledger ({empLeaveBalance?.transactions?.length || 0})
                </h3>
                {!empLeaveBalance?.transactions || empLeaveBalance.transactions.length === 0 ? (
                  <EmptyState title="No Ledger Transactions" description="No leave credit or deduction entries recorded." />
                ) : (
                  <Table headers={['Date', 'Section', 'Type', 'Amount', 'Balance After', 'Remark', 'By']}>
                    {empLeaveBalance.transactions.slice(0, 100).map((tx) => (
                      <tr key={tx.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{tx.effectiveDate}</td>
                        <td className="px-3 py-2 font-mono font-bold">{tx.section}</td>
                        <td className="px-3 py-2 text-[11px]">{tx.transactionType.replace(/_/g, ' ')}</td>
                        <td className={`px-3 py-2 font-mono font-bold ${tx.amount >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} d
                        </td>
                        <td className="px-3 py-2 font-mono">{tx.balanceAfter} d</td>
                        <td className="px-3 py-2 text-neutral-600 max-w-xs">{tx.remark}</td>
                        <td className="px-3 py-2 text-neutral-500 whitespace-nowrap">{tx.createdBy}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>

              {/* CSL & Late-Mark Audit Log */}
              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  CSL &amp; Late-Mark Deduction Audit Log ({empCslLogs.length})
                </h3>
                {empCslLogs.length === 0 ? (
                  <EmptyState title="No CSL Audit Entries" description="No late-mark or CSL deduction events recorded." />
                ) : (
                  <Table headers={['Date', 'Event', 'Late Marks', 'Approved CSL', 'Pending CSL', 'Status', 'Approver', 'Details']}>
                    {empCslLogs.map((log) => (
                      <tr key={log.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{log.eventDate}</td>
                        <td className="px-3 py-2 text-[11px] font-semibold">{log.eventType.replace(/_/g, ' ')}</td>
                        <td className="px-3 py-2 font-mono">{log.previousLateMarks} → {log.updatedLateMarks}</td>
                        <td className="px-3 py-2 font-mono">{log.previousApprovedCsl} → {log.updatedApprovedCsl} d</td>
                        <td className="px-3 py-2 font-mono">{log.previousPendingCsl} → {log.updatedPendingCsl} d</td>
                        <td className="px-3 py-2">
                          <Badge variant={log.approvalStatus === 'Approved' ? 'danger' : log.approvalStatus === 'Reversed' ? 'success' : 'warning'}>
                            {log.approvalStatus}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-neutral-600">{log.approverName || '—'}</td>
                        <td className="px-3 py-2 text-neutral-600 max-w-xs">{log.details}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: PERFORMANCE & KPIs */}
          {activeTab === 'performance' && (
            <div className="space-y-3">
              {empScorecards.length === 0 ? (
                <div className="bg-white p-6 rounded-xl border border-neutral-200">
                  <EmptyState title="No KPI Scorecards" description="No Perform module scorecards exist for this employee yet." />
                </div>
              ) : (
                empScorecards.map((sc) => {
                  const isExpanded = Boolean(expandedScorecardIds[sc.id]);
                  const activeItems = (sc.items || []).filter(
                    (it) => it.title && it.title.trim().toLowerCase() !== 'none' && (it.weightage || 0) > 0
                  );
                  return (
                    <div key={sc.id} className="bg-white rounded-xl border border-neutral-200 overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedScorecardIds((prev) => ({ ...prev, [sc.id]: !prev[sc.id] }))
                        }
                        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-neutral-50 transition-colors cursor-pointer text-left"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-neutral-900">
                            {sc.fiscalYear} — {sc.quarter}
                          </span>
                          <Badge variant="info">{sc.status}</Badge>
                          {sc.kpiReleased ? (
                            <Badge variant="success">KPI Released</Badge>
                          ) : (
                            <Badge variant="neutral">Admin Draft</Badge>
                          )}
                          {sc.finalScoreReleasedAt && (
                            <Badge variant="success">Final Score Released</Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-4 text-xs">
                          <span className="font-mono font-bold text-neutral-700">
                            {activeItems.length} active KPI(s)
                          </span>
                          <span className="font-mono font-extrabold text-neutral-900">
                            Score: {Number(sc.totalWeightedScore || 0).toFixed(2)} / 5 ({sc.grade || '—'})
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-neutral-500" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-neutral-500" />
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-4 pt-2 border-t border-neutral-100 space-y-3">
                          {(sc.manager1on1Notes || sc.ceoCalibrationNotes) && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                              {sc.manager1on1Notes && (
                                <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg">
                                  <div className="font-bold text-sky-800 mb-1">Manager 1:1 Notes</div>
                                  <div className="text-neutral-700 whitespace-pre-wrap">{sc.manager1on1Notes}</div>
                                </div>
                              )}
                              {sc.ceoCalibrationNotes && (
                                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                                  <div className="font-bold text-amber-800 mb-1">CEO Calibration Notes</div>
                                  <div className="text-neutral-700 whitespace-pre-wrap">{sc.ceoCalibrationNotes}</div>
                                </div>
                              )}
                            </div>
                          )}

                          <Table headers={['Pillar / Category', 'KPI Title', 'Wt %', 'Target', 'Achieved', 'Self /5', 'Mgr /5', 'CEO /5']}>
                            {(sc.items || []).map((item, idx) => (
                              <tr
                                key={item.kpiId || idx}
                                className={`text-xs ${
                                  item.title?.trim().toLowerCase() === 'none'
                                    ? 'text-neutral-400 bg-neutral-50/50'
                                    : 'hover:bg-neutral-50'
                                }`}
                              >
                                <td className="px-3 py-2 text-[11px]">{item.category || '—'}</td>
                                <td className="px-3 py-2 max-w-xs">
                                  <div className="font-semibold">{item.title}</div>
                                  {item.description && item.description !== 'None' && (
                                    <div className="text-[11px] text-neutral-500 line-clamp-2">{item.description}</div>
                                  )}
                                </td>
                                <td className="px-3 py-2 font-mono">{item.weightage ?? 0}%</td>
                                <td className="px-3 py-2 font-mono">{item.target ?? '—'}</td>
                                <td className="px-3 py-2 font-mono">{item.actual ?? '—'}</td>
                                <td className="px-3 py-2 font-mono">{item.selfScore ?? '—'}</td>
                                <td className="px-3 py-2 font-mono">{item.managerScore ?? '—'}</td>
                                <td className="px-3 py-2 font-mono font-bold">{item.ceoScore ?? '—'}</td>
                              </tr>
                            ))}
                          </Table>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 5: DOCUMENTS */}
          {activeTab === 'documents' && (
            <div className="space-y-4">
              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  Employee Documents ({empDocuments.length})
                </h3>
                {empDocuments.length === 0 ? (
                  <EmptyState title="No Personal Documents" description="No documents are assigned to this employee." />
                ) : (
                  <Table headers={['Title', 'Category', 'File', 'Status', 'Uploaded', 'Actions']}>
                    {empDocuments.map((doc) => (
                      <tr key={doc.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2.5 font-bold text-neutral-900">{doc.title}</td>
                        <td className="px-3 py-2.5"><Badge variant="info">{doc.category}</Badge></td>
                        <td className="px-3 py-2.5 text-neutral-600">
                          <div>{doc.fileName}</div>
                          <div className="text-[10px] text-neutral-400">{doc.fileSizeKb} KB</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={statusBadgeVariant(doc.status)}>{doc.status}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">{formatDateTime(doc.uploadedAt)}</td>
                        <td className="px-3 py-2.5">
                          {doc.fileDataUrl ? (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="xs"
                                variant="outline"
                                icon={<Eye className="w-3 h-3" />}
                                onClick={() =>
                                  setPreviewFile({
                                    title: doc.title,
                                    fileName: doc.fileName,
                                    fileSizeKb: doc.fileSizeKb,
                                    dataUrl: doc.fileDataUrl!,
                                  })
                                }
                              >
                                View
                              </Button>
                              <a
                                href={doc.fileDataUrl}
                                download={doc.fileName}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold border border-neutral-300 rounded-md hover:bg-neutral-100 text-neutral-700"
                              >
                                <Download className="w-3 h-3" />
                              </a>
                            </div>
                          ) : (
                            <span className="text-neutral-400">No file data</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>

              {orgWideDocuments.length > 0 && (
                <div className="bg-white p-4 rounded-xl border border-neutral-200">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                    Organization-Wide Shared Documents ({orgWideDocuments.length})
                  </h3>
                  <Table headers={['Title', 'Category', 'File', 'Uploaded']}>
                    {orgWideDocuments.map((doc) => (
                      <tr key={doc.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-bold">{doc.title}</td>
                        <td className="px-3 py-2"><Badge variant="neutral">{doc.category}</Badge></td>
                        <td className="px-3 py-2 text-neutral-600">{doc.fileName} ({doc.fileSizeKb} KB)</td>
                        <td className="px-3 py-2 text-neutral-500">{formatDateTime(doc.uploadedAt)}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: PAYROLL & SALARY SLIPS */}
          {activeTab === 'payroll' && (
            <div className="space-y-4">
              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  CTC &amp; Salary Structure (Confidential)
                </h3>
                {!empSalaryStructure ? (
                  <EmptyState title="No Salary Structure Configured" description="No CTC structure has been configured for this employee." />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
                    <div>
                      <InfoRow label="Annual CTC" value={formatINR(empSalaryStructure.annualCtc)} mono />
                      <InfoRow label="Monthly Gross" value={formatINR(empSalaryStructure.monthlyGross)} mono />
                      <InfoRow label="Basic" value={formatINR(empSalaryStructure.basic)} mono />
                      <InfoRow label="HRA" value={formatINR(empSalaryStructure.hra)} mono />
                      <InfoRow label="Conveyance" value={formatINR(empSalaryStructure.conveyance)} mono />
                      <InfoRow label="Medical" value={formatINR(empSalaryStructure.medical)} mono />
                    </div>
                    <div>
                      <InfoRow label="Special Allowance" value={formatINR(empSalaryStructure.specialAllowance)} mono />
                      <InfoRow label="Employee PF" value={formatINR(empSalaryStructure.employeePf)} mono />
                      <InfoRow label="Employer PF" value={formatINR(empSalaryStructure.employerPf)} mono />
                      <InfoRow label="Professional Tax" value={formatINR(empSalaryStructure.professionalTax)} mono />
                      <InfoRow label="Monthly TDS" value={formatINR(empSalaryStructure.tdsMonthly)} mono />
                      <InfoRow label="Last Updated" value={formatDateTime(empSalaryStructure.updatedAt)} />
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white p-4 rounded-xl border border-neutral-200">
                <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                  Generated Salary Slips ({empSalarySlips.length})
                </h3>
                {empSalarySlips.length === 0 ? (
                  <EmptyState title="No Salary Slips" description="No salary slips have been generated for this employee." />
                ) : (
                  <Table headers={['FY / Month', 'Work Days', 'LOP', 'Earnings', 'Deductions', 'Net Pay', 'Tax Regime']}>
                    {empSalarySlips.map((s) => (
                      <tr key={s.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-bold">{s.salaryMonth} {s.salaryYear} (FY {s.financialYear})</td>
                        <td className="px-3 py-2 font-mono">{s.effectiveWorkDays}</td>
                        <td className="px-3 py-2 font-mono">{s.lop}</td>
                        <td className="px-3 py-2 font-mono text-emerald-700">{formatINR(s.totalEarnings)}</td>
                        <td className="px-3 py-2 font-mono text-rose-700">{formatINR(s.totalDeduction)}</td>
                        <td className="px-3 py-2 font-mono font-extrabold text-neutral-900">{formatINR(s.netPay)}</td>
                        <td className="px-3 py-2"><Badge variant="neutral">{s.taxRegime}</Badge></td>
                      </tr>
                    ))}
                  </Table>
                )}
              </div>

              {empPayslips.length > 0 && (
                <div className="bg-white p-4 rounded-xl border border-neutral-200">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                    Statutory Payslip Records ({empPayslips.length})
                  </h3>
                  <Table headers={['Month', 'Paid Days', 'LWP', 'Late Ded.', 'Gross', 'Deductions', 'Net Pay', 'Generated By']}>
                    {empPayslips.map((p) => (
                      <tr key={p.id} className="text-xs hover:bg-neutral-50">
                        <td className="px-3 py-2 font-mono font-bold">{p.month}</td>
                        <td className="px-3 py-2 font-mono">{p.paidDays}</td>
                        <td className="px-3 py-2 font-mono">{p.lwpDays}</td>
                        <td className="px-3 py-2 font-mono">{p.lateDeductionDays}</td>
                        <td className="px-3 py-2 font-mono text-emerald-700">{formatINR(p.grossEarnings)}</td>
                        <td className="px-3 py-2 font-mono text-rose-700">{formatINR(p.totalDeductions)}</td>
                        <td className="px-3 py-2 font-mono font-extrabold">{formatINR(p.netPay)}</td>
                        <td className="px-3 py-2 text-neutral-500">{p.generatedBy}</td>
                      </tr>
                    ))}
                  </Table>
                </div>
              )}
            </div>
          )}

          {/* TAB 7: EXIT & OFFBOARDING */}
          {activeTab === 'exit' && (
            <div className="bg-white p-4 rounded-xl border border-neutral-200">
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                Exit &amp; Notice Period Records ({empExitRecords.length})
              </h3>
              {empExitRecords.length === 0 ? (
                <EmptyState title="No Exit Records" description="This employee has no active or past exit / resignation records." />
              ) : (
                <div className="space-y-3">
                  {empExitRecords.map((ex) => (
                    <div key={ex.id} className="p-4 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-extrabold text-neutral-900">
                          Resigned: {ex.resignationDate} • {ex.reasonCategory}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="info">{ex.currentStage}</Badge>
                          <Badge variant={statusBadgeVariant(ex.status)}>{ex.status}</Badge>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-neutral-700">
                        <div><strong>Notice Period:</strong> {ex.noticePeriodDays} days</div>
                        <div><strong>Proposed LWD:</strong> <span className="font-mono">{ex.proposedLastWorkingDay}</span></div>
                        <div><strong>Approved LWD:</strong> <span className="font-mono">{ex.approvedLastWorkingDay || 'Pending'}</span></div>
                      </div>
                      {ex.detailedReason && (
                        <p className="text-xs text-neutral-600">{ex.detailedReason}</p>
                      )}
                      {ex.workPlanSummary && (
                        <div className="text-xs p-2.5 bg-white border border-neutral-200 rounded-lg">
                          <strong>Work Plan Summary:</strong> {ex.workPlanSummary}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 8: ACTIVITY & AUDIT LOG */}
          {activeTab === 'audit' && (
            <div className="bg-white p-4 rounded-xl border border-neutral-200">
              <h3 className="text-xs font-extrabold uppercase tracking-wide text-neutral-700 mb-3">
                Employee Activity &amp; System Audit Trail (Latest {empAuditLogs.length})
              </h3>
              {empAuditLogs.length === 0 ? (
                <EmptyState title="No Audit Logs" description="No system audit events found for this employee." />
              ) : (
                <Table headers={['Timestamp', 'Action', 'Actor', 'Target Type', 'Details']}>
                  {empAuditLogs.map((log) => (
                    <tr key={log.id} className="text-xs hover:bg-neutral-50 align-top">
                      <td className="px-3 py-2 font-mono text-[11px] text-neutral-500 whitespace-nowrap">
                        {formatDateTime(log.timestamp)}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-[11px] whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-semibold">{log.actorName}</div>
                        <div className="text-[10px] text-neutral-400">{log.actorRole}</div>
                      </td>
                      <td className="px-3 py-2 text-neutral-600 whitespace-nowrap">{log.targetType}</td>
                      <td className="px-3 py-2 text-neutral-700 max-w-md">{log.details}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline File / Proof Preview Modal */}
      <Modal
        isOpen={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
        size="lg"
        title={previewFile?.title || 'Document Preview'}
        subtitle={
          previewFile
            ? `${previewFile.fileName}${previewFile.fileSizeKb ? ` (${previewFile.fileSizeKb} KB)` : ''}`
            : ''
        }
      >
        {previewFile && (
          <div className="space-y-3">
            <div className="flex justify-end">
              <a
                href={previewFile.dataUrl}
                download={previewFile.fileName}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-neutral-900 text-white rounded-lg hover:bg-neutral-800"
              >
                <Download className="w-3.5 h-3.5" />
                Download File
              </a>
            </div>
            {previewFile.dataUrl.startsWith('data:image/') ? (
              <div className="border border-neutral-200 rounded-lg overflow-hidden bg-neutral-100 flex items-center justify-center max-h-[65vh]">
                <img
                  src={previewFile.dataUrl}
                  alt={previewFile.title}
                  className="max-h-[65vh] w-auto object-contain"
                />
              </div>
            ) : previewFile.dataUrl.startsWith('data:application/pdf') ? (
              <iframe
                src={previewFile.dataUrl}
                title={previewFile.title}
                className="w-full h-[65vh] border border-neutral-200 rounded-lg"
              />
            ) : (
              <div className="p-4 text-xs text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-lg">
                Preview is not available for this file type. Click <strong>Download File</strong> above to open it.
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
