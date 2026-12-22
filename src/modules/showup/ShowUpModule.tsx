import React, { useState, useEffect } from 'react';
import {
  Clock,
  Calendar,
  FileCheck,
  IndianRupee,
  FolderLock,
  Sliders,
  AlertTriangle,
  Plus,
  Printer,
  Lock,
  CheckCircle2,
  XCircle,
  Zap,
  Umbrella,
  MapPin,
  Users,
  Cake,
  LogOut,
  FileText,
  ShieldCheck,
  History,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  Card,
  Button,
  Badge,
  Tabs,
  Table,
  Modal,
  EmptyState,
  useToast,
} from '../../core/components/DesignSystem';
import { FirestoreEngine } from '../../core/firebase/firebaseConfig';
import { PermissionsService } from '../../core/services/permissionsService';
import { AuditService } from '../../core/services/auditService';
import { NotificationService } from '../../core/services/notificationService';
import {
  SEED_SHOWUP_POLICY,
  SEED_SHOWUP_HOLIDAYS,
  SEED_GRATTITUDE_ACCOUNTS_ACCESS,
} from '../../core/seedData';
import { PolicyEngine } from './policyEngine';
import { PunchWidget } from './PunchWidget';
import { DailyAttendanceDetailsTable } from './DailyAttendanceDetailsTable';
import { AttendanceCalendar } from './AttendanceCalendar';
import { DocumentVaultView } from './DocumentVaultView';
import { AdminGpsDashboard } from './AdminGpsDashboard';
import { WhoIsInOfficeDashboard } from './WhoIsInOfficeDashboard';
import { AdminMonthlyAttendanceRegister } from './AdminMonthlyAttendanceRegister';
import { ShiftManagementPanel } from './ShiftManagementPanel';
import { LeaveManagementRestructured } from './LeaveManagementRestructured';
import { EmployeeExitWorkflow } from './EmployeeExitWorkflow';
import { EmployeeEventsCalendar } from './EmployeeEventsCalendar';
import { AdminSalarySlipGenerator } from './AdminSalarySlipGenerator';
import { AdminEmployeeMonitoring } from './AdminEmployeeMonitoring';
import type {
  Employee,
  ShowupAttendanceRecord,
  ShowupPolicyConfig,
  ShowupLeaveBalance,
  ShowupLeaveRequest,
  ShowupRegularization,
  ShowupHoliday,
  ShowupSalaryStructure,
  ShowupPayslip,
  ShowupDocument,
  CompensationLockConfig,
  GrattitudeAccountsAccessConfig,
  LeaveType,
  LeaveTransactionEntry,
  CslDeductionAuditEntry,
} from '../../core/types';

export const ShowUpModule: React.FC<{
  currentEmployee: Employee;
}> = ({ currentEmployee }) => {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<
    | 'who-is-in-office'
    | 'team-attendance'
    | 'employee-monitoring'
    | 'monthly-register'
    | 'shift-management'
    | 'attendance'
    | 'leaves'
    | 'events-calendar'
    | 'exit-workflow'
    | 'regularization'
    | 'payroll'
    | 'salary-slip-generation'
    | 'vault'
    | 'policy-admin'
    | 'gps-admin'
  >(() =>
    PermissionsService.isAdmin(currentEmployee)
      ? 'who-is-in-office'
      : PermissionsService.isAccountsProfile(currentEmployee)
      ? 'salary-slip-generation'
      : 'attendance'
  );

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [attendance, setAttendance] = useState<ShowupAttendanceRecord[]>([]);
  const [policy, setPolicy] = useState<ShowupPolicyConfig>(SEED_SHOWUP_POLICY);
  const [leaveBalances, setLeaveBalances] = useState<ShowupLeaveBalance[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<ShowupLeaveRequest[]>([]);
  const [regularizations, setRegularizations] = useState<
    ShowupRegularization[]
  >([]);
  const [holidays, setHolidays] = useState<ShowupHoliday[]>([]);
  const [salaryStructures, setSalaryStructures] = useState<
    ShowupSalaryStructure[]
  >([]);
  const [payslips, setPayslips] = useState<ShowupPayslip[]>([]);
  const [documents, setDocuments] = useState<ShowupDocument[]>([]);
  const [vaultInitialCategory, setVaultInitialCategory] = useState<
    string | undefined
  >(undefined);
  const [lockConfig, setLockConfig] = useState<CompensationLockConfig | null>(
    null
  );
  const [accountsAccess, setAccountsAccess] =
    useState<GrattitudeAccountsAccessConfig>(SEED_GRATTITUDE_ACCOUNTS_ACCESS);

  // Leave Request Form
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<LeaveType>('SL');
  const [leaveStart, setLeaveStart] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [leaveEnd, setLeaveEnd] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveError, setLeaveError] = useState('');

  // Regularization Form
  const [regModalOpen, setRegModalOpen] = useState(false);
  const [regDate, setRegDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [regPunchIn, setRegPunchIn] = useState('09:30');
  const [regPunchOut, setRegPunchOut] = useState('18:30');
  const [regReason, setRegReason] = useState('');

  // Payroll & Payslip Viewer
  const [payrollMonth, setPayrollMonth] = useState(
    new Date().toISOString().slice(0, 7)
  );
  const [ctcModalEmp, setCtcModalEmp] = useState<Employee | null>(null);
  const [annualCtcInput, setAnnualCtcInput] = useState<number>(1200000);
  const [viewingPayslip, setViewingPayslip] = useState<ShowupPayslip | null>(
    null
  );

  // Holiday Form
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [holidayType, setHolidayType] = useState<'General' | 'Restricted'>('General');

  // CSL Deduction Approval & Admin Audit Log
  const [cslAuditLogs, setCslAuditLogs] = useState<CslDeductionAuditEntry[]>(
    []
  );
  const [cslAuditEmpFilter, setCslAuditEmpFilter] = useState<string>('ALL');
  const [approvingCslEmpId, setApprovingCslEmpId] = useState<string | null>(
    null
  );
  const [lastCslImpactBanner, setLastCslImpactBanner] = useState<{
    employeeName: string;
    date: string;
    prevLateMarks: number;
    updatedLateMarks: number;
    prevApprovedCsl: number;
    updatedApprovedCsl: number;
    prevPendingCsl: number;
    updatedPendingCsl: number;
    reversalAmount: number;
    pendingDelta: number;
  } | null>(null);

  useEffect(() => {
    const u1 = FirestoreEngine.subscribeCollection<Employee>(
      'employees',
      setEmployees
    );
    const u2 = FirestoreEngine.subscribeCollection<ShowupAttendanceRecord>(
      'showup_attendance',
      setAttendance
    );
    const u3 = FirestoreEngine.subscribeCollection<ShowupPolicyConfig>(
      'showup_policy',
      (items) => {
        const found = items.find((i) => i.id === 'default_policy');
        if (found) setPolicy({ ...SEED_SHOWUP_POLICY, ...found });
      }
    );
    const u4 = FirestoreEngine.subscribeCollection<ShowupLeaveBalance>(
      'showup_leave_balances',
      setLeaveBalances
    );
    const u5 = FirestoreEngine.subscribeCollection<ShowupLeaveRequest>(
      'showup_leave_requests',
      setLeaveRequests
    );
    const u6 = FirestoreEngine.subscribeCollection<ShowupRegularization>(
      'showup_regularizations',
      setRegularizations
    );
    const u7 = FirestoreEngine.subscribeCollection<ShowupHoliday>(
      'showup_holidays',
      (items) => {
        const list = items.length > 0 ? items : SEED_SHOWUP_HOLIDAYS;
        setHolidays([...list].sort((a, b) => a.date.localeCompare(b.date)));
      }
    );
    const u8 = FirestoreEngine.subscribeCollection<ShowupSalaryStructure>(
      'showup_salary_structures',
      setSalaryStructures
    );
    const u9 = FirestoreEngine.subscribeCollection<ShowupPayslip>(
      'showup_payslips',
      setPayslips
    );
    const u10 = FirestoreEngine.subscribeCollection<ShowupDocument>(
      'showup_documents',
      setDocuments
    );
    const u11 = FirestoreEngine.subscribeCollection<CompensationLockConfig>(
      'showup_compensation_lock',
      (items) => {
        const found = items.find((i) => i.id === 'global_lock');
        if (found) setLockConfig(found);
      }
    );
    const u12 = FirestoreEngine.subscribeCollection<any>(
      'app_settings',
      (items) => {
        const found = items.find((i) => i.id === 'grattitude_accounts_access');
        if (found) {
          setAccountsAccess({ ...SEED_GRATTITUDE_ACCOUNTS_ACCESS, ...found });
        }
      }
    );
    const u13 = FirestoreEngine.subscribeCollection<CslDeductionAuditEntry>(
      'showup_csl_audit_logs',
      (items) => {
        const sorted = [...items].sort((a, b) =>
          (b.createdAt || '').localeCompare(a.createdAt || '')
        );
        setCslAuditLogs(sorted);
      }
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
      u8();
      u9();
      u10();
      u11();
      u12();
      u13();
    };
  }, []);

  const isAdmin = PermissionsService.isAdmin(currentEmployee);
  const isCEO = PermissionsService.isCEO(currentEmployee);
  const canAccessMonthlyRegister =
    PermissionsService.canViewMonthlyAttendanceRegister(currentEmployee);
  const isManager = PermissionsService.isManager(currentEmployee);
  const isAccountsProfile = PermissionsService.isAccountsProfile(currentEmployee);
  const canAccessSalarySlips = PermissionsService.canAccessSalarySlipGeneration(
    currentEmployee,
    accountsAccess
  );
  const canManagePayroll = PermissionsService.canAccessStatutoryPayrollManager(
    currentEmployee,
    accountsAccess
  );
  const canRunBulkPayroll =
    isAdmin || isCEO || (isAccountsProfile && accountsAccess.canRunBulkPayroll);

  useEffect(() => {
    if (!isAccountsProfile) return;
    if (
      activeTab === 'salary-slip-generation' &&
      !accountsAccess.canAccessSalarySlipGeneration &&
      accountsAccess.canAccessStatutoryPayroll
    ) {
      setActiveTab('payroll');
    } else if (
      activeTab === 'payroll' &&
      !accountsAccess.canAccessStatutoryPayroll &&
      accountsAccess.canAccessSalarySlipGeneration
    ) {
      setActiveTab('salary-slip-generation');
    } else if (
      activeTab !== 'salary-slip-generation' &&
      activeTab !== 'payroll'
    ) {
      setActiveTab(
        accountsAccess.canAccessSalarySlipGeneration
          ? 'salary-slip-generation'
          : 'payroll'
      );
    }
  }, [isAccountsProfile, accountsAccess, activeTab]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const myAttendance = attendance.filter(
    (r) => r.employeeId === currentEmployee.id
  );
  const todayRecord =
    myAttendance.find((r) => r.date === todayStr) || null;
  const myLeaveBalance =
    leaveBalances.find((b) => b.employeeId === currentEmployee.id) || null;

  const STATUTORY_LEAVE_TYPES: LeaveType[] = [
    'CL',
    'SL',
    'EL',
    'Optional',
    'Maternity',
    'Paternity',
    'LWP',
  ];

  const getPolicyQuotaForType = (
    lt: LeaveType,
    pol: ShowupPolicyConfig = policy
  ): number => {
    switch (lt) {
      case 'CL':
        return pol.clQuotaPerYear ?? 0;
      case 'SL':
        return pol.slQuotaPerYear ?? 12;
      case 'EL':
        return pol.elQuotaPerYear ?? 12;
      case 'Optional':
        return pol.optionalHolidaysPerYear ?? 4;
      case 'Maternity':
        return pol.maternityQuotaDays ?? 180;
      case 'Paternity':
        return pol.paternityQuotaDays ?? 15;
      case 'LWP':
        return pol.lwpQuotaDays ?? 90;
      case 'CSL':
        return pol.slQuotaPerYear ?? 12;
      default:
        return 12;
    }
  };

  const getEmployeeLeaveBalance = (
    empId: string,
    lt: LeaveType,
    pol: ShowupPolicyConfig = policy
  ): number => {
    const baseQuota = getPolicyQuotaForType(lt, pol);
    const approvedDaysTaken = leaveRequests
      .filter(
        (r) =>
          r.employeeId === empId &&
          r.leaveType === lt &&
          r.status === 'Approved'
      )
      .reduce((sum, r) => sum + (r.days || 0), 0);
    return Math.max(0, baseQuota - approvedDaysTaken);
  };

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveError('');

    const validation = PolicyEngine.validateLeavePolicy(
      leaveType,
      leaveStart,
      policy
    );
    if (!validation.valid) {
      setLeaveError(validation.error || 'Leave policy validation failed.');
      return;
    }

    const startMs = new Date(leaveStart).getTime();
    const endMs = new Date(leaveEnd).getTime();
    if (endMs < startMs) {
      setLeaveError('End date cannot be earlier than start date.');
      return;
    }
    const days = Math.max(
      1,
      Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1
    );

    const availableBal = getEmployeeLeaveBalance(currentEmployee.id, leaveType);
    if (days > availableBal) {
      setLeaveError(
        `Insufficient ${leaveType} balance: requesting ${days} day(s), but only ${availableBal} day(s) available under current HRMS policy.`
      );
      return;
    }

    const newReq: ShowupLeaveRequest = {
      id: `leave_${Date.now()}`,
      employeeId: currentEmployee.id,
      employeeName: currentEmployee.name,
      department: currentEmployee.department,
      reportingManagerId: currentEmployee.reportingManagerId || 'EMP-001',
      leaveType,
      startDate: leaveStart,
      endDate: leaveEnd,
      days,
      reason: leaveReason.trim(),
      status: 'Pending',
      appliedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument('showup_leave_requests', newReq.id, newReq);
    await NotificationService.create({
      recipientId: newReq.reportingManagerId,
      title: 'New Leave Request Pending Approval',
      message: `${currentEmployee.name} requested ${days} day(s) of ${leaveType} (${leaveStart} to ${leaveEnd}).`,
      route: '/showup',
      actorName: currentEmployee.name,
    });
    if (newReq.reportingManagerId !== 'EMP-001') {
      await NotificationService.create({
        recipientId: 'EMP-001',
        title: 'New Leave Request Pending Approval',
        message: `${currentEmployee.name} requested ${days} day(s) of ${leaveType} (${leaveStart} to ${leaveEnd}).`,
        route: '/showup',
        actorName: currentEmployee.name,
      });
    }

    showToast(
      'success',
      'Leave Application Submitted',
      `${days} day(s) of ${leaveType} submitted for manager approval.`
    );
    setLeaveReason('');
    setLeaveModalOpen(false);
  };

  const handleReviewLeave = async (
    req: ShowupLeaveRequest,
    decision: 'Approved' | 'Rejected'
  ) => {
    if (
      !PermissionsService.canManageLeaveOrRegularization(
        currentEmployee,
        req,
        employees
      )
    ) {
      showToast(
        'error',
        'Access Denied',
        'Only the assigned Reporting Manager or Admin can review this leave request.'
      );
      return;
    }

    await FirestoreEngine.updateDocument<ShowupLeaveRequest>(
      'showup_leave_requests',
      req.id,
      {
        status: decision,
        reviewedBy: currentEmployee.name,
        reviewedAt: new Date().toISOString(),
      }
    );

    if (decision === 'Approved') {
      const empBal = leaveBalances.find((b) => b.employeeId === req.employeeId);
      const updatedBalances = {} as Record<LeaveType, number>;
      for (const lt of STATUTORY_LEAVE_TYPES) {
        const currentAvailable = getEmployeeLeaveBalance(req.employeeId, lt);
        updatedBalances[lt] =
          lt === req.leaveType
            ? Math.max(0, currentAvailable - req.days)
            : currentAvailable;
      }
      await FirestoreEngine.setDocument('showup_leave_balances', req.employeeId, {
        id: req.employeeId,
        employeeId: req.employeeId,
        balances: updatedBalances,
        lateMarksCount: empBal?.lateMarksCount || 0,
        lateLeaveDeducted: empBal?.lateLeaveDeducted || 0,
        updatedAt: new Date().toISOString(),
      });
    }

    await NotificationService.create({
      recipientId: req.employeeId,
      title: `Leave Request ${decision}`,
      message: `Your ${req.leaveType} request (${req.startDate} to ${req.endDate}) was ${decision.toLowerCase()} by ${currentEmployee.name}.`,
      route: '/showup',
      actorName: currentEmployee.name,
    });

    await AuditService.log({
      action: `LEAVE_${decision.toUpperCase()}`,
      actor: currentEmployee,
      targetId: req.id,
      targetType: 'ShowupLeaveRequest',
      details: `${decision} ${req.days} day(s) of ${req.leaveType} for ${req.employeeName} (${req.startDate} to ${req.endDate}).`,
    });

    showToast(
      decision === 'Approved' ? 'success' : 'warning',
      `Leave ${decision}`,
      `${req.employeeName}'s ${req.leaveType} request marked as ${decision}.`
    );
  };

  const handleSubmitRegularization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regReason.trim()) return;
    const reg: ShowupRegularization = {
      id: `reg_${Date.now()}`,
      employeeId: currentEmployee.id,
      employeeName: currentEmployee.name,
      reportingManagerId: currentEmployee.reportingManagerId || 'EMP-001',
      date: regDate,
      requestedPunchIn: regPunchIn,
      requestedPunchOut: regPunchOut,
      reason: regReason.trim(),
      status: 'Pending',
      createdAt: new Date().toISOString(),
    };
    await FirestoreEngine.setDocument('showup_regularizations', reg.id, reg);
    await NotificationService.create({
      recipientId: reg.reportingManagerId,
      title: 'New Attendance Regularization Request',
      message: `${currentEmployee.name} requested punch regularization for ${regDate} (${regPunchIn}–${regPunchOut}).`,
      route: '/showup',
      actorName: currentEmployee.name,
    });
    if (reg.reportingManagerId !== 'EMP-001') {
      await NotificationService.create({
        recipientId: 'EMP-001',
        title: 'New Attendance Regularization Request',
        message: `${currentEmployee.name} requested punch regularization for ${regDate} (${regPunchIn}–${regPunchOut}).`,
        route: '/showup',
        actorName: currentEmployee.name,
      });
    }
    showToast(
      'success',
      'Regularization Request Submitted',
      `Requested correction for ${regDate} (${regPunchIn}–${regPunchOut}).`
    );
    setRegReason('');
    setRegModalOpen(false);
  };

  const handleReviewRegularization = async (
    reg: ShowupRegularization,
    decision: 'Approved' | 'Rejected'
  ) => {
    if (
      !PermissionsService.canManageLeaveOrRegularization(
        currentEmployee,
        reg,
        employees
      )
    ) {
      showToast(
        'error',
        'Access Denied',
        'Only the assigned Reporting Manager or Admin can review this regularization request.'
      );
      return;
    }

    const reviewedAtIso = new Date().toISOString();
    let cslNotificationSuffix = '';

    await FirestoreEngine.updateDocument<ShowupRegularization>(
      'showup_regularizations',
      reg.id,
      {
        status: decision,
        reviewedBy: currentEmployee.name,
        reviewedAt: reviewedAtIso,
      }
    );

    let auditDetails = `${decision} attendance regularization for ${reg.employeeName} on ${reg.date} (Requested: ${reg.requestedPunchIn}–${reg.requestedPunchOut}).`;

    if (decision === 'Approved') {
      const [inH, inM] = reg.requestedPunchIn.split(':').map(Number);
      const [outH, outM] = reg.requestedPunchOut.split(':').map(Number);
      const totalHours = Math.max(
        0,
        Math.round(((outH * 60 + outM - (inH * 60 + inM)) / 60) * 100) / 100
      );
      const targetEmp = employees.find(
        (e) =>
          e.id === reg.employeeId ||
          e.ecode.replace(/^#/, '') === reg.employeeId.replace(/^#/, '')
      );
      const isLate = PolicyEngine.isPunchInLate(
        reg.requestedPunchIn,
        policy,
        targetEmp,
        reg.date
      );
      const evalStatus = PolicyEngine.evaluateAttendanceStatus(
        totalHours,
        isLate,
        policy
      );

      // CRITICAL: Fetch existing attendance record FIRST so we NEVER erase or overwrite
      // original GPS coordinates, location statuses, device details, or original timestamps.
      const attId = `${reg.employeeId}_${reg.date}`;
      const regEmpNorm = PermissionsService.normalizeEmpId(reg.employeeId);
      const existingAtt =
        (await FirestoreEngine.getDocument<ShowupAttendanceRecord>(
          'showup_attendance',
          attId
        )) ||
        attendance.find(
          (a) =>
            a.date === reg.date &&
            (a.id === attId ||
              PermissionsService.normalizeEmpId(a.employeeId) === regEmpNorm)
        ) ||
        null;

      const origInPunch = existingAtt?.punches?.find((p) => p.type === 'IN');
      const origOutPunch = [...(existingAtt?.punches || [])]
        .reverse()
        .find((p) => p.type === 'OUT');

      const preservedInLocStatus =
        existingAtt?.checkInLocationStatus ||
        origInPunch?.locationStatus ||
        (existingAtt?.locationStatus === 'Office'
          ? 'In Office'
          : existingAtt?.locationStatus);
      const preservedInGps =
        existingAtt?.checkInLocation || origInPunch?.gpsLocation;
      const preservedInDist =
        existingAtt?.checkInDistanceFromOfficeMeters ??
        origInPunch?.distanceFromOfficeMeters ??
        existingAtt?.distanceFromOfficeMeters;
      const preservedInDevice =
        existingAtt?.checkInDevice || origInPunch?.deviceInfo;

      const preservedOutLocStatus =
        existingAtt?.checkOutLocationStatus || origOutPunch?.locationStatus;
      const preservedOutGps =
        existingAtt?.checkOutLocation || origOutPunch?.gpsLocation;
      const preservedOutDist =
        existingAtt?.checkOutDistanceFromOfficeMeters ??
        origOutPunch?.distanceFromOfficeMeters;
      const preservedOutDevice =
        existingAtt?.checkOutDevice || origOutPunch?.deviceInfo;

      const origCheckInTs =
        existingAtt?.originalCheckInTimestamp ||
        existingAtt?.checkInTimestamp ||
        origInPunch?.timestamp;
      const origCheckOutTs =
        existingAtt?.originalCheckOutTimestamp ||
        existingAtt?.checkOutTimestamp ||
        origOutPunch?.timestamp;

      const regInTimestamp = `${reg.date}T${reg.requestedPunchIn}:00`;
      const regOutTimestamp = `${reg.date}T${reg.requestedPunchOut}:00`;

      const regularizedAtt: ShowupAttendanceRecord = {
        ...(existingAtt || {}),
        id: existingAtt?.id || attId,
        employeeId: existingAtt?.employeeId || reg.employeeId,
        employeeName: existingAtt?.employeeName || reg.employeeName,
        employeeEcode: existingAtt?.employeeEcode || targetEmp?.ecode,
        department: existingAtt?.department || targetEmp?.department,
        date: reg.date,
        status: evalStatus.status,
        punches: [
          {
            type: 'IN',
            timestamp: regInTimestamp,
            locationNote:
              preservedInLocStatus || 'Location Unavailable',
            ...(preservedInLocStatus
              ? { locationStatus: preservedInLocStatus }
              : { locationStatus: 'Location Unavailable' }),
            ...(preservedInDist !== undefined
              ? { distanceFromOfficeMeters: preservedInDist }
              : {}),
            ...(preservedInDevice ? { deviceInfo: preservedInDevice } : {}),
            ...(preservedInGps ? { gpsLocation: preservedInGps } : {}),
          },
          {
            type: 'OUT',
            timestamp: regOutTimestamp,
            locationNote:
              preservedOutLocStatus || 'Location Unavailable',
            ...(preservedOutLocStatus
              ? { locationStatus: preservedOutLocStatus }
              : { locationStatus: 'Location Unavailable' }),
            ...(preservedOutDist !== undefined
              ? { distanceFromOfficeMeters: preservedOutDist }
              : {}),
            ...(preservedOutDevice ? { deviceInfo: preservedOutDevice } : {}),
            ...(preservedOutGps ? { gpsLocation: preservedOutGps } : {}),
          },
        ],
        // Preserve original captured Check-In / Check-Out GPS, location statuses, and device info untouched
        checkInTimestamp: origCheckInTs || regInTimestamp,
        checkInLocation: preservedInGps,
        checkInLocationStatus: preservedInLocStatus || 'Location Unavailable',
        checkInDistanceFromOfficeMeters: preservedInDist,
        checkInLocationUnavailableReason:
          existingAtt?.checkInLocationUnavailableReason ||
          (!preservedInGps && !preservedInLocStatus
            ? 'Added via approved regularization (no original GPS punch captured)'
            : undefined),
        checkInDevice: preservedInDevice,
        checkOutTimestamp: origCheckOutTs || regOutTimestamp,
        checkOutLocation: preservedOutGps,
        checkOutLocationStatus: preservedOutLocStatus || 'Location Unavailable',
        checkOutDistanceFromOfficeMeters: preservedOutDist,
        checkOutLocationUnavailableReason:
          existingAtt?.checkOutLocationUnavailableReason ||
          (!preservedOutGps && !preservedOutLocStatus
            ? 'Added via approved regularization (no original GPS punch captured)'
            : undefined),
        checkOutDevice: preservedOutDevice,
        locationStatus: preservedInLocStatus || 'Location Unavailable',
        distanceFromOfficeMeters: preservedInDist,
        // Permanently retain original snapshot for audit & separate Admin inspection
        originalCheckInTimestamp: origCheckInTs,
        originalCheckOutTimestamp: origCheckOutTs,
        originalPunches: existingAtt?.originalPunches || existingAtt?.punches,
        originalStatus: existingAtt?.originalStatus || existingAtt?.status,
        originalTotalHours:
          existingAtt?.originalTotalHours ?? existingAtt?.totalHours,
        regularization: {
          regularizationId: reg.id,
          status: 'Approved',
          approvedBy: currentEmployee.name,
          approvedAt: reviewedAtIso,
          requestedPunchIn: reg.requestedPunchIn,
          requestedPunchOut: reg.requestedPunchOut,
          reason: reg.reason,
        },
        totalHours,
        isLate,
        isHalfDay: evalStatus.isHalfDay,
        updatedAt: reviewedAtIso,
      };
      await FirestoreEngine.setDocument(
        'showup_attendance',
        regularizedAtt.id,
        regularizedAtt
      );

      auditDetails = `Approved regularization for ${reg.employeeName} on ${reg.date}. Original: IN=${
        origCheckInTs ? new Date(origCheckInTs).toLocaleTimeString() : 'None'
      }, OUT=${
        origCheckOutTs ? new Date(origCheckOutTs).toLocaleTimeString() : 'None'
      }, Location=${
        preservedInLocStatus || 'Location Unavailable'
      } -> Approved Correction: ${reg.requestedPunchIn}–${
        reg.requestedPunchOut
      } (${totalHours}h) by ${currentEmployee.name}. Original GPS & timestamps preserved.`;

      // Recalculate late marks and CSL deduction if regularization changed late status
      const wasLate = Boolean(
        existingAtt?.isLate ||
          (!existingAtt?.regularization &&
            (existingAtt?.status === 'Late' ||
              existingAtt?.originalStatus === 'Late'))
      );

      if (wasLate !== isLate) {
        const targetBalId = targetEmp?.id || reg.employeeId;
        const empBal =
          (await FirestoreEngine.getDocument<ShowupLeaveBalance>(
            'showup_leave_balances',
            targetBalId
          )) ||
          leaveBalances.find((b) => {
            const bNorm = PermissionsService.normalizeEmpId(b.employeeId || b.id);
            const tIdNorm = PermissionsService.normalizeEmpId(targetEmp?.id || reg.employeeId);
            const tEcNorm = PermissionsService.normalizeEmpId(targetEmp?.ecode);
            return bNorm !== '' && (bNorm === tIdNorm || bNorm === tEcNorm);
          }) ||
          null;

        if (empBal) {
          const prevLateMarks = empBal.lateMarksCount || 0;
          const updatedLateMarks =
            wasLate && !isLate
              ? Math.max(0, prevLateMarks - 1)
              : prevLateMarks + 1;

          if (updatedLateMarks !== prevLateMarks) {
            const prevCalculated = PolicyEngine.calculateLateLeaveDeduction(
              prevLateMarks,
              policy
            );
            const prevApproved = Math.max(
              0,
              empBal.cslApprovedDeductions ?? empBal.lateLeaveDeducted ?? 0
            );
            const prevPending = Math.max(
              0,
              Math.round(
                (empBal.cslPendingDeduction ??
                  Math.max(0, prevCalculated - prevApproved)) *
                  100
              ) / 100
            );

            const newCalculated = PolicyEngine.calculateLateLeaveDeduction(
              updatedLateMarks,
              policy
            );
            let newApproved = prevApproved;
            let newPending = 0;
            let reversalAmount = 0;

            const currentCslBal =
              empBal.balances?.CSL ?? empBal.cslAvailable ?? 0;
            let updatedCslBal = currentCslBal;
            const updatedTransactions: LeaveTransactionEntry[] = [
              ...(empBal.transactions || []),
            ];

            if (newCalculated < prevApproved) {
              reversalAmount =
                Math.round((prevApproved - newCalculated) * 100) / 100;
              newApproved = newCalculated;
              newPending = 0;
              updatedCslBal =
                Math.round((currentCslBal + reversalAmount) * 100) / 100;
              updatedTransactions.push({
                id: `tx_csl_rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                employeeId: empBal.employeeId,
                employeeName: targetEmp?.name || reg.employeeName,
                section: 'CSL',
                leaveType: 'CSL',
                transactionType: 'ADMIN_ADJUSTMENT',
                amount: reversalAmount,
                balanceAfter: updatedCslBal,
                effectiveDate: reg.date,
                remark: `CSL deduction reversed (+${reversalAmount} d) after approved regularization on ${reg.date} (Late marks: ${prevLateMarks} → ${updatedLateMarks}).`,
                createdBy: currentEmployee.name,
                createdAt: reviewedAtIso,
              });
            } else {
              newPending = Math.max(
                0,
                Math.round((newCalculated - newApproved) * 100) / 100
              );
            }

            const monthKey = reg.date.slice(0, 7);
            const updatedMonthlyLateMarks = {
              ...(empBal.monthlyLateMarks || {}),
            };
            const prevMonthCount = updatedMonthlyLateMarks[monthKey] || 0;
            updatedMonthlyLateMarks[monthKey] =
              wasLate && !isLate
                ? Math.max(0, prevMonthCount - 1)
                : prevMonthCount + 1;

            const updatedBalDoc: ShowupLeaveBalance = {
              ...empBal,
              balances: {
                ...(empBal.balances || {}),
                CSL: updatedCslBal,
              },
              cslAvailable: updatedCslBal,
              lateMarksCount: updatedLateMarks,
              monthlyLateMarks: updatedMonthlyLateMarks,
              cslApprovedDeductions: newApproved,
              lateLeaveDeducted: newApproved,
              cslLateDeductions: newApproved,
              cslPendingDeduction: newPending,
              transactions: updatedTransactions,
              updatedAt: reviewedAtIso,
            };

            await FirestoreEngine.setDocument(
              'showup_leave_balances',
              empBal.id,
              updatedBalDoc
            );

            const pendingDelta =
              Math.round((newPending - prevPending) * 100) / 100;
            const auditEntryId = `csl_audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const cslAuditEntry: CslDeductionAuditEntry = {
              id: auditEntryId,
              employeeId: targetEmp?.id || reg.employeeId,
              employeeName: targetEmp?.name || reg.employeeName,
              employeeEcode: targetEmp?.ecode,
              eventType:
                reversalAmount > 0
                  ? 'DEDUCTION_REVERSED'
                  : 'REGULARIZATION_RECALCULATED',
              eventDate: reg.date,
              details:
                reversalAmount > 0
                  ? `Regularization on ${reg.date} (${reg.requestedPunchIn}–${reg.requestedPunchOut}) cleared a late mark. Reversed +${reversalAmount} CSL back to balance.`
                  : `Regularization on ${reg.date} (${reg.requestedPunchIn}–${reg.requestedPunchOut}) updated late marks (${prevLateMarks} → ${updatedLateMarks}). Pending CSL adjusted from ${prevPending} to ${newPending}.`,
              previousLateMarks: prevLateMarks,
              updatedLateMarks,
              calculatedCsl: newCalculated,
              previousApprovedCsl: prevApproved,
              updatedApprovedCsl: newApproved,
              previousPendingCsl: prevPending,
              updatedPendingCsl: newPending,
              cslDelta: reversalAmount > 0 ? -reversalAmount : 0,
              approvalStatus: reversalAmount > 0 ? 'Reversed' : 'Adjusted',
              approverName: currentEmployee.name,
              approvedAt: reviewedAtIso,
              regularizationId: reg.id,
              regularizationDate: reg.date,
              regularizationStatus: 'Approved',
              createdAt: reviewedAtIso,
            };

            await FirestoreEngine.setDocument(
              'showup_csl_audit_logs',
              auditEntryId,
              cslAuditEntry
            );

            setLastCslImpactBanner({
              employeeName: targetEmp?.name || reg.employeeName,
              date: reg.date,
              prevLateMarks,
              updatedLateMarks,
              prevApprovedCsl: prevApproved,
              updatedApprovedCsl: newApproved,
              prevPendingCsl: prevPending,
              updatedPendingCsl: newPending,
              reversalAmount,
              pendingDelta,
            });

            cslNotificationSuffix =
              reversalAmount > 0
                ? ` Late marks updated (${prevLateMarks} → ${updatedLateMarks}) and +${reversalAmount} CSL was credited back to your balance.`
                : ` Late marks updated (${prevLateMarks} → ${updatedLateMarks}); pending CSL deduction is now ${newPending} d.`;
            auditDetails += cslNotificationSuffix;
          }
        }
      }
    }

    await NotificationService.create({
      recipientId: reg.employeeId,
      title: `Regularization Request ${decision}`,
      message: `Your attendance regularization for ${reg.date} (${reg.requestedPunchIn}–${reg.requestedPunchOut}) was ${decision.toLowerCase()} by ${currentEmployee.name}.${cslNotificationSuffix}`,
      route: '/showup',
      actorName: currentEmployee.name,
    });

    await AuditService.log({
      action: `REGULARIZATION_${decision.toUpperCase()}`,
      actor: currentEmployee,
      targetId: reg.id,
      targetType: 'ShowupRegularization',
      details: auditDetails,
    });
    showToast(
      decision === 'Approved' ? 'success' : 'warning',
      `Regularization ${decision}`,
      decision === 'Approved'
        ? `Regularization approved for ${reg.date}. Original GPS & timestamps preserved.`
        : `Regularization request for ${reg.date} rejected. Original attendance untouched.`
    );
  };

  const handleApproveCslDeduction = async (emp: Employee) => {
    if (approvingCslEmpId) return;
    const isDirectReport = directReports.some(
      (dr) =>
        PermissionsService.normalizeEmpId(dr.id) ===
          PermissionsService.normalizeEmpId(emp.id) ||
        PermissionsService.normalizeEmpId(dr.ecode) ===
          PermissionsService.normalizeEmpId(emp.ecode)
    );
    if (!isAdmin && !isDirectReport) {
      showToast(
        'error',
        'Access Denied',
        'Only the assigned Reporting Manager or Admin can approve CSL deductions.'
      );
      return;
    }

    setApprovingCslEmpId(emp.id);
    try {
      const empIdNorm = PermissionsService.normalizeEmpId(emp.id);
      const empEcNorm = PermissionsService.normalizeEmpId(emp.ecode);
      const empBal =
        (await FirestoreEngine.getDocument<ShowupLeaveBalance>(
          'showup_leave_balances',
          emp.id
        )) ||
        leaveBalances.find((b) => {
          const bNorm = PermissionsService.normalizeEmpId(b.employeeId || b.id);
          return bNorm !== '' && (bNorm === empIdNorm || bNorm === empEcNorm);
        }) ||
        null;

      if (!empBal) {
        showToast(
          'error',
          'Balance Not Found',
          `No leave balance record found for ${emp.name}.`
        );
        return;
      }

      const lateMarks = empBal.lateMarksCount || 0;
      const calculated = PolicyEngine.calculateLateLeaveDeduction(
        lateMarks,
        policy
      );
      const prevApproved = Math.max(
        0,
        empBal.cslApprovedDeductions ?? empBal.lateLeaveDeducted ?? 0
      );
      const pending = Math.max(
        0,
        Math.round(
          (empBal.cslPendingDeduction ?? Math.max(0, calculated - prevApproved)) *
            100
        ) / 100
      );

      if (pending <= 0) {
        showToast(
          'info',
          'Nothing Pending',
          `${emp.name} has no pending CSL deduction awaiting approval.`
        );
        return;
      }

      const nowIso = new Date().toISOString();
      const todayStr = nowIso.slice(0, 10);
      const newApproved = Math.round((prevApproved + pending) * 100) / 100;
      const currentCslBal = empBal.balances?.CSL ?? empBal.cslAvailable ?? 0;
      const newCslBal = Math.max(
        0,
        Math.round((currentCslBal - pending) * 100) / 100
      );

      const newTx: LeaveTransactionEntry = {
        id: `tx_csl_ded_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        employeeId: empBal.employeeId,
        employeeName: emp.name,
        section: 'CSL',
        leaveType: 'CSL',
        transactionType: 'LATE_MARK_DEDUCTION',
        amount: -pending,
        balanceAfter: newCslBal,
        effectiveDate: todayStr,
        remark: `Approved late-mark CSL deduction (-${pending} d for ${lateMarks} late marks). Approved by ${currentEmployee.name}.`,
        createdBy: currentEmployee.name,
        createdAt: nowIso,
      };

      const updatedBalDoc: ShowupLeaveBalance = {
        ...empBal,
        balances: {
          ...(empBal.balances || {}),
          CSL: newCslBal,
        },
        cslAvailable: newCslBal,
        cslApprovedDeductions: newApproved,
        lateLeaveDeducted: newApproved,
        cslLateDeductions: newApproved,
        cslPendingDeduction: 0,
        transactions: [...(empBal.transactions || []), newTx],
        updatedAt: nowIso,
      };

      await FirestoreEngine.setDocument(
        'showup_leave_balances',
        empBal.id,
        updatedBalDoc
      );

      const auditEntryId = `csl_audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const auditEntry: CslDeductionAuditEntry = {
        id: auditEntryId,
        employeeId: emp.id,
        employeeName: emp.name,
        employeeEcode: emp.ecode,
        eventType: 'DEDUCTION_APPROVED',
        eventDate: todayStr,
        details: `Approved pending CSL deduction of -${pending} d based on ${lateMarks} recorded late marks (Total approved: ${prevApproved} → ${newApproved} d).`,
        previousLateMarks: lateMarks,
        updatedLateMarks: lateMarks,
        calculatedCsl: calculated,
        previousApprovedCsl: prevApproved,
        updatedApprovedCsl: newApproved,
        previousPendingCsl: pending,
        updatedPendingCsl: 0,
        cslDelta: pending,
        approvalStatus: 'Approved',
        approverName: currentEmployee.name,
        approvedAt: nowIso,
        createdAt: nowIso,
      };

      await FirestoreEngine.setDocument(
        'showup_csl_audit_logs',
        auditEntryId,
        auditEntry
      );

      await NotificationService.create({
        recipientId: emp.id,
        title: 'CSL Late-Mark Deduction Approved',
        message: `Your pending late-mark CSL deduction of ${pending} day(s) (for ${lateMarks} late marks) was approved by ${currentEmployee.name}. Updated CSL balance: ${newCslBal} d.`,
        route: '/showup',
        actorName: currentEmployee.name,
      });

      await AuditService.log({
        action: 'CSL_DEDUCTION_APPROVED',
        actor: currentEmployee,
        targetId: emp.id,
        targetType: 'ShowupLeaveBalance',
        details: `Approved CSL deduction of -${pending} d for ${emp.name} (${emp.ecode}). Late marks: ${lateMarks}. Approved total: ${prevApproved} → ${newApproved} d. CSL balance: ${currentCslBal} → ${newCslBal} d.`,
      });

      showToast(
        'success',
        'CSL Deduction Approved',
        `Deducted ${pending} CSL from ${emp.name}. Remaining CSL: ${newCslBal} d.`
      );
    } finally {
      setApprovingCslEmpId(null);
    }
  };

  const handleSaveSalaryStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ctcModalEmp) return;
    const calc = PolicyEngine.calculateIndianCtcStructure(
      annualCtcInput,
      payrollMonth,
      ctcModalEmp.isAssociate
    );
    const struct: ShowupSalaryStructure = {
      id: ctcModalEmp.id,
      employeeId: ctcModalEmp.id,
      employeeName: ctcModalEmp.name,
      employeeEcode: ctcModalEmp.ecode,
      ...calc,
      updatedAt: new Date().toISOString(),
    };
    await FirestoreEngine.setDocument(
      'showup_salary_structures',
      struct.id,
      struct
    );
    await AuditService.log({
      action: 'SALARY_STRUCTURE_UPDATED',
      actor: currentEmployee,
      targetId: ctcModalEmp.id,
      targetType: 'ShowupSalaryStructure',
      details: `Configured Indian CTC structure for ${ctcModalEmp.name} (${ctcModalEmp.ecode}): Annual CTC ₹${annualCtcInput.toLocaleString('en-IN')} (Basic 50%, HRA 40%, Special 10%, No PF, PT only).`,
    });
    showToast(
      'success',
      'Indian CTC Structure Saved',
      `Monthly Gross ₹${calc.monthlyGross.toLocaleString('en-IN')} configured for ${ctcModalEmp.name} (No PF, PT ₹${calc.professionalTax}).`
    );
    setCtcModalEmp(null);
  };

  const handleBulkGeneratePayroll = async () => {
    const payrollEmployees = employees.filter((emp) => emp.id !== 'ACC-001');
    for (const emp of payrollEmployees) {
      const existingStruct = salaryStructures.find((s) => s.employeeId === emp.id);
      const annualCtc =
        existingStruct?.annualCtc ??
        (emp.level >= 4 ? 2400000 : emp.level === 0 ? 360000 : 1200000);
      const calc = PolicyEngine.calculateIndianCtcStructure(
        annualCtc,
        payrollMonth,
        emp.isAssociate
      );
      const struct: ShowupSalaryStructure = {
        id: emp.id,
        employeeId: emp.id,
        employeeName: emp.name,
        employeeEcode: emp.ecode,
        ...calc,
        updatedAt: new Date().toISOString(),
      };
      await FirestoreEngine.setDocument(
        'showup_salary_structures',
        struct.id,
        struct
      );

      // Compute LWP & Late leave deductions
      const empBal = leaveBalances.find((b) => b.employeeId === emp.id);
      const lateDeductionDays = empBal?.lateLeaveDeducted || 0;
      const empLwpLeaves = leaveRequests
        .filter(
          (r) =>
            r.employeeId === emp.id &&
            r.leaveType === 'LWP' &&
            r.status === 'Approved' &&
            r.startDate.startsWith(payrollMonth)
        )
        .reduce((acc, r) => acc + r.days, 0);

      const totalUnpaidDays = empLwpLeaves + lateDeductionDays;
      const perDayPay = struct.monthlyGross / 30;
      const lwpDeduction = Math.round(totalUnpaidDays * perDayPay);
      // No PF — Only PT, TDS, and LWP
      const totalDeductions =
        struct.professionalTax +
        struct.tdsMonthly +
        lwpDeduction;
      const netPay = Math.max(0, struct.monthlyGross - totalDeductions);

      const slipId = `${emp.id}_${payrollMonth}`;
      const slip: ShowupPayslip = {
        id: slipId,
        employeeId: emp.id,
        employeeName: emp.name,
        employeeEcode: emp.ecode,
        designation: emp.designation,
        department: emp.department,
        month: payrollMonth,
        paidDays: Math.max(0, 30 - totalUnpaidDays),
        lwpDays: empLwpLeaves,
        lateDeductionDays,
        grossEarnings: struct.monthlyGross,
        basic: struct.basic,
        hra: struct.hra,
        conveyance: struct.conveyance,
        medical: struct.medical,
        specialAllowance: struct.specialAllowance,
        employeePf: struct.employeePf,
        employerPf: struct.employerPf,
        professionalTax: struct.professionalTax,
        tds: struct.tdsMonthly,
        lwpDeduction,
        totalDeductions,
        netPay,
        netPayInWords: PolicyEngine.numberToIndianWords(netPay),
        generatedAt: new Date().toISOString(),
        generatedBy: currentEmployee.name,
      };
      await FirestoreEngine.setDocument('showup_payslips', slip.id, slip);
    }

    await AuditService.log({
      action: 'BULK_PAYROLL_GENERATED',
      actor: currentEmployee,
      targetId: payrollMonth,
      targetType: 'ShowupPayslipBatch',
      details: `Generated statutory Indian CTC payslips for ${employees.length} employee(s) for month ${payrollMonth}.`,
    });

    showToast(
      'success',
      'Bulk Payroll Generated',
      `Payslips generated for ${employees.length} employee(s) (${payrollMonth}).`
    );
  };

  const isMyCompensationLocked =
    PermissionsService.isCompensationLockedForViewer(
      currentEmployee,
      currentEmployee.id,
      lockConfig
    );

  // Strict RBAC Filtering: Requests are visible ONLY to the employee's Reporting Manager and Admin
  // (plus the employee's own personal submission history)
  const currentNormId = PermissionsService.normalizeEmpId(currentEmployee.id);
  const currentNormEcode = PermissionsService.normalizeEmpId(
    currentEmployee.ecode
  );

  const directReports = PermissionsService.getDirectReports(
    currentEmployee,
    employees
  );
  const hasDirectReports = directReports.length > 0;
  const canAccessTeamAttendance = !isAdmin && (hasDirectReports || isManager);

  const directReportNormSet = new Set<string>();
  directReports.forEach((dr) => {
    const nid = PermissionsService.normalizeEmpId(dr.id);
    const nec = PermissionsService.normalizeEmpId(dr.ecode);
    if (nid) directReportNormSet.add(nid);
    if (nec) directReportNormSet.add(nec);
  });

  const directReportAttendance = attendance.filter((rec) => {
    const recId = PermissionsService.normalizeEmpId(rec.employeeId);
    const recEc = PermissionsService.normalizeEmpId(rec.employeeEcode);
    return (
      (recId && directReportNormSet.has(recId)) ||
      (recEc && directReportNormSet.has(recEc))
    );
  });

  const directReportLeaveRequests = leaveRequests.filter((req) =>
    PermissionsService.isReportingManagerOfRequest(currentEmployee, req, employees)
  );

  const canAccessManagerApprovalQueue = isAdmin || hasDirectReports || isManager;

  const isPendingStatus = (status?: string): boolean => {
    const s = (status || '').trim().toLowerCase();
    return s === 'pending' || s.includes('pending');
  };

  const approvalQueueLeaveRequests = leaveRequests.filter((req) =>
    PermissionsService.canManageLeaveOrRegularization(
      currentEmployee,
      req,
      employees
    )
  );

  const myOwnLeaveRequests = leaveRequests.filter((req) => {
    const reqNorm = PermissionsService.normalizeEmpId(req.employeeId);
    return reqNorm === currentNormId || reqNorm === currentNormEcode;
  });

  const approvalQueueRegularizations = regularizations.filter((reg) =>
    PermissionsService.canManageLeaveOrRegularization(
      currentEmployee,
      reg,
      employees
    )
  );

  const myOwnRegularizations = regularizations.filter((reg) => {
    const regNorm = PermissionsService.normalizeEmpId(reg.employeeId);
    return regNorm === currentNormId || regNorm === currentNormEcode;
  });

  const pendingLeaveBadgeCount = canAccessManagerApprovalQueue
    ? approvalQueueLeaveRequests.filter((r) => isPendingStatus(r.status)).length
    : myOwnLeaveRequests.filter((r) => isPendingStatus(r.status)).length;

  const pendingRegBadgeCount = canAccessManagerApprovalQueue
    ? approvalQueueRegularizations.filter((r) => isPendingStatus(r.status)).length
    : myOwnRegularizations.filter((r) => isPendingStatus(r.status)).length;

  const visibleDocumentsCount = documents.filter((d) => {
    if (isAdmin) return true;
    if (d.employeeId === 'ALL_EMPLOYEES') return true;
    const docEmpNorm = PermissionsService.normalizeEmpId(d.employeeId);
    return (
      docEmpNorm !== '' &&
      (docEmpNorm === currentNormId || docEmpNorm === currentNormEcode)
    );
  }).length;

  const tabs = isAccountsProfile
    ? [
        ...(accountsAccess.canAccessSalarySlipGeneration
          ? [
              {
                id: 'salary-slip-generation',
                label: 'Salary Slip Generation',
                icon: <FileText className="w-3.5 h-3.5" />,
              },
            ]
          : []),
        ...(accountsAccess.canAccessStatutoryPayroll
          ? [
              {
                id: 'payroll',
                label: 'Statutory Indian CTC Payroll',
                icon: <IndianRupee className="w-3.5 h-3.5" />,
              },
            ]
          : []),
      ]
    : [
    {
      id: 'who-is-in-office',
      label: 'Who is in Office',
      icon: <Users className="w-3.5 h-3.5" />,
    },
    ...(isAdmin
      ? [
          {
            id: 'employee-monitoring',
            label: 'Employee Monitoring',
            icon: <Users className="w-3.5 h-3.5" />,
          },
        ]
      : []),
    ...(canAccessMonthlyRegister
      ? [
          {
            id: 'monthly-register',
            label: 'Monthly & Past Attendance (All Employees)',
            icon: <Calendar className="w-3.5 h-3.5" />,
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            id: 'shift-management',
            label: 'Shift Management',
            icon: <Clock className="w-3.5 h-3.5" />,
          },
        ]
      : []),
    {
      id: 'attendance',
      label: isAdmin ? 'My Attendance Punch' : 'Attendance & Virtual Punch',
      icon: <Clock className="w-3.5 h-3.5" />,
    },
    ...(canAccessTeamAttendance
      ? [
          {
            id: 'team-attendance',
            label: 'Team Attendance (Direct Reports)',
            icon: <Users className="w-3.5 h-3.5" />,
            badge: directReports.length,
          },
        ]
      : []),
    {
      id: 'leaves',
      label: 'Leave Management (EL / CSL / AL / WFH)',
      icon: <Calendar className="w-3.5 h-3.5" />,
      badge: pendingLeaveBadgeCount,
    },
    {
      id: 'events-calendar',
      label: 'Employee Events Calendar',
      icon: <Cake className="w-3.5 h-3.5" />,
    },
    {
      id: 'exit-workflow',
      label: 'Exit & Notice Period',
      icon: <LogOut className="w-3.5 h-3.5" />,
    },
    {
      id: 'regularization',
      label: 'Regularization Queue',
      icon: <FileCheck className="w-3.5 h-3.5" />,
      badge: pendingRegBadgeCount,
    },
    {
      id: 'payroll',
      label: 'Statutory Indian CTC Payroll',
      icon: <IndianRupee className="w-3.5 h-3.5" />,
    },
    ...(isAdmin
      ? [
          {
            id: 'salary-slip-generation',
            label: 'Salary Slip Generation',
            icon: <FileText className="w-3.5 h-3.5" />,
          },
        ]
      : []),
    {
      id: 'vault',
      label: 'Document Vault',
      icon: <FolderLock className="w-3.5 h-3.5" />,
      badge: visibleDocumentsCount,
    },
    ...(PermissionsService.canAccessEmployeeGpsLocations(currentEmployee)
      ? [
          {
            id: 'gps-admin',
            label: 'Office Location & Attendance GPS',
            icon: <MapPin className="w-3.5 h-3.5" />,
          },
          {
            id: 'policy-admin',
            label: 'HRMS Policy & Holidays',
            icon: <Sliders className="w-3.5 h-3.5" />,
          },
        ]
      : []),
  ];

  if (
    isAccountsProfile &&
    (!accountsAccess.isActive ||
      (!accountsAccess.canAccessSalarySlipGeneration &&
        !accountsAccess.canAccessStatutoryPayroll))
  ) {
    return (
      <Card
        title="Grattitude Accounts — Access Suspended by Admin"
        subtitle="Your account permissions are managed centrally by Corporate Super Admin."
      >
        <div className="p-6 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 space-y-1">
            <div className="font-bold text-sm">Payroll &amp; Salary Slip Access Disabled</div>
            <p>
              Corporate Super Admin has currently disabled access for the{' '}
              <strong>Grattitude Accounts</strong> profile. Please contact Admin to re-enable access.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Tabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as any)}
      />

      {/* TAB 0: WHO IS IN OFFICE (VISIBLE TO ALL EMPLOYEES; ADMIN REGISTER REMAINS ADMIN-ONLY) */}
      {activeTab === 'who-is-in-office' && (
        <div className="space-y-6">
          <WhoIsInOfficeDashboard
            employees={employees}
            attendanceRecords={attendance}
            leaveRequests={leaveRequests}
            holidays={holidays}
            policy={policy}
            hideGpsLocations={!PermissionsService.canAccessEmployeeGpsLocations(currentEmployee)}
          />
          {isAdmin && (
            <AdminMonthlyAttendanceRegister
              employees={employees}
              attendanceRecords={attendance}
              leaveRequests={leaveRequests}
              holidays={holidays}
            />
          )}
        </div>
      )}

      {/* TAB 0A: ADMIN EMPLOYEE MONITORING (STRICT ADMIN ONLY) */}
      {activeTab === 'employee-monitoring' && isAdmin && (
        <AdminEmployeeMonitoring
          currentAdmin={currentEmployee}
          employees={employees}
          attendanceRecords={attendance}
          leaveBalances={leaveBalances}
          leaveRequests={leaveRequests}
          documents={documents}
        />
      )}

      {/* TAB 0B: MONTHLY & PAST ATTENDANCE REGISTER (ADMIN, CEO & OPERATIONS HEAD) */}
      {activeTab === 'monthly-register' && canAccessMonthlyRegister && (
        <div className="space-y-5">
          <AdminMonthlyAttendanceRegister
            employees={employees}
            attendanceRecords={attendance}
            leaveRequests={leaveRequests}
            holidays={holidays}
          />
        </div>
      )}

      {/* TAB 0C: EMPLOYEE-SPECIFIC SHIFT MANAGEMENT (ADMIN CONTROL) */}
      {activeTab === 'shift-management' && isAdmin && (
        <ShiftManagementPanel
          currentAdmin={currentEmployee}
          employees={employees}
          policy={policy}
        />
      )}

      {/* TAB 0D: SALARY SLIP GENERATION (ADMIN & AUTHORIZED GRATTITUDE ACCOUNTS) */}
      {activeTab === 'salary-slip-generation' && canAccessSalarySlips && (
        <AdminSalarySlipGenerator
          currentAdmin={currentEmployee}
          employees={employees}
          salaryStructures={salaryStructures}
          accountsAccess={accountsAccess}
        />
      )}

      {/* TAB 1: ATTENDANCE & VIRTUAL PUNCH */}
      {activeTab === 'attendance' && (
        <div className="space-y-5">
          {isAdmin && (
            <WhoIsInOfficeDashboard
              employees={employees}
              attendanceRecords={attendance}
              leaveRequests={leaveRequests}
              holidays={holidays}
              policy={policy}
            />
          )}
          <PunchWidget
            currentEmployee={currentEmployee}
            todayRecord={todayRecord}
            policy={policy}
            leaveBalance={myLeaveBalance}
          />
          <DailyAttendanceDetailsTable
            records={myAttendance}
            employee={currentEmployee}
          />
          <AttendanceCalendar records={myAttendance} holidays={holidays} />

          {/* Corporate Holiday List (Visible to All Employees) */}
          <Card
            title="Corporate Holiday List — Grattitude Synergy LLP (FY 2026–27)"
            subtitle={`${holidays.filter((h) => h.type === 'General' || h.type === 'National').length} General Holiday(s) • ${holidays.filter((h) => h.type === 'Restricted' || h.type === 'Optional').length} Restricted Holiday(s) (max 4 Restricted Holidays per year)`}
          >
            {holidays.length === 0 ? (
              <EmptyState
                title="No Holidays Configured"
                description="Corporate holidays will appear here once configured by Admin."
              />
            ) : (
              <Table headers={['Sl No.', 'Date', 'Day', 'Holiday', 'Holiday Type']}>
                {holidays.map((h, idx) => {
                  const dt = new Date(`${h.date}T00:00:00`);
                  const dayLabel = Number.isNaN(dt.getTime())
                    ? '—'
                    : dt.toLocaleDateString('en-IN', { weekday: 'short' });
                  const dateLabel = Number.isNaN(dt.getTime())
                    ? h.date
                    : dt.toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      });
                  const isRestricted =
                    h.type === 'Restricted' || h.type === 'Optional';
                  return (
                    <tr key={h.id} className="hover:bg-neutral-50 text-xs">
                      <td className="px-3 py-2 font-mono text-neutral-500">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-neutral-900">
                        {dateLabel}
                      </td>
                      <td className="px-3 py-2 text-neutral-600">{dayLabel}</td>
                      <td className="px-3 py-2 font-bold text-neutral-900">
                        {h.name}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={isRestricted ? 'warning' : 'success'}>
                          {h.type}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>
        </div>
      )}

      {/* TAB 1B: MANAGER TEAM ATTENDANCE (STRICTLY DIRECT REPORTS ONLY) */}
      {activeTab === 'team-attendance' && canAccessTeamAttendance && (
        <div className="space-y-6">
          {directReports.length === 0 ? (
            <Card
              title="Team Attendance (Direct Reports)"
              subtitle="Attendance records for employees who report directly to you."
            >
              <EmptyState
                title="No Direct Reports Assigned"
                description="Once employees are assigned to you as their Reporting Manager in the Employee Directory, their daily and monthly attendance records will appear here."
              />
            </Card>
          ) : (
            <>
              <WhoIsInOfficeDashboard
                employees={directReports}
                attendanceRecords={directReportAttendance}
                leaveRequests={directReportLeaveRequests}
                holidays={holidays}
                policy={policy}
                hideGpsLocations={true}
                scopeLabel="Team"
              />
              <AdminMonthlyAttendanceRegister
                employees={directReports}
                attendanceRecords={directReportAttendance}
                leaveRequests={directReportLeaveRequests}
                holidays={holidays}
                title="Team Monthly & Past Attendance Register (Direct Reports)"
                subtitle="Inspect daily status, punch-in/out logs, and monthly attendance calendars strictly for your assigned direct reports."
              />
            </>
          )}
        </div>
      )}

      {/* TAB 2: COMPLETE LEAVE MANAGEMENT (EL, CSL, AL, WFH + ADMIN OPENING BALANCES) */}
      {activeTab === 'leaves' && (
        <LeaveManagementRestructured
          currentEmployee={currentEmployee}
          employees={employees}
          policy={policy}
          leaveBalances={leaveBalances}
          leaveRequests={leaveRequests}
          onOpenEmployeeDocuments={(category) => {
            setVaultInitialCategory(category || 'Leave Calculation Summary');
            setActiveTab('vault');
          }}
        />
      )}

      {/* TAB 2B: EMPLOYEE EVENTS CALENDAR (BIRTHDAYS, ANNIVERSARIES, DOJ) */}
      {activeTab === 'events-calendar' && (
        <EmployeeEventsCalendar
          currentEmployee={currentEmployee}
          employees={employees}
        />
      )}

      {/* TAB 2C: EMPLOYEE EXIT & NOTICE PERIOD WORKFLOW (GREYTHR STYLE) */}
      {activeTab === 'exit-workflow' && (
        <EmployeeExitWorkflow
          currentEmployee={currentEmployee}
          employees={employees}
        />
      )}

      {/* TAB 3: REGULARIZATION REQUEST FLOW */}
      {activeTab === 'regularization' && (
        <div className="space-y-5">
          {/* Before-and-After CSL Deduction Impact Notification Card */}
          {lastCslImpactBanner && (
            <div className="p-4 rounded-xl border-2 border-amber-300 bg-amber-50 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-amber-100 text-amber-800 shrink-0 mt-0.5">
                    {lastCslImpactBanner.reversalAmount > 0 ? (
                      <RotateCcw className="w-5 h-5 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="w-5 h-5 text-amber-700" />
                    )}
                  </div>
                  <div>
                    <div className="text-sm font-bold text-amber-950">
                      Late-Mark &amp; CSL Deduction Recalculated —{' '}
                      {lastCslImpactBanner.employeeName} ({lastCslImpactBanner.date})
                    </div>
                    <p className="text-xs text-amber-800 mt-0.5">
                      Approved regularization changed this employee&apos;s late-mark count.
                      {lastCslImpactBanner.reversalAmount > 0
                        ? ` +${lastCslImpactBanner.reversalAmount} CSL has been automatically reversed back into their balance.`
                        : ' Pending CSL deduction has been adjusted accordingly.'}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mt-3">
                      <div className="bg-white/90 border border-amber-200 rounded-lg px-2.5 py-2">
                        <div className="text-[10px] font-semibold uppercase text-neutral-500">
                          Prev Late Marks
                        </div>
                        <div className="text-sm font-bold font-mono text-neutral-900">
                          {lastCslImpactBanner.prevLateMarks}
                        </div>
                      </div>
                      <div className="bg-white/90 border border-amber-200 rounded-lg px-2.5 py-2">
                        <div className="text-[10px] font-semibold uppercase text-neutral-500">
                          Updated Late Marks
                        </div>
                        <div className="text-sm font-bold font-mono text-emerald-700">
                          {lastCslImpactBanner.updatedLateMarks}
                        </div>
                      </div>
                      <div className="bg-white/90 border border-amber-200 rounded-lg px-2.5 py-2">
                        <div className="text-[10px] font-semibold uppercase text-neutral-500">
                          Approved CSL (Prev → New)
                        </div>
                        <div className="text-sm font-bold font-mono text-neutral-900">
                          {lastCslImpactBanner.prevApprovedCsl} →{' '}
                          {lastCslImpactBanner.updatedApprovedCsl} d
                        </div>
                      </div>
                      <div className="bg-white/90 border border-amber-200 rounded-lg px-2.5 py-2">
                        <div className="text-[10px] font-semibold uppercase text-neutral-500">
                          Pending CSL (Prev → New)
                        </div>
                        <div className="text-sm font-bold font-mono text-neutral-900">
                          {lastCslImpactBanner.prevPendingCsl} →{' '}
                          {lastCslImpactBanner.updatedPendingCsl} d
                        </div>
                      </div>
                      <div className="bg-white/90 border border-emerald-200 rounded-lg px-2.5 py-2">
                        <div className="text-[10px] font-semibold uppercase text-neutral-500">
                          CSL Difference
                        </div>
                        <div className="text-sm font-bold font-mono text-emerald-700">
                          {lastCslImpactBanner.reversalAmount > 0
                            ? `+${lastCslImpactBanner.reversalAmount} d reversed`
                            : lastCslImpactBanner.pendingDelta === 0
                            ? '0 d change'
                            : `${lastCslImpactBanner.pendingDelta > 0 ? '+' : ''}${lastCslImpactBanner.pendingDelta} d pending`}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLastCslImpactBanner(null)}
                  className="p-1 rounded-md text-amber-700 hover:bg-amber-100"
                  aria-label="Dismiss notification"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Manager & Admin Regularization Approval Queue (Strictly visible ONLY to Reporting Manager & Admin) */}
          {canAccessManagerApprovalQueue && (
            <Card
              title={
                isAdmin
                  ? 'Organization Regularization Approval Queue (Admin View)'
                  : 'Direct Reports Regularization Approval Queue (Manager View)'
              }
              subtitle="Strictly restricted: Only attendance regularization requests from your direct reports (or all employees for Admin) are visible here."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => setRegModalOpen(true)}
                >
                  Request Punch Regularization
                </Button>
              }
            >
              {approvalQueueRegularizations.length === 0 ? (
                <EmptyState
                  title="No Direct-Report Regularization Requests Pending"
                  description="Missed-punch correction requests submitted by employees reporting to you will appear here."
                />
              ) : (
                <Table
                  headers={[
                    'Employee',
                    'Target Date',
                    'Requested In / Out',
                    'Reason',
                    'Status',
                    'Manager / Admin Approval',
                  ]}
                >
                  {approvalQueueRegularizations.map((reg) => (
                    <tr key={reg.id} className="hover:bg-neutral-50">
                      <td className="px-4 py-3 text-xs font-bold">
                        {reg.employeeName}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono">{reg.date}</td>
                      <td className="px-4 py-3 text-xs font-mono">
                        {reg.requestedPunchIn} – {reg.requestedPunchOut}
                      </td>
                      <td className="px-4 py-3 text-xs text-neutral-600">
                        {reg.reason}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            reg.status === 'Approved'
                              ? 'success'
                              : reg.status === 'Rejected'
                              ? 'danger'
                              : 'warning'
                          }
                        >
                          {reg.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {reg.status === 'Pending' ? (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="success"
                              onClick={() =>
                                handleReviewRegularization(reg, 'Approved')
                              }
                            >
                              Approve
                            </Button>
                            <Button
                              size="xs"
                              variant="danger"
                              onClick={() =>
                                handleReviewRegularization(reg, 'Rejected')
                              }
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-neutral-400">
                            Reviewed by {reg.reviewedBy || 'Manager'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          )}

          {/* Personal Regularization Requests Submitted by Current Employee */}
          <Card
            title="My Submitted Regularization Requests"
            subtitle="Your personal punch correction requests sent to your Reporting Manager and Admin."
            action={
              !canAccessManagerApprovalQueue ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => setRegModalOpen(true)}
                >
                  Request Punch Regularization
                </Button>
              ) : undefined
            }
          >
            {myOwnRegularizations.length === 0 ? (
              <EmptyState
                title="You Have Not Submitted Any Regularization Requests"
                description="Submit a missed-punch correction request to send it to your Reporting Manager and Admin for approval."
              />
            ) : (
              <Table
                headers={[
                  'Target Date',
                  'Requested In / Out',
                  'Reason',
                  'Status',
                  'Review Details',
                ]}
              >
                {myOwnRegularizations.map((reg) => (
                  <tr key={reg.id} className="hover:bg-neutral-50">
                    <td className="px-4 py-3 text-xs font-mono">{reg.date}</td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {reg.requestedPunchIn} – {reg.requestedPunchOut}
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-600">
                      {reg.reason}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          reg.status === 'Approved'
                            ? 'success'
                            : reg.status === 'Rejected'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {reg.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-500">
                      {reg.status === 'Pending'
                        ? 'Pending Manager / Admin Approval'
                        : `Reviewed by ${reg.reviewedBy || 'Manager'}`}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          {/* Manager & Admin CSL Deduction Approval Queue */}
          {canAccessManagerApprovalQueue && (() => {
            const scopedEmployees = isAdmin ? employees : directReports;
            const cslRows = scopedEmployees
              .map((emp) => {
                const empIdNorm = PermissionsService.normalizeEmpId(emp.id);
                const empEcNorm = PermissionsService.normalizeEmpId(emp.ecode);
                const bal = leaveBalances.find((b) => {
                  const bNorm = PermissionsService.normalizeEmpId(
                    b.employeeId || b.id
                  );
                  return (
                    bNorm !== '' &&
                    (bNorm === empIdNorm || bNorm === empEcNorm)
                  );
                });
                const lateMarks = bal?.lateMarksCount || 0;
                const calculated = PolicyEngine.calculateLateLeaveDeduction(
                  lateMarks,
                  policy
                );
                const approved = Math.max(
                  0,
                  bal?.cslApprovedDeductions ?? bal?.lateLeaveDeducted ?? 0
                );
                const pending = Math.max(
                  0,
                  Math.round(
                    (bal?.cslPendingDeduction ??
                      Math.max(0, calculated - approved)) *
                      100
                  ) / 100
                );
                const available = bal?.balances?.CSL ?? bal?.cslAvailable ?? 0;
                return { emp, lateMarks, calculated, approved, pending, available };
              })
              .filter((r) => r.lateMarks > 0 || r.pending > 0 || r.approved > 0)
              .sort((a, b) => b.pending - a.pending || b.lateMarks - a.lateMarks);

            return (
              <Card
                title={
                  isAdmin
                    ? 'CSL Late-Mark Deduction Approval Queue (Admin View)'
                    : 'Team CSL Late-Mark Deduction Approvals (Manager View)'
                }
                subtitle="CSL is never deducted automatically. Review accumulated late marks (3 late marks = 0.5 CSL) and approve pending deductions to deduct from the employee's balance."
              >
                {cslRows.length === 0 ? (
                  <EmptyState
                    title="No Late-Mark CSL Deductions"
                    description="Employees with recorded late marks or pending CSL deductions will appear here for approval."
                  />
                ) : (
                  <Table
                    headers={[
                      'Employee',
                      'Late Marks',
                      'Calculated CSL',
                      'Pending Approval',
                      'Approved & Deducted',
                      'Available CSL',
                      'Action',
                    ]}
                  >
                    {cslRows.map((row) => (
                      <tr key={row.emp.id} className="hover:bg-neutral-50">
                        <td className="px-4 py-3 text-xs">
                          <div className="font-bold text-neutral-900">
                            {row.emp.name}
                          </div>
                          <div className="text-[11px] font-mono text-neutral-500">
                            {row.emp.ecode}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-mono font-bold text-neutral-800">
                          {row.lateMarks}
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-neutral-700">
                          {row.calculated} d
                        </td>
                        <td className="px-4 py-3">
                          {row.pending > 0 ? (
                            <Badge variant="warning">
                              {row.pending} d pending
                            </Badge>
                          ) : (
                            <span className="text-xs font-mono text-neutral-400">
                              0 d
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-rose-700 font-semibold">
                          -{row.approved} d
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-emerald-700 font-semibold">
                          {row.available} d
                        </td>
                        <td className="px-4 py-3">
                          {row.pending > 0 ? (
                            <Button
                              size="xs"
                              variant="danger"
                              icon={<ShieldCheck className="w-3.5 h-3.5" />}
                              disabled={approvingCslEmpId === row.emp.id}
                              onClick={() => handleApproveCslDeduction(row.emp)}
                            >
                              {approvingCslEmpId === row.emp.id
                                ? 'Approving...'
                                : `Approve Deduction (-${row.pending} CSL)`}
                            </Button>
                          ) : (
                            <Badge variant="success">Up to Date</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Card>
            );
          })()}

          {/* Admin-Only Employee-wise CSL & Late-Mark Audit Log */}
          {isAdmin && (() => {
            const filteredLogs =
              cslAuditEmpFilter === 'ALL'
                ? cslAuditLogs
                : cslAuditLogs.filter(
                    (log) =>
                      PermissionsService.normalizeEmpId(log.employeeId) ===
                        PermissionsService.normalizeEmpId(cslAuditEmpFilter) ||
                      PermissionsService.normalizeEmpId(log.employeeEcode) ===
                        PermissionsService.normalizeEmpId(cslAuditEmpFilter)
                  );
            const sortedEmps = [...employees].sort((a, b) =>
              a.name.localeCompare(b.name)
            );
            return (
              <Card
                title="Employee-wise CSL & Late-Mark Audit Log (Admin Only)"
                subtitle="Complete immutable history of late marks, calculated/pending CSL deductions, approvals, regularization recalculations, and reversals."
                action={
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-neutral-400" />
                    <select
                      value={cslAuditEmpFilter}
                      onChange={(e) => setCslAuditEmpFilter(e.target.value)}
                      className="text-xs border border-neutral-300 rounded-lg px-2.5 py-1.5 bg-white text-neutral-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="ALL">All Employees</option>
                      {sortedEmps.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name} ({e.ecode})
                        </option>
                      ))}
                    </select>
                  </div>
                }
              >
                {filteredLogs.length === 0 ? (
                  <EmptyState
                    title="No CSL Audit Entries Found"
                    description="Late-mark recordings, CSL deduction approvals, and regularization adjustments will be logged here."
                  />
                ) : (
                  <Table
                    headers={[
                      'Date',
                      'Employee',
                      'Event',
                      'Late Marks',
                      'Calculated',
                      'Approved CSL',
                      'Pending CSL',
                      'Delta / Status',
                      'Approver & Date',
                      'Regularisation & Details',
                    ]}
                  >
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-neutral-50 align-top">
                        <td className="px-3 py-2.5 text-xs font-mono whitespace-nowrap">
                          <div>{log.eventDate}</div>
                          <div className="text-[10px] text-neutral-400">
                            {new Date(log.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                          <div className="font-bold text-neutral-900">
                            {log.employeeName}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-500">
                            {log.employeeEcode || log.employeeId}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] whitespace-nowrap font-semibold text-neutral-700">
                          {log.eventType.replace(/_/g, ' ')}
                        </td>
                        <td className="px-3 py-2.5 text-xs font-mono whitespace-nowrap">
                          {log.previousLateMarks} → {log.updatedLateMarks}
                        </td>
                        <td className="px-3 py-2.5 text-xs font-mono whitespace-nowrap">
                          {log.calculatedCsl} d
                        </td>
                        <td className="px-3 py-2.5 text-xs font-mono whitespace-nowrap">
                          {log.previousApprovedCsl} → {log.updatedApprovedCsl} d
                        </td>
                        <td className="px-3 py-2.5 text-xs font-mono whitespace-nowrap">
                          {log.previousPendingCsl} → {log.updatedPendingCsl} d
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <Badge
                            variant={
                              log.approvalStatus === 'Approved'
                                ? 'danger'
                                : log.approvalStatus === 'Reversed'
                                ? 'success'
                                : log.approvalStatus === 'Adjusted'
                                ? 'info'
                                : 'warning'
                            }
                          >
                            {log.approvalStatus}
                            {log.cslDelta !== 0
                              ? ` (${log.cslDelta > 0 ? `-${log.cslDelta}` : `+${Math.abs(log.cslDelta)}`} d)`
                              : ''}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-neutral-600 whitespace-nowrap">
                          {log.approverName ? (
                            <div>
                              <div className="font-semibold">
                                {log.approverName}
                              </div>
                              {log.approvedAt && (
                                <div className="text-[10px] text-neutral-400">
                                  {new Date(log.approvedAt).toLocaleDateString()}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-neutral-600 max-w-xs">
                          <div>{log.details}</div>
                          {log.regularizationDate && (
                            <div className="text-[10px] font-semibold text-sky-700 mt-0.5">
                              Reg: {log.regularizationDate} (
                              {log.regularizationStatus || 'Approved'})
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Card>
            );
          })()}
        </div>
      )}

      {/* TAB 4: STATUTORY INDIAN CTC PAYROLL ENGINE */}
      {activeTab === 'payroll' && (
        <div className="space-y-5">
          {isMyCompensationLocked && !isAdmin ? (
            <Card title="Compensation Access Restricted">
              <div className="p-6 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
                <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-bold text-amber-900">
                    Compensation Lock Active
                  </h4>
                  <p className="text-xs text-amber-800 mt-1">
                    {lockConfig?.lockMessage}
                  </p>
                </div>
              </div>
            </Card>
          ) : (
            <>
              {canManagePayroll && (
                <Card
                  title="Bulk Statutory Indian CTC Payroll Generator (Admin / CEO / Grattitude Accounts)"
                  subtitle="Basic (50% Gross), HRA (40% Gross), Special Allowance (10%), No PF — Profession Tax (PT: ₹200/mo, ₹300 in Feb), New Regime TDS (u/s 115BAC + 4% Cess), and LWP deductions."
                  action={
                    <div className="flex items-center gap-2">
                      <input
                        type="month"
                        value={payrollMonth}
                        onChange={(e) => setPayrollMonth(e.target.value)}
                        className="px-3 py-1.5 text-xs font-mono border border-neutral-300 rounded-lg"
                      />
                      {canRunBulkPayroll && (
                        <Button
                          variant="primary"
                          size="sm"
                          icon={<Zap className="w-4 h-4" />}
                          onClick={handleBulkGeneratePayroll}
                        >
                          Run Bulk Payroll ({payrollMonth})
                        </Button>
                      )}
                    </div>
                  }
                >
                  <Table
                    headers={[
                      'Employee',
                      'Annual CTC',
                      'Monthly Gross',
                      'Basic (50%)',
                      'HRA (40%)',
                      'Special Allowance (10%)',
                      'Less: PT',
                      'Monthly Net (Pre-TDS)',
                      'Configure CTC',
                    ]}
                  >
                    {employees
                      .filter((emp) => emp.id !== 'ACC-001')
                      .map((emp) => {
                      const struct = salaryStructures.find(
                        (s) => s.employeeId === emp.id
                      );
                      const annualCtc =
                        struct?.annualCtc ??
                        (emp.level >= 4
                          ? 2400000
                          : emp.level === 0
                          ? 360000
                          : 1200000);
                      const calc = PolicyEngine.calculateIndianCtcStructure(
                        annualCtc,
                        payrollMonth,
                        emp.isAssociate
                      );
                      return (
                        <tr key={emp.id}>
                          <td className="px-4 py-2.5 text-xs font-bold">
                            {emp.name} ({emp.ecode})
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono font-bold">
                            ₹{calc.annualCtc.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono">
                            ₹{calc.monthlyGross.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono">
                            ₹{calc.basic.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono">
                            ₹{calc.hra.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono">
                            ₹{calc.specialAllowance.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono text-rose-700">
                            ₹{calc.professionalTax.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5 text-xs font-mono font-bold text-emerald-700">
                            ₹{(calc.monthlyGross - calc.professionalTax).toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-2.5">
                            {canRunBulkPayroll ? (
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => {
                                  setCtcModalEmp(emp);
                                  setAnnualCtcInput(calc.annualCtc);
                                }}
                              >
                                Edit CTC
                              </Button>
                            ) : (
                              <span className="text-[11px] text-neutral-400">View Only</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </Table>
                </Card>
              )}

              {/* Payslips Table */}
              <Card
                title="Generated Monthly Payslips (showup_payslips)"
                subtitle="View and print itemized statutory Indian payslips with net pay in words."
              >
                {payslips.filter(
                  (p) => canManagePayroll || p.employeeId === currentEmployee.id
                ).length === 0 ? (
                  <EmptyState
                    title="No Payslips Generated Yet"
                    description="Run the Bulk Payroll Generator above to issue monthly statutory payslips."
                  />
                ) : (
                  <Table
                    headers={[
                      'Month',
                      'Employee',
                      'Paid Days',
                      'Gross Earnings',
                      'Total Deductions (PT+TDS+LWP)',
                      'Net Pay (₹)',
                      'Printable Payslip',
                    ]}
                  >
                    {payslips
                      .filter(
                        (p) =>
                          canManagePayroll ||
                          p.employeeId === currentEmployee.id
                      )
                      .map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3 text-xs font-mono font-bold">
                            {p.month}
                          </td>
                          <td className="px-4 py-3 text-xs font-bold">
                            {p.employeeName} ({p.employeeEcode})
                          </td>
                          <td className="px-4 py-3 text-xs font-mono">
                            {p.paidDays} / 30
                          </td>
                          <td className="px-4 py-3 text-xs font-mono">
                            ₹{p.grossEarnings.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-3 text-xs font-mono text-rose-700">
                            -₹{p.totalDeductions.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-3 text-xs font-mono font-extrabold text-emerald-700">
                            ₹{p.netPay.toLocaleString('en-IN')}
                          </td>
                          <td className="px-4 py-3">
                            <Button
                              size="xs"
                              variant="primary"
                              icon={<Printer className="w-3 h-3" />}
                              onClick={() => setViewingPayslip(p)}
                            >
                              View Payslip
                            </Button>
                          </td>
                        </tr>
                      ))}
                  </Table>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* TAB 5: DOCUMENT VAULT (EMPLOYEE DOCUMENTS) */}
      {activeTab === 'vault' && (
        <DocumentVaultView
          currentEmployee={currentEmployee}
          documents={documents}
          employees={employees}
          initialCategoryFilter={vaultInitialCategory}
        />
      )}

      {/* TAB 6: ADMIN GPS LOCATION TRACKER & GOOGLE MAPS (STRICTLY ADMIN ONLY) */}
      {activeTab === 'gps-admin' &&
        PermissionsService.canAccessEmployeeGpsLocations(currentEmployee) && (
          <AdminGpsDashboard
            currentEmployee={currentEmployee}
            attendanceRecords={attendance}
            employees={employees}
          />
        )}

      {/* TAB 7: HRMS POLICY OVERRIDES & HOLIDAYS (ADMIN) */}
      {activeTab === 'policy-admin' && isAdmin && (
        <div className="space-y-6">
          <Card
            title="HRMS Policy Engine Configuration (showup_policy)"
            subtitle="Configure shift timings, grace cutoff, late-mark rule, and half-day thresholds."
          >
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Shift Start (HH:mm)
                </label>
                <input
                  type="text"
                  value={policy.shiftStart}
                  onChange={(e) =>
                    setPolicy({ ...policy, shiftStart: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Shift End (HH:mm)
                </label>
                <input
                  type="text"
                  value={policy.shiftEnd}
                  onChange={(e) =>
                    setPolicy({ ...policy, shiftEnd: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Mandatory Hours / Day
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  step={0.5}
                  value={policy.standardHours ?? 8}
                  onChange={(e) => {
                    const hrs = Math.max(1, Number(e.target.value));
                    setPolicy({
                      ...policy,
                      standardHours: hrs,
                      fullDayMinHours: hrs,
                    });
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Grace Period Cutoff (HH:mm)
                </label>
                <input
                  type="text"
                  value={policy.graceCutoff}
                  onChange={(e) =>
                    setPolicy({ ...policy, graceCutoff: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Late Marks per Deduction
                </label>
                <input
                  type="number"
                  min={1}
                  value={policy.lateMarksPerDeduction}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      lateMarksPerDeduction: Math.max(1, Number(e.target.value)),
                    })
                  }
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                />
              </div>
            </div>
          </Card>

          {/* LEAVE QUOTAS & RULES SECTION */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <Umbrella className="w-4 h-4 text-neutral-700" />
              <h3 className="text-sm font-extrabold tracking-wide text-neutral-900 uppercase">
                LEAVE QUOTAS &amp; RULES
              </h3>
            </div>

            <div className="bg-white border border-neutral-200 rounded-2xl p-6 shadow-xs space-y-6">
              {/* Row 1: CL, SL, EL, EL Advance Notice */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Casual Leave (CL) / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.clQuotaPerYear ?? 0}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        clQuotaPerYear: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    {policy.clQuotaPerYear ?? 0} CL corporate policy
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Sick Leave (SL) / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.slQuotaPerYear ?? 12}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        slQuotaPerYear: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400 leading-relaxed">
                    {policy.slQuotaPerYear ?? 12} days / year. Can be applied
                    during or post-leave
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Earned Leave (EL) / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.elQuotaPerYear ?? 12}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        elQuotaPerYear: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    {policy.elQuotaPerYear ?? 12} days / year (
                    {((policy.elQuotaPerYear ?? 12) / 12).toFixed(1)} day / month)
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    EL Advance Notice (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.elAdvanceNoticeDays ?? 5}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        elAdvanceNoticeDays: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    Apply min {policy.elAdvanceNoticeDays ?? 5} days in advance
                  </p>
                </div>
              </div>

              {/* Row 2: Optional Holidays, WFH Remote Days, Comp Off Apply Window, Comp Off Validity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Optional Holidays / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.optionalHolidaysPerYear ?? 4}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        optionalHolidaysPerYear: Math.max(
                          0,
                          Number(e.target.value)
                        ),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    Elective festival days
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    WFH Remote Days / Month
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.wfhRemoteDaysPerMonth ?? 4}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        wfhRemoteDaysPerMonth: Math.max(
                          0,
                          Number(e.target.value)
                        ),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    Monthly remote cap
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Comp Off Apply Window (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.compOffApplyWindowDays ?? 2}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        compOffApplyWindowDays: Math.max(
                          0,
                          Number(e.target.value)
                        ),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    Apply within {policy.compOffApplyWindowDays ?? 2} working days
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Comp Off Validity (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.compOffValidityDays ?? 30}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        compOffValidityDays: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    Use within {policy.compOffValidityDays ?? 30} days
                  </p>
                </div>
              </div>

              {/* Row 3: Statutory Quotas for Remaining Leave Sections (Maternity, Paternity, Comp Off, LWP) */}
              <div className="pt-4 border-t border-neutral-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Maternity Leave / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.maternityQuotaDays ?? 180}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        maternityQuotaDays: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    {policy.maternityQuotaDays ?? 180} days statutory maternity
                    quota
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Paternity Leave / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.paternityQuotaDays ?? 15}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        paternityQuotaDays: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    {policy.paternityQuotaDays ?? 15} days statutory paternity
                    quota
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    Comp Off Quota / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.compOffQuotaDays ?? 2}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        compOffQuotaDays: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    {policy.compOffQuotaDays ?? 2} days annual Comp Off balance
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-2">
                    LWP (Leave Without Pay) Cap / Year
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={policy.lwpQuotaDays ?? 90}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        lwpQuotaDays: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold text-neutral-900 border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                  <p className="mt-2 text-xs text-neutral-400">
                    {policy.lwpQuotaDays ?? 90} days unpaid leave cap
                  </p>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    const updatedPolicy: ShowupPolicyConfig = {
                      ...policy,
                      updatedAt: new Date().toISOString(),
                    };
                    await FirestoreEngine.setDocument(
                      'showup_policy',
                      'default_policy',
                      updatedPolicy
                    );

                    // Synchronize showup_leave_balances across all employees with updated quotas
                    for (const emp of employees) {
                      const empBal = leaveBalances.find(
                        (b) => b.employeeId === emp.id
                      );
                      const updatedBalances = {} as Record<LeaveType, number>;
                      for (const lt of STATUTORY_LEAVE_TYPES) {
                        updatedBalances[lt] = getEmployeeLeaveBalance(
                          emp.id,
                          lt,
                          updatedPolicy
                        );
                      }
                      await FirestoreEngine.setDocument(
                        'showup_leave_balances',
                        emp.id,
                        {
                          id: emp.id,
                          employeeId: emp.id,
                          balances: updatedBalances,
                          lateMarksCount: empBal?.lateMarksCount || 0,
                          lateLeaveDeducted: empBal?.lateLeaveDeducted || 0,
                          updatedAt: new Date().toISOString(),
                        }
                      );
                    }

                    showToast(
                      'success',
                      'HRMS Policy & Leave Quotas Saved',
                      'Updated shift timings and statutory leave quotas across all employees.'
                    );
                  }}
                >
                  Save HRMS Policy &amp; Leave Quotas
                </Button>
              </div>
            </div>
          </div>

          <Card
            title="Corporate Holidays Calendar (showup_holidays)"
            subtitle="Add statutory holidays that automatically render on the Monthly Attendance Calendar."
          >
            <div className="flex flex-wrap items-end gap-3 mb-4">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Holiday Date
                </label>
                <input
                  type="date"
                  value={holidayDate}
                  onChange={(e) => setHolidayDate(e.target.value)}
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Holiday Name
                </label>
                <input
                  type="text"
                  value={holidayName}
                  onChange={(e) => setHolidayName(e.target.value)}
                  placeholder="e.g. Republic Day / Diwali"
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Holiday Type
                </label>
                <select
                  value={holidayType}
                  onChange={(e) =>
                    setHolidayType(e.target.value as 'General' | 'Restricted')
                  }
                  className="px-3 py-2 text-xs font-semibold border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="General">General</option>
                  <option value="Restricted">Restricted</option>
                </select>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={async () => {
                  if (!holidayDate || !holidayName.trim()) return;
                  const h: ShowupHoliday = {
                    id: `hol_${holidayDate}`,
                    date: holidayDate,
                    name: holidayName.trim(),
                    type: holidayType,
                  };
                  await FirestoreEngine.setDocument(
                    'showup_holidays',
                    h.id,
                    h
                  );
                  setHolidayDate('');
                  setHolidayName('');
                  showToast('success', 'Holiday Added', `${h.name} (${h.type})`);
                }}
              >
                Add Holiday
              </Button>
            </div>

            {holidays.length > 0 && (
              <Table headers={['Sl No.', 'Date', 'Holiday Name', 'Holiday Type', 'Action']}>
                {holidays.map((h, idx) => (
                  <tr key={h.id} className="hover:bg-neutral-50">
                    <td className="px-3 py-2 text-xs font-mono text-neutral-500">
                      {idx + 1}
                    </td>
                    <td className="px-3 py-2 text-xs font-mono">{h.date}</td>
                    <td className="px-3 py-2 text-xs font-bold">{h.name}</td>
                    <td className="px-3 py-2">
                      <Badge
                        variant={
                          h.type === 'Restricted' || h.type === 'Optional'
                            ? 'warning'
                            : 'success'
                        }
                      >
                        {h.type}
                      </Badge>
                    </td>
                    <td className="px-3 py-2">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={async () => {
                          await FirestoreEngine.deleteDocument(
                            'showup_holidays',
                            h.id
                          );
                          showToast('info', 'Holiday Removed', h.name);
                        }}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}

      {/* MODAL: Apply for Leave */}
      <Modal
        isOpen={leaveModalOpen}
        onClose={() => setLeaveModalOpen(false)}
        size="md"
        title="Apply for Statutory Leave"
        subtitle={`Earned Leave (EL) enforces a mandatory ${policy.elAdvanceNoticeDays}-day advance notice policy.`}
      >
        <form onSubmit={handleApplyLeave} className="space-y-4">
          {leaveError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium">
              {leaveError}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Leave Type (8 Statutory Categories) *
            </label>
            <select
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
            >
              {STATUTORY_LEAVE_TYPES.map((lt) => {
                const avail = getEmployeeLeaveBalance(currentEmployee.id, lt);
                return (
                  <option key={lt} value={lt}>
                    {lt} ({avail} day{avail === 1 ? '' : 's'} available)
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Start Date *
              </label>
              <input
                type="date"
                required
                value={leaveStart}
                onChange={(e) => setLeaveStart(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                End Date *
              </label>
              <input
                type="date"
                required
                value={leaveEnd}
                onChange={(e) => setLeaveEnd(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Reason for Leave *
            </label>
            <textarea
              rows={2}
              required
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLeaveModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Submit Leave Application
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Request Regularization */}
      <Modal
        isOpen={regModalOpen}
        onClose={() => setRegModalOpen(false)}
        size="md"
        title="Request Attendance Punch Regularization"
      >
        <form onSubmit={handleSubmitRegularization} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Date *
            </label>
            <input
              type="date"
              required
              value={regDate}
              onChange={(e) => setRegDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Requested Punch In (HH:mm)
              </label>
              <input
                type="time"
                required
                value={regPunchIn}
                onChange={(e) => setRegPunchIn(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Requested Punch Out (HH:mm)
              </label>
              <input
                type="time"
                required
                value={regPunchOut}
                onChange={(e) => setRegPunchOut(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Reason (Missed Punch / Technical Glitch) *
            </label>
            <textarea
              rows={2}
              required
              value={regReason}
              onChange={(e) => setRegReason(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRegModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Submit Regularization
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Configure Employee CTC */}
      <Modal
        isOpen={Boolean(ctcModalEmp)}
        onClose={() => setCtcModalEmp(null)}
        size="md"
        title={
          ctcModalEmp
            ? `Configure Statutory Indian CTC — ${ctcModalEmp.name}`
            : 'Configure CTC'
        }
      >
        {ctcModalEmp && (
          <form onSubmit={handleSaveSalaryStructure} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Annual CTC (in ₹ INR) *
              </label>
              <input
                type="number"
                required
                min={180000}
                step={10000}
                value={annualCtcInput}
                onChange={(e) => setAnnualCtcInput(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono font-bold border border-neutral-300 rounded-lg"
              />
            </div>

            {(() => {
              const preview = PolicyEngine.calculateIndianCtcStructure(
                annualCtcInput,
                payrollMonth,
                ctcModalEmp.isAssociate
              );
              return (
                <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs space-y-1.5 font-mono">
                  <div className="flex justify-between font-bold text-neutral-900">
                    <span>Monthly Gross:</span>
                    <span>₹{preview.monthlyGross.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Basic (50% of Gross):</span>
                    <span>₹{preview.basic.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>HRA (40% of Gross):</span>
                    <span>₹{preview.hra.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Special Allowance (10%):</span>
                    <span>
                      ₹{preview.specialAllowance.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex justify-between text-rose-700 pt-1 border-t border-neutral-200">
                    <span>Professional Tax (PT — ₹200 / ₹300 Feb):</span>
                    <span>₹{preview.professionalTax}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>Estimated Monthly TDS (New Regime + 4% Cess):</span>
                    <span>₹{preview.tdsMonthly.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-700 pt-1 border-t border-neutral-200">
                    <span>Net Monthly (After PT &amp; TDS):</span>
                    <span>
                      ₹
                      {Math.max(
                        0,
                        preview.monthlyGross -
                          preview.professionalTax -
                          preview.tdsMonthly
                      ).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCtcModalEmp(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary">
                Save CTC Structure
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: Printable Payslip Viewer */}
      <Modal
        isOpen={Boolean(viewingPayslip)}
        onClose={() => setViewingPayslip(null)}
        size="xl"
        title="Statutory Indian Monthly Payslip Statement"
        subtitle={
          viewingPayslip
            ? `${viewingPayslip.employeeName} (${viewingPayslip.employeeEcode}) • Month: ${viewingPayslip.month}`
            : ''
        }
        footer={
          <div className="flex items-center gap-2 no-print">
            <Button variant="outline" onClick={() => setViewingPayslip(null)}>
              Close
            </Button>
            <Button
              variant="primary"
              icon={<Printer className="w-4 h-4" />}
              onClick={() => window.print()}
            >
              Print / Download PDF
            </Button>
          </div>
        }
      >
        {viewingPayslip && (
          <div className="space-y-5">
            <div className="p-4 bg-neutral-50 border border-neutral-200 text-neutral-900 rounded-xl flex items-center justify-between">
              <div>
                <div className="text-xs font-bold uppercase text-sky-700">
                  Grattitude Synergy LLP — Statutory Payroll
                </div>
                <div className="text-base font-extrabold mt-0.5 text-neutral-900">
                  {viewingPayslip.employeeName} ({viewingPayslip.employeeEcode})
                </div>
                <div className="text-xs text-neutral-600">
                  {viewingPayslip.designation} • {viewingPayslip.department}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-neutral-600">
                  Pay Period: {viewingPayslip.month}
                </div>
                <div className="text-xs text-emerald-700 font-mono font-bold mt-0.5">
                  Paid Days: {viewingPayslip.paidDays} / 30
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Earnings */}
              <div className="p-4 border border-neutral-200 rounded-xl space-y-2 text-xs">
                <div className="font-bold uppercase text-emerald-800 border-b border-neutral-200 pb-1.5">
                  Earnings (₹ INR)
                </div>
                <div className="flex justify-between">
                  <span>Basic Salary (50% Gross)</span>
                  <span className="font-mono font-bold">
                    ₹{viewingPayslip.basic.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>House Rent Allowance (40% Gross)</span>
                  <span className="font-mono font-bold">
                    ₹{viewingPayslip.hra.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Special Allowance (10% Balancing)</span>
                  <span className="font-mono font-bold">
                    ₹{viewingPayslip.specialAllowance.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-neutral-200 font-bold text-neutral-900">
                  <span>Total Gross Earnings</span>
                  <span className="font-mono">
                    ₹{viewingPayslip.grossEarnings.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Deductions */}
              <div className="p-4 border border-neutral-200 rounded-xl space-y-2 text-xs">
                <div className="font-bold uppercase text-rose-800 border-b border-neutral-200 pb-1.5">
                  Statutory & Leave Deductions (₹ INR)
                </div>
                <div className="flex justify-between">
                  <span>Professional Tax (PT)</span>
                  <span className="font-mono font-bold">
                    ₹{viewingPayslip.professionalTax.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>TDS (Income Tax Deducted at Source)</span>
                  <span className="font-mono font-bold">
                    ₹{viewingPayslip.tds.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>
                    LWP & Late-Mark Leave Deduction (
                    {viewingPayslip.lwpDays + viewingPayslip.lateDeductionDays}d)
                  </span>
                  <span className="font-mono font-bold">
                    ₹{viewingPayslip.lwpDeduction.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-neutral-200 font-bold text-rose-700">
                  <span>Total Deductions</span>
                  <span className="font-mono">
                    ₹{viewingPayslip.totalDeductions.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            {/* Net Pay & Words */}
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-emerald-900">
                  Net Take-Home Pay:
                </div>
                <div className="text-xs italic text-emerald-800 mt-0.5">
                  {viewingPayslip.netPayInWords}
                </div>
              </div>
              <div className="text-2xl font-mono font-extrabold text-emerald-800">
                ₹{viewingPayslip.netPay.toLocaleString('en-IN')}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
