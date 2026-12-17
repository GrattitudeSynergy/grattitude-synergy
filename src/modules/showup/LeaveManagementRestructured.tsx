import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar,
  FileText,
  Plus,
  HeartPulse,
  Briefcase,
  Home,
  Sliders,
  Upload,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  FileSpreadsheet,
  History,
  ShieldCheck,
  Users,
  Eye,
  Download,
  RotateCcw,
} from 'lucide-react';
import {
  Card,
  Button,
  Badge,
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
  SEED_ADDITIONAL_LEAVE_TYPES,
  FINALIZED_EMPLOYEE_LEAVE_BALANCES_2026_12,
} from '../../core/seedData';
import { PolicyEngine } from './policyEngine';
import type {
  Employee,
  ShowupPolicyConfig,
  ShowupLeaveBalance,
  ShowupLeaveRequest,
  ShowupWfhRequest,
  AdditionalLeaveTypeConfig,
  OpeningLeaveBalanceRecord,
  LeaveTransactionEntry,
  LeaveCategorySection,
} from '../../core/types';

interface LeaveManagementRestructuredProps {
  currentEmployee: Employee;
  employees: Employee[];
  policy: ShowupPolicyConfig;
  leaveBalances: ShowupLeaveBalance[];
  leaveRequests: ShowupLeaveRequest[];
  onOpenEmployeeDocuments?: (category?: string) => void;
}

export const LeaveManagementRestructured: React.FC<
  LeaveManagementRestructuredProps
> = ({
  currentEmployee,
  employees,
  policy,
  leaveBalances,
  leaveRequests,
  onOpenEmployeeDocuments,
}) => {
  const { showToast } = useToast();

  // 4 Main Required Sections + Unified Manager Team Approvals + Admin Opening Balances
  const [activeSection, setActiveSection] = useState<
    'EL' | 'CSL' | 'AL' | 'WFH' | 'TEAM_APPROVALS' | 'ADMIN_OPENING'
  >('EL');
  const [teamApprovalStatusFilter, setTeamApprovalStatusFilter] = useState<
    'Pending' | 'ALL' | 'Approved' | 'Rejected'
  >('Pending');

  const [alTypes, setAlTypes] = useState<AdditionalLeaveTypeConfig[]>(
    SEED_ADDITIONAL_LEAVE_TYPES
  );
  const [wfhRequests, setWfhRequests] = useState<ShowupWfhRequest[]>([]);
  const [openingBalances, setOpeningBalances] = useState<
    OpeningLeaveBalanceRecord[]
  >([]);

  // Leave Application Modal State (EL, CSL, AL)
  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [applySection, setApplySection] = useState<'EL' | 'CSL' | 'AL'>('EL');
  const [selectedAlType, setSelectedAlType] = useState<string>('Additional Leaves');
  const [leaveStart, setLeaveStart] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [leaveEnd, setLeaveEnd] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [isHalfDayLeave, setIsHalfDayLeave] = useState(false);
  const [leaveReason, setLeaveReason] = useState('');
  const [alProofFile, setAlProofFile] = useState<File | null>(null);
  const [alProofDataUrl, setAlProofDataUrl] = useState<string>('');
  const [previewLeaveProof, setPreviewLeaveProof] =
    useState<ShowupLeaveRequest | null>(null);
  const [leaveError, setLeaveError] = useState('');

  // WFH Application Form State (Section 4)
  const [wfhModalOpen, setWfhModalOpen] = useState(false);
  const [wfhStart, setWfhStart] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [wfhEnd, setWfhEnd] = useState(new Date().toISOString().slice(0, 10));
  const [wfhIsHalfDay, setWfhIsHalfDay] = useState(false);
  const [wfhReason, setWfhReason] = useState('');
  const [wfhApprovalFile, setWfhApprovalFile] = useState<File | null>(null);
  const [wfhApprovalDataUrl, setWfhApprovalDataUrl] = useState<string>('');
  const [wfhError, setWfhError] = useState('');
  const [previewWfhApproval, setPreviewWfhApproval] =
    useState<ShowupWfhRequest | null>(null);

  // Admin AL Configurator Modal
  const [alConfigModalOpen, setAlConfigModalOpen] = useState(false);
  const [editingAlType, setEditingAlType] =
    useState<AdditionalLeaveTypeConfig | null>(null);
  const [alCodeInput, setAlCodeInput] = useState('');
  const [alNameInput, setAlNameInput] = useState('');
  const [alDescInput, setAlDescInput] = useState('');
  const [alAllocInput, setAlAllocInput] = useState<number>(5);
  const [alEligibilityInput, setAlEligibilityInput] = useState(
    'All active employees'
  );
  const [alCarryInput, setAlCarryInput] = useState(false);

  // Admin Opening Balance Entry State (Section 2.4)
  const [openingEmpId, setOpeningEmpId] = useState<string>(
    employees.find((e) => e.id === '#GSL014')?.id ||
      employees[0]?.id ||
      currentEmployee.id
  );
  const [openingElInput, setOpeningElInput] = useState<number>(0);
  const [openingCslInput, setOpeningCslInput] = useState<number>(0);
  const [openingAlInputs, setOpeningAlInputs] = useState<
    Record<string, number>
  >({
    Maternity: 180,
    Paternity: 15,
    Optional: 4,
    'Special Leave': 5,
    LWP: 90,
    'Carryforward Leaves': 0,
    'Leaves Deducted': 0,
  });
  const [openingEffectiveDate, setOpeningEffectiveDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [openingRemark, setOpeningRemark] = useState<string>(
    'Initial migration opening leave balance'
  );
  const [csvBulkText, setCsvBulkText] = useState<string>('');

  // Auto-populate the Opening Leave Balance form inputs whenever the selected employee or saved records load
  useEffect(() => {
    if (!openingEmpId) return;
    const normTarget = PermissionsService.normalizeEmpId(openingEmpId);
    const existing = openingBalances.find(
      (o) =>
        PermissionsService.normalizeEmpId(o.employeeId) === normTarget ||
        PermissionsService.normalizeEmpId(o.employeeEcode) === normTarget
    );
    const empBal = leaveBalances.find(
      (b) => PermissionsService.normalizeEmpId(b.employeeId || b.id) === normTarget
    );
    setOpeningElInput(existing?.openingEL ?? empBal?.elOpeningBalance ?? 0);
    setOpeningCslInput(existing?.openingCSL ?? empBal?.cslOpeningBalance ?? 0);
    if (existing?.openingAL) {
      setOpeningAlInputs((prev) => ({
        ...prev,
        ...existing.openingAL,
        'Carryforward Leaves': existing.openingAL['Carryforward Leaves'] ?? 0,
        'Leaves Deducted': existing.openingAL['Leaves Deducted'] ?? 0,
      }));
    } else {
      setOpeningAlInputs((prev) => ({
        ...prev,
        'Carryforward Leaves': empBal?.balances?.['Carryforward Leaves'] ?? 0,
        'Leaves Deducted': empBal?.balances?.['Leaves Deducted'] ?? 0,
      }));
    }
  }, [openingEmpId, openingBalances, leaveBalances]);

  useEffect(() => {
    const u1 = FirestoreEngine.subscribeCollection<AdditionalLeaveTypeConfig>(
      'showup_additional_leave_types',
      (items) => {
        if (items.length > 0) {
          const normalized = items
            .filter(
              (a) =>
                a.id !== 'AL_BEREAVEMENT' &&
                a.id !== 'AL_COMP_OFF' &&
                a.code !== 'Bereavement' &&
                a.code !== 'Comp Off'
            )
            .map((a) => {
              if (a.code === 'LWP' && a.annualAllocationDays === 365) {
                return { ...a, annualAllocationDays: 90 };
              }
              if (a.code === 'Optional' && a.annualAllocationDays === 3) {
                return {
                  ...a,
                  annualAllocationDays: 4,
                  eligibilityRule:
                    'All active employees (max 4 per calendar year).',
                };
              }
              return a;
            });
          setAlTypes(normalized);
        }
      }
    );
    const u2 = FirestoreEngine.subscribeCollection<ShowupWfhRequest>(
      'showup_wfh_requests',
      setWfhRequests
    );
    const u3 = FirestoreEngine.subscribeCollection<OpeningLeaveBalanceRecord>(
      'showup_opening_leave_balances',
      setOpeningBalances
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const isAdmin = PermissionsService.isAdmin(currentEmployee);
  const isManager = PermissionsService.isManager(currentEmployee);
  const currentNormId = PermissionsService.normalizeEmpId(currentEmployee.id);
  const currentNormEcode = PermissionsService.normalizeEmpId(
    currentEmployee.ecode
  );

  const directReports = useMemo(
    () => PermissionsService.getDirectReports(currentEmployee, employees),
    [currentEmployee, employees]
  );
  const hasDirectReports = directReports.length > 0;
  const canAccessApprovalQueue = isAdmin || isManager || hasDirectReports;

  const isPendingStatus = (status?: string): boolean => {
    const s = (status || '').trim().toLowerCase();
    return s === 'pending' || s.includes('pending');
  };

  // Ensure current month automated accrual (+1.5 EL and +1.0 CSL) is credited for the logged-in employee without duplication
  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const myBalanceDoc = useMemo(
    () =>
      leaveBalances.find((b) => {
        const bNorm = PermissionsService.normalizeEmpId(b.employeeId || b.id);
        return bNorm === currentNormId || bNorm === currentNormEcode;
      }) || null,
    [leaveBalances, currentNormId, currentNormEcode]
  );

  const myOpeningDoc = useMemo(
    () =>
      openingBalances.find((o) => {
        const oIdNorm = PermissionsService.normalizeEmpId(o.employeeId);
        const oEcNorm = PermissionsService.normalizeEmpId(o.employeeEcode);
        return (
          oIdNorm === currentNormId ||
          oIdNorm === currentNormEcode ||
          oEcNorm === currentNormId ||
          oEcNorm === currentNormEcode
        );
      }) || null,
    [openingBalances, currentNormId, currentNormEcode]
  );

  // Merge opening balance record directly into the effective leave balance so employees
  // always see Admin-configured Opening EL, Opening CSL, and AL balances.
  // Note: AL Carryforward Leaves are kept strictly in the AL section (NOT added to EL).
  const effectiveMyBalanceDoc = useMemo<ShowupLeaveBalance | null>(() => {
    if (!myBalanceDoc && !myOpeningDoc) return null;
    const openingEl =
      myOpeningDoc?.openingEL ?? myBalanceDoc?.elOpeningBalance ?? 0;
    const openingCsl =
      myOpeningDoc?.openingCSL ?? myBalanceDoc?.cslOpeningBalance ?? 0;
    const hadOldCfTx = (myBalanceDoc?.transactions || []).some(
      (t) => t.id === `tx_open_cf_el_${currentEmployee.id}`
    );
    const elCarriedForward = hadOldCfTx
      ? 0
      : myBalanceDoc?.elCarriedForward ?? 0;

    return {
      ...(myBalanceDoc || {
        id: currentEmployee.id,
        employeeId: currentEmployee.id,
        balances: {},
        elMonthlyCredits: 1.5,
        cslMonthlyCredits: 0,
        lateMarksCount: 0,
        lateLeaveDeducted: 0,
        transactions: [],
        updatedAt: myOpeningDoc?.updatedAt || new Date().toISOString(),
      }),
      balances: {
        ...(myBalanceDoc?.balances || {}),
        ...(myOpeningDoc?.openingAL || {}),
      },
      elOpeningBalance: openingEl,
      elCarriedForward,
      cslOpeningBalance: openingCsl,
      cslMonthlyCredits: 0,
      transactions: (myBalanceDoc?.transactions || []).filter(
        (t) => !(t.section === 'CSL' && t.transactionType === 'MONTHLY_CREDIT')
      ),
    };
  }, [myBalanceDoc, myOpeningDoc, currentEmployee.id]);

  // AL Section Summary: Carryforward Leaves, Leaves Deducted, and Additional Leaves (= Carryforward - Deducted)
  const myAlCarryForwardSummary = useMemo(() => {
    const r2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
    const carryForwardLeaves = Math.max(
      0,
      r2(
        myOpeningDoc?.openingAL?.['Carryforward Leaves'] ??
          myBalanceDoc?.balances?.['Carryforward Leaves'] ??
          0
      )
    );
    const leavesDeducted = Math.max(
      0,
      r2(
        myOpeningDoc?.openingAL?.['Leaves Deducted'] ??
          myBalanceDoc?.balances?.['Leaves Deducted'] ??
          0
      )
    );
    const explicitAdditional =
      myOpeningDoc?.openingAL?.['Additional Leaves'] ??
      myBalanceDoc?.balances?.['Additional Leaves'];
    const approvedAdditionalUsed = leaveRequests
      .filter((r) => {
        const rNorm = PermissionsService.normalizeEmpId(r.employeeId);
        return (
          (rNorm === currentNormId || rNorm === currentNormEcode) &&
          r.leaveType === 'Additional Leaves' &&
          r.status === 'Approved'
        );
      })
      .reduce((sum, r) => sum + (r.days || 0), 0);
    const baseAdditional =
      explicitAdditional !== undefined
        ? r2(explicitAdditional)
        : r2(carryForwardLeaves - leavesDeducted);
    const additionalLeaves =
      myOpeningDoc?.openingAL?.['Additional Leaves'] !== undefined
        ? r2(baseAdditional - approvedAdditionalUsed)
        : baseAdditional;
    return { carryForwardLeaves, leavesDeducted: r2(leavesDeducted + approvedAdditionalUsed), additionalLeaves };
  }, [myOpeningDoc, myBalanceDoc, leaveRequests, currentNormId, currentNormEcode]);

  useEffect(() => {
    if (!myBalanceDoc) return;
    const txList = (myBalanceDoc.transactions || []).filter(
      (t) => !(t.section === 'CSL' && t.transactionType === 'MONTHLY_CREDIT')
    );
    const hasElThisMonth = txList.some(
      (t) =>
        t.section === 'EL' &&
        t.transactionType === 'MONTHLY_CREDIT' &&
        t.monthKey === currentMonthKey
    );

    if (myBalanceDoc.lastAccruedMonth !== currentMonthKey && !hasElThisMonth) {
      const nextTx = [...txList];
      const nextElCredits =
        Math.round(((myBalanceDoc.elMonthlyCredits ?? 0) + 1.5) * 100) / 100;
      const effOpeningEl =
        myOpeningDoc?.openingEL ?? myBalanceDoc.elOpeningBalance ?? 0;
      const effCarriedForward = myBalanceDoc.elCarriedForward ?? 0;

      nextTx.unshift({
        id: `tx_el_${currentEmployee.id}_${currentMonthKey}`,
        employeeId: currentEmployee.id,
        employeeName: currentEmployee.name,
        section: 'EL',
        leaveType: 'EL',
        transactionType: 'MONTHLY_CREDIT',
        amount: 1.5,
        balanceAfter:
          Math.round(
            (effOpeningEl +
              nextElCredits +
              effCarriedForward -
              (myBalanceDoc.elUsed || 0)) *
              100
          ) / 100,
        effectiveDate: `${currentMonthKey}-01`,
        monthKey: currentMonthKey,
        remark: `Automated monthly EL credit (+1.5 EL for ${currentMonthKey})`,
        createdBy: 'HRMS Monthly Accrual Engine',
        createdAt: new Date().toISOString(),
      });

      // Use updateDocument so monthly auto-accrual never overwrites Admin's Opening balances
      void FirestoreEngine.updateDocument<ShowupLeaveBalance>(
        'showup_leave_balances',
        myBalanceDoc.id,
        {
          elMonthlyCredits: nextElCredits,
          cslMonthlyCredits: 0,
          lastAccruedMonth: currentMonthKey,
          transactions: nextTx,
          updatedAt: new Date().toISOString(),
        }
      );
    }
  }, [myBalanceDoc?.id, currentMonthKey]);

  const myLeaveSummary = useMemo(
    () =>
      PolicyEngine.computeEmployeeLeaveSummary(
        currentEmployee.id,
        effectiveMyBalanceDoc,
        leaveRequests
      ),
    [currentEmployee.id, effectiveMyBalanceDoc, leaveRequests]
  );

  // Additional Leaves (AL) Balance Helper per sub-type
  const getAlTypeBalanceInfo = (empId: string, alConfig: AdditionalLeaveTypeConfig) => {
    const targetNorm = PermissionsService.normalizeEmpId(empId);
    const empBalDoc = leaveBalances.find(
      (b) => PermissionsService.normalizeEmpId(b.employeeId || b.id) === targetNorm
    );
    const empOpeningDoc = openingBalances.find(
      (o) =>
        PermissionsService.normalizeEmpId(o.employeeId) === targetNorm ||
        PermissionsService.normalizeEmpId(o.employeeEcode) === targetNorm
    );
    const rawOpeningAllocation =
      empOpeningDoc?.openingAL?.[alConfig.code] ??
      empBalDoc?.balances?.[alConfig.code] ??
      alConfig.annualAllocationDays;
    const openingAllocation =
      alConfig.code === 'LWP' && rawOpeningAllocation === 365
        ? 90
        : alConfig.code === 'Optional' && rawOpeningAllocation === 3
        ? 4
        : rawOpeningAllocation;

    const usedDays = leaveRequests
      .filter(
        (r) =>
          PermissionsService.normalizeEmpId(r.employeeId) === targetNorm &&
          r.leaveType === alConfig.code &&
          r.status === 'Approved'
      )
      .reduce((sum, r) => sum + (r.days || 0), 0);

    const pendingDays = leaveRequests
      .filter(
        (r) =>
          PermissionsService.normalizeEmpId(r.employeeId) === targetNorm &&
          r.leaveType === alConfig.code &&
          r.status === 'Pending'
      )
      .reduce((sum, r) => sum + (r.days || 0), 0);

    return {
      allocated: openingAllocation,
      used: usedDays,
      pending: pendingDays,
      available: Math.max(0, openingAllocation - usedDays),
    };
  };

  // WFH Monthly Summary (Max 4 days per calendar month)
  const maxWfhPerMonth = policy.wfhRemoteDaysPerMonth ?? 4;

  const myWfhRequests = useMemo(() => {
    return wfhRequests
      .filter((w) => {
        const wNorm = PermissionsService.normalizeEmpId(w.employeeId);
        return wNorm === currentNormId || wNorm === currentNormEcode;
      })
      .sort(
        (a, b) =>
          new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime()
      );
  }, [wfhRequests, currentNormId, currentNormEcode]);

  const myWfhMonthStats = useMemo(() => {
    const monthReqs = myWfhRequests.filter(
      (w) =>
        w.monthKey === currentMonthKey || w.startDate.startsWith(currentMonthKey)
    );
    const approvedDays = monthReqs
      .filter((w) => w.status === 'Approved')
      .reduce((s, w) => s + (w.days || 0), 0);
    const pendingDays = monthReqs
      .filter((w) => w.status === 'Pending')
      .reduce((s, w) => s + (w.days || 0), 0);
    const pendingCount = monthReqs.filter((w) => w.status === 'Pending').length;
    const approvedCount = monthReqs.filter(
      (w) => w.status === 'Approved'
    ).length;

    return {
      usedThisMonth: approvedDays,
      pendingDaysThisMonth: pendingDays,
      remainingThisMonth: Math.max(0, maxWfhPerMonth - approvedDays),
      pendingCount,
      approvedCount,
    };
  }, [myWfhRequests, currentMonthKey, maxWfhPerMonth]);

  // Filtered Leave Requests per section
  const isLeaveInSection = (
    req: ShowupLeaveRequest,
    sec: 'EL' | 'CSL' | 'AL'
  ): boolean => {
    if (req.section === sec) return true;
    if (sec === 'EL') return req.leaveType === 'EL';
    if (sec === 'CSL')
      return (
        req.leaveType === 'CSL' ||
        req.leaveType === 'CL' ||
        req.leaveType === 'SL'
      );
    return (
      req.leaveType !== 'EL' &&
      req.leaveType !== 'CSL' &&
      req.leaveType !== 'CL' &&
      req.leaveType !== 'SL'
    );
  };

  const myOwnLeaveRequests = useMemo(() => {
    return leaveRequests
      .filter((req) => {
        const reqNorm = PermissionsService.normalizeEmpId(req.employeeId);
        return reqNorm === currentNormId || reqNorm === currentNormEcode;
      })
      .sort(
        (a, b) =>
          new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime()
      );
  }, [leaveRequests, currentNormId, currentNormEcode]);

  const approvalQueueLeaveRequests = useMemo(() => {
    return leaveRequests
      .filter((req) =>
        PermissionsService.canManageLeaveOrRegularization(
          currentEmployee,
          req,
          employees
        )
      )
      .sort(
        (a, b) =>
          new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime()
      );
  }, [leaveRequests, currentEmployee, employees]);

  const approvalQueueWfhRequests = useMemo(() => {
    return wfhRequests
      .filter((req) =>
        PermissionsService.canManageLeaveOrRegularization(
          currentEmployee,
          req as any,
          employees
        )
      )
      .sort(
        (a, b) =>
          new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime()
      );
  }, [wfhRequests, currentEmployee, employees]);

  const pendingTeamLeaveCount = useMemo(
    () => approvalQueueLeaveRequests.filter((r) => isPendingStatus(r.status)).length,
    [approvalQueueLeaveRequests]
  );
  const pendingTeamWfhCount = useMemo(
    () => approvalQueueWfhRequests.filter((r) => isPendingStatus(r.status)).length,
    [approvalQueueWfhRequests]
  );
  const totalPendingTeamCount = pendingTeamLeaveCount + pendingTeamWfhCount;

  const filteredTeamLeaveRequests = useMemo(() => {
    return approvalQueueLeaveRequests.filter((r) => {
      if (teamApprovalStatusFilter === 'ALL') return true;
      if (teamApprovalStatusFilter === 'Pending') return isPendingStatus(r.status);
      return r.status === teamApprovalStatusFilter;
    });
  }, [approvalQueueLeaveRequests, teamApprovalStatusFilter]);

  const filteredTeamWfhRequests = useMemo(() => {
    return approvalQueueWfhRequests.filter((r) => {
      if (teamApprovalStatusFilter === 'ALL') return true;
      if (teamApprovalStatusFilter === 'Pending') return isPendingStatus(r.status);
      return r.status === teamApprovalStatusFilter;
    });
  }, [approvalQueueWfhRequests, teamApprovalStatusFilter]);

  const handleAlProofFileSelect = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setLeaveError('');
    const file = e.target.files?.[0];
    if (!file) {
      setAlProofFile(null);
      setAlProofDataUrl('');
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const allowed = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf'];
    if (!allowed.includes(ext)) {
      setLeaveError(
        `Invalid proof file format (.${ext}). Please upload PNG, JPG, JPEG, WEBP, or PDF.`
      );
      setAlProofFile(null);
      setAlProofDataUrl('');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setLeaveError(
        'Proof file exceeds 5 MB limit. Please upload a smaller image or PDF.'
      );
      setAlProofFile(null);
      setAlProofDataUrl('');
      return;
    }
    setAlProofFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      setAlProofDataUrl(String(reader.result || ''));
    };
    reader.onerror = () => {
      setLeaveError('Failed to read the selected proof file.');
      setAlProofFile(null);
      setAlProofDataUrl('');
    };
    reader.readAsDataURL(file);
  };

  // Apply for EL, CSL, or AL
  const handleSubmitLeaveApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveError('');

    const effectiveLeaveType =
      applySection === 'EL'
        ? 'EL'
        : applySection === 'CSL'
        ? 'CSL'
        : selectedAlType;

    if (applySection === 'EL') {
      const validation = PolicyEngine.validateLeavePolicy(
        'EL',
        leaveStart,
        policy
      );
      if (!validation.valid) {
        setLeaveError(validation.error || 'EL policy validation failed.');
        return;
      }
    }

    const startMs = new Date(leaveStart).getTime();
    const endMs = new Date(leaveEnd).getTime();
    if (endMs < startMs) {
      setLeaveError('End date cannot be earlier than start date.');
      return;
    }

    const rawDays = Math.max(
      1,
      Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1
    );
    const days = isHalfDayLeave && rawDays === 1 ? 0.5 : rawDays;

    // Validate available balance for the selected section
    let availableBalance = 0;
    if (applySection === 'EL') {
      availableBalance = myLeaveSummary.el.available;
    } else if (applySection === 'CSL') {
      availableBalance = myLeaveSummary.csl.available;
    } else if (selectedAlType === 'Additional Leaves') {
      availableBalance = Math.max(0, myAlCarryForwardSummary.additionalLeaves);
    } else {
      const matchedAl = alTypes.find((a) => a.code === selectedAlType);
      availableBalance = matchedAl
        ? getAlTypeBalanceInfo(currentEmployee.id, matchedAl).available
        : 30;
    }

    if (days > availableBalance) {
      setLeaveError(
        `Insufficient ${effectiveLeaveType} balance: requesting ${days} day(s), but only ${availableBalance} day(s) available.`
      );
      return;
    }

    if (applySection === 'AL' && (!alProofFile || !alProofDataUrl)) {
      setLeaveError(
        'Please attach a screenshot/document as proof for your Additional Leave request.'
      );
      return;
    }

    const newReq: ShowupLeaveRequest = {
      id: `leave_${Date.now()}`,
      employeeId: currentEmployee.id,
      employeeName: currentEmployee.name,
      department: currentEmployee.department,
      reportingManagerId: currentEmployee.reportingManagerId || 'EMP-001',
      section: applySection as LeaveCategorySection,
      leaveType: effectiveLeaveType,
      startDate: leaveStart,
      endDate: leaveEnd,
      days,
      reason: leaveReason.trim(),
      ...(applySection === 'AL' && alProofFile && alProofDataUrl
        ? {
            proofFileName: alProofFile.name,
            proofFileType: alProofFile.type,
            proofFileSizeKb: Math.max(1, Math.round(alProofFile.size / 1024)),
            proofDataUrl: alProofDataUrl,
          }
        : {}),
      status: 'Pending',
      appliedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument(
      'showup_leave_requests',
      newReq.id,
      newReq
    );

    await NotificationService.create({
      recipientId: newReq.reportingManagerId,
      title: `New ${effectiveLeaveType} Leave Request`,
      message: `${currentEmployee.name} applied for ${days} day(s) of ${effectiveLeaveType} (${leaveStart} to ${leaveEnd}).`,
      route: '/showup',
      actorName: currentEmployee.name,
    });
    if (newReq.reportingManagerId !== 'EMP-001') {
      await NotificationService.create({
        recipientId: 'EMP-001',
        title: `New ${effectiveLeaveType} Leave Request`,
        message: `${currentEmployee.name} applied for ${days} day(s) of ${effectiveLeaveType} (${leaveStart} to ${leaveEnd}).`,
        route: '/showup',
        actorName: currentEmployee.name,
      });
    }

    showToast(
      'success',
      'Leave Application Submitted',
      `${days} day(s) of ${effectiveLeaveType} submitted for approval.`
    );
    setLeaveReason('');
    setIsHalfDayLeave(false);
    setAlProofFile(null);
    setAlProofDataUrl('');
    setApplyModalOpen(false);
  };

  // Withdraw a Pending Leave Request (Strictly blocked once Approved or already decided)
  const handleWithdrawLeave = async (req: ShowupLeaveRequest) => {
    const reqNorm = PermissionsService.normalizeEmpId(req.employeeId);
    const isOwner = reqNorm === currentNormId || reqNorm === currentNormEcode;
    if (!isOwner && !isAdmin) {
      showToast(
        'error',
        'Access Denied',
        'You can only withdraw your own leave applications.'
      );
      return;
    }
    if (!isPendingStatus(req.status)) {
      showToast(
        'error',
        'Cannot Withdraw Leave',
        req.status === 'Approved'
          ? 'This leave has already been approved and cannot be withdrawn.'
          : `Only pending leave applications can be withdrawn (current status: ${req.status}).`
      );
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      await FirestoreEngine.updateDocument<ShowupLeaveRequest>(
        'showup_leave_requests',
        req.id,
        {
          status: 'Withdrawn',
          withdrawnAt: nowIso,
        }
      );

      if (req.reportingManagerId) {
        await NotificationService.create({
          recipientId: req.reportingManagerId,
          title: `Leave Request Withdrawn (${req.leaveType})`,
          message: `${req.employeeName} withdrew their pending ${req.leaveType} request (${req.startDate} to ${req.endDate}, ${req.days}d).`,
          route: '/showup',
          actorName: currentEmployee.name,
        });
      }

      await AuditService.log({
        action: 'LEAVE_WITHDRAWN',
        actor: currentEmployee,
        targetId: req.id,
        targetType: 'ShowupLeaveRequest',
        details: `Withdrew pending ${req.days} day(s) of ${req.leaveType} (${req.startDate} to ${req.endDate}) for ${req.employeeName}.`,
      });

      showToast(
        'success',
        'Leave Withdrawn',
        `Your pending ${req.leaveType} application (${req.startDate} to ${req.endDate}) has been withdrawn.`
      );
    } catch (err: any) {
      showToast(
        'error',
        'Withdraw Failed',
        err?.message || 'Unable to withdraw this leave request. Please try again.'
      );
    }
  };

  // Withdraw a Pending WFH Request (Strictly blocked once Approved or already decided)
  const handleWithdrawWfh = async (w: ShowupWfhRequest) => {
    const wNorm = PermissionsService.normalizeEmpId(w.employeeId);
    const isOwner = wNorm === currentNormId || wNorm === currentNormEcode;
    if (!isOwner && !isAdmin) {
      showToast(
        'error',
        'Access Denied',
        'You can only withdraw your own WFH applications.'
      );
      return;
    }
    if (!isPendingStatus(w.status)) {
      showToast(
        'error',
        'Cannot Withdraw WFH',
        w.status === 'Approved'
          ? 'This WFH request has already been approved and cannot be withdrawn.'
          : `Only pending WFH applications can be withdrawn (current status: ${w.status}).`
      );
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      await FirestoreEngine.updateDocument<ShowupWfhRequest>(
        'showup_wfh_requests',
        w.id,
        {
          status: 'Withdrawn',
          withdrawnAt: nowIso,
        }
      );

      if (w.reportingManagerId) {
        await NotificationService.create({
          recipientId: w.reportingManagerId,
          title: 'WFH Request Withdrawn',
          message: `${w.employeeName} withdrew their pending WFH request (${w.startDate} to ${w.endDate}, ${w.days}d).`,
          route: '/showup',
          actorName: currentEmployee.name,
        });
      }

      await AuditService.log({
        action: 'WFH_WITHDRAWN',
        actor: currentEmployee,
        targetId: w.id,
        targetType: 'ShowupWfhRequest',
        details: `Withdrew pending WFH request (${w.startDate} to ${w.endDate}, ${w.days}d) for ${w.employeeName}.`,
      });

      showToast(
        'success',
        'WFH Withdrawn',
        `Your pending WFH application (${w.startDate} to ${w.endDate}) has been withdrawn.`
      );
    } catch (err: any) {
      showToast(
        'error',
        'Withdraw Failed',
        err?.message || 'Unable to withdraw this WFH request. Please try again.'
      );
    }
  };

  // Review Leave (Approve / Reject) and record ledger transaction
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

    if (req.status !== 'Pending') {
      showToast(
        'warning',
        'Already Processed',
        `This leave request is already ${req.status.toLowerCase()} and cannot be reviewed again.`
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
      const sec: 'EL' | 'CSL' | 'AL' =
        req.leaveType === 'EL' || req.section === 'EL'
          ? 'EL'
          : req.leaveType === 'CSL' ||
            req.leaveType === 'CL' ||
            req.leaveType === 'SL' ||
            req.section === 'CSL'
          ? 'CSL'
          : 'AL';

      const currentSummary = PolicyEngine.computeEmployeeLeaveSummary(
        req.employeeId,
        empBal,
        [...leaveRequests, { ...req, status: 'Approved' }]
      );

      const newTx: LeaveTransactionEntry = {
        id: `tx_leave_${req.id}`,
        employeeId: req.employeeId,
        employeeName: req.employeeName,
        section: sec,
        leaveType: req.leaveType,
        transactionType: 'LEAVE_USED',
        amount: -req.days,
        balanceAfter:
          sec === 'EL'
            ? currentSummary.el.available
            : sec === 'CSL'
            ? currentSummary.csl.available
            : Math.max(
                0,
                (empBal?.balances?.[req.leaveType] ?? 10) - req.days
              ),
        effectiveDate: req.startDate,
        monthKey: req.startDate.slice(0, 7),
        remark: `Approved ${req.days} day(s) of ${req.leaveType} (${req.startDate} to ${req.endDate}) — ${req.reason}`,
        createdBy: currentEmployee.name,
        createdAt: new Date().toISOString(),
      };

      const nextBalances = { ...(empBal?.balances || {}) };
      nextBalances.EL = currentSummary.el.available;
      nextBalances.CSL = currentSummary.csl.available;
      if (sec === 'AL') {
        if (req.leaveType === 'Additional Leaves') {
          const curAdditional =
            nextBalances['Additional Leaves'] ??
            (nextBalances['Carryforward Leaves'] ?? 0) -
              (nextBalances['Leaves Deducted'] ?? 0);
          nextBalances['Additional Leaves'] =
            Math.round((curAdditional - req.days) * 100) / 100;
          nextBalances['Leaves Deducted'] =
            Math.round(((nextBalances['Leaves Deducted'] ?? 0) + req.days) * 100) /
            100;
        } else {
          const matchedAl = alTypes.find((a) => a.code === req.leaveType);
          const curAl =
            nextBalances[req.leaveType] ??
            matchedAl?.annualAllocationDays ??
            10;
          nextBalances[req.leaveType] = Math.max(0, curAl - req.days);
        }
      }

      await FirestoreEngine.setDocument(
        'showup_leave_balances',
        req.employeeId,
        {
          ...(empBal || {}),
          id: req.employeeId,
          employeeId: req.employeeId,
          balances: nextBalances,
          elUsed: currentSummary.el.used,
          elAvailable: currentSummary.el.available,
          cslUsed: currentSummary.csl.used,
          cslAvailable: currentSummary.csl.available,
          lateMarksCount: empBal?.lateMarksCount || 0,
          lateLeaveDeducted: empBal?.lateLeaveDeducted || 0,
          transactions: [newTx, ...(empBal?.transactions || [])],
          updatedAt: new Date().toISOString(),
        }
      );
    }

    await NotificationService.create({
      recipientId: req.employeeId,
      title: `Leave Application ${decision}`,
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
      `${req.employeeName}'s ${req.leaveType} application marked as ${decision}.`
    );
  };

  const handleWfhApprovalFileSelect = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setWfhError('');
    const file = e.target.files?.[0];
    if (!file) {
      setWfhApprovalFile(null);
      setWfhApprovalDataUrl('');
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    const allowed = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf'];
    if (!allowed.includes(ext)) {
      setWfhError(
        `Invalid screenshot format (.${ext}). Please upload PNG, JPG, JPEG, WEBP, or PDF.`
      );
      setWfhApprovalFile(null);
      setWfhApprovalDataUrl('');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setWfhError('Screenshot file exceeds 5 MB limit. Please upload a smaller image.');
      setWfhApprovalFile(null);
      setWfhApprovalDataUrl('');
      return;
    }
    setWfhApprovalFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      setWfhApprovalDataUrl(String(reader.result || ''));
    };
    reader.onerror = () => {
      setWfhError('Failed to read the selected screenshot file.');
      setWfhApprovalFile(null);
      setWfhApprovalDataUrl('');
    };
    reader.readAsDataURL(file);
  };

  // Submit WFH Application (Enforces 4 WFH days/month limit, Half-Day WFH, & compulsory Manager Approval screenshot)
  const handleSubmitWfhRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setWfhError('');

    if (!wfhApprovalFile || !wfhApprovalDataUrl) {
      setWfhError(
        'Compulsory Attachment Required: Please attach the "Approval from Manager" screenshot before submitting your WFH request.'
      );
      return;
    }

    const effectiveEnd = wfhIsHalfDay ? wfhStart : wfhEnd;
    const startMs = new Date(wfhStart).getTime();
    const endMs = new Date(effectiveEnd).getTime();
    if (endMs < startMs) {
      setWfhError('End date cannot be earlier than start date.');
      return;
    }

    const startMonth = wfhStart.slice(0, 7);
    const endMonth = effectiveEnd.slice(0, 7);
    if (startMonth !== endMonth) {
      setWfhError(
        'Please submit WFH applications within a single calendar month so the 4-day monthly limit can be accurately tracked.'
      );
      return;
    }

    const rawDays = Math.max(
      1,
      Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1
    );
    const isHalfDay = wfhIsHalfDay && rawDays === 1;
    const days = isHalfDay ? 0.5 : rawDays;

    // 1. Check duplicate or overlapping WFH applications for this employee
    const overlapping = myWfhRequests.find((existing) => {
      if (existing.status === 'Rejected' || existing.status === 'Withdrawn')
        return false;
      const exStart = new Date(existing.startDate).getTime();
      const exEnd = new Date(existing.endDate).getTime();
      return startMs <= exEnd && endMs >= exStart;
    });

    if (overlapping) {
      setWfhError(
        `Overlapping or duplicate WFH application detected: You already have a ${overlapping.status} WFH request covering ${overlapping.startDate} to ${overlapping.endDate}.`
      );
      return;
    }

    // 2. Enforce maximum 4 WFH days per calendar month (counting Approved + Pending in that month)
    const monthWfhReqs = myWfhRequests.filter(
      (w) =>
        (w.monthKey === startMonth || w.startDate.startsWith(startMonth)) &&
        w.status !== 'Rejected' &&
        w.status !== 'Withdrawn'
    );
    const alreadyCommittedDays =
      Math.round(
        monthWfhReqs.reduce((s, w) => s + (w.days || 0), 0) * 100
      ) / 100;

    if (alreadyCommittedDays + days > maxWfhPerMonth) {
      const remaining =
        Math.round(Math.max(0, maxWfhPerMonth - alreadyCommittedDays) * 100) /
        100;
      setWfhError(
        `Monthly WFH Limit Exceeded: Maximum allowed is ${maxWfhPerMonth} WFH days per calendar month. You have already used/requested ${alreadyCommittedDays} day(s) in ${startMonth} (${remaining} day(s) remaining).`
      );
      return;
    }

    const newWfh: ShowupWfhRequest = {
      id: `wfh_${Date.now()}`,
      employeeId: currentEmployee.id,
      employeeName: currentEmployee.name,
      employeeEcode: currentEmployee.ecode,
      department: currentEmployee.department,
      reportingManagerId: currentEmployee.reportingManagerId || 'EMP-001',
      startDate: wfhStart,
      endDate: effectiveEnd,
      days,
      isHalfDay,
      monthKey: startMonth,
      reason:
        wfhReason.trim() ||
        (isHalfDay ? 'Half Work From Home (0.5 Day)' : 'Remote Work From Home'),
      managerApprovalFileName: wfhApprovalFile.name,
      managerApprovalFileType: wfhApprovalFile.type || 'image/png',
      managerApprovalFileSizeKb: Math.max(
        1,
        Math.round(wfhApprovalFile.size / 1024)
      ),
      managerApprovalDataUrl: wfhApprovalDataUrl,
      status: 'Pending',
      appliedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument('showup_wfh_requests', newWfh.id, newWfh);

    await NotificationService.create({
      recipientId: newWfh.reportingManagerId,
      title: isHalfDay
        ? 'New Half Work From Home (0.5d) Request'
        : 'New Work From Home (WFH) Request',
      message: `${currentEmployee.name} requested ${days} WFH day(s) (${wfhStart} to ${effectiveEnd}) with Approval from Manager attached.`,
      route: '/showup',
      actorName: currentEmployee.name,
    });
    if (newWfh.reportingManagerId !== 'EMP-001') {
      await NotificationService.create({
        recipientId: 'EMP-001',
        title: isHalfDay
          ? 'New Half Work From Home (0.5d) Request'
          : 'New Work From Home (WFH) Request',
        message: `${currentEmployee.name} requested ${days} WFH day(s) (${wfhStart} to ${effectiveEnd}) with Approval from Manager attached.`,
        route: '/showup',
        actorName: currentEmployee.name,
      });
    }

    showToast(
      'success',
      isHalfDay ? 'Half WFH Request Submitted' : 'WFH Request Submitted',
      `${days} WFH day(s) submitted with "Approval from Manager" screenshot (Zero leave balance deducted).`
    );
    setWfhReason('');
    setWfhIsHalfDay(false);
    setWfhApprovalFile(null);
    setWfhApprovalDataUrl('');
    setWfhModalOpen(false);
  };

  // Review WFH Request (Does NOT deduct from EL, CSL, or AL balances)
  const handleReviewWfh = async (
    req: ShowupWfhRequest,
    decision: 'Approved' | 'Rejected'
  ) => {
    if (
      !PermissionsService.canManageLeaveOrRegularization(
        currentEmployee,
        req as any,
        employees
      )
    ) {
      showToast(
        'error',
        'Access Denied',
        'Only the Reporting Manager or Admin can review this WFH application.'
      );
      return;
    }

    if (req.status !== 'Pending') {
      showToast(
        'warning',
        'Already Processed',
        `This WFH request is already ${req.status.toLowerCase()} and cannot be reviewed again.`
      );
      return;
    }

    await FirestoreEngine.updateDocument<ShowupWfhRequest>(
      'showup_wfh_requests',
      req.id,
      {
        status: decision,
        reviewedBy: currentEmployee.name,
        reviewedAt: new Date().toISOString(),
      }
    );

    await NotificationService.create({
      recipientId: req.employeeId,
      title: `Work From Home (WFH) ${decision}`,
      message: `Your WFH request for ${req.startDate} to ${req.endDate} (${req.days}d) was ${decision.toLowerCase()} by ${currentEmployee.name}. No leave balance was deducted.`,
      route: '/showup',
      actorName: currentEmployee.name,
    });

    await AuditService.log({
      action: `WFH_${decision.toUpperCase()}`,
      actor: currentEmployee,
      targetId: req.id,
      targetType: 'ShowupWfhRequest',
      details: `${decision} ${req.days} WFH day(s) for ${req.employeeName} (${req.startDate} to ${req.endDate}). Zero leave balance deduction.`,
    });

    showToast(
      decision === 'Approved' ? 'success' : 'warning',
      `WFH Request ${decision}`,
      `${req.employeeName}'s WFH application (${req.days}d) marked as ${decision}.`
    );
  };

  // Admin: Run Monthly Accrual Batch (+1.5 EL only — no monthly CSL credit)
  const handleAdminRunAccrualForMonth = async (targetMonthKey: string) => {
    let creditedCount = 0;
    for (const emp of employees) {
      if (emp.status === 'Inactive' || emp.status === 'Exited') continue;
      const empBal = leaveBalances.find((b) => b.employeeId === emp.id);
      const txList = (empBal?.transactions || []).filter(
        (t) => !(t.section === 'CSL' && t.transactionType === 'MONTHLY_CREDIT')
      );

      const alreadyEl = txList.some(
        (t) =>
          t.section === 'EL' &&
          t.transactionType === 'MONTHLY_CREDIT' &&
          t.monthKey === targetMonthKey
      );

      if (alreadyEl) continue;

      const nextElCredits =
        Math.round(((empBal?.elMonthlyCredits ?? 0) + 1.5) * 100) / 100;

      txList.unshift({
        id: `tx_el_${emp.id}_${targetMonthKey}`,
        employeeId: emp.id,
        employeeName: emp.name,
        section: 'EL',
        leaveType: 'EL',
        transactionType: 'MONTHLY_CREDIT',
        amount: 1.5,
        balanceAfter:
          (empBal?.elOpeningBalance || 0) +
          nextElCredits +
          (empBal?.elCarriedForward || 0) -
          (empBal?.elUsed || 0),
        effectiveDate: `${targetMonthKey}-01`,
        monthKey: targetMonthKey,
        remark: `Monthly EL accrual (+1.5 EL for ${targetMonthKey})`,
        createdBy: currentEmployee.name,
        createdAt: new Date().toISOString(),
      });

      const nextCslBalance = Math.max(
        0,
        Math.round(
          ((empBal?.cslOpeningBalance || 0) -
            (empBal?.cslUsed || 0) -
            (empBal?.lateLeaveDeducted || 0)) *
            100
        ) / 100
      );

      await FirestoreEngine.setDocument('showup_leave_balances', emp.id, {
        ...(empBal || {}),
        id: emp.id,
        employeeId: emp.id,
        balances: {
          ...(empBal?.balances || {}),
          EL:
            (empBal?.elOpeningBalance || 0) +
            nextElCredits +
            (empBal?.elCarriedForward || 0) -
            (empBal?.elUsed || 0),
          CSL: nextCslBalance,
        },
        elMonthlyCredits: nextElCredits,
        cslMonthlyCredits: 0,
        cslAvailable: nextCslBalance,
        lastAccruedMonth: targetMonthKey,
        lateMarksCount: empBal?.lateMarksCount || 0,
        lateLeaveDeducted: empBal?.lateLeaveDeducted || 0,
        transactions: txList,
        updatedAt: new Date().toISOString(),
      });
      creditedCount++;
    }

    await AuditService.log({
      action: 'MONTHLY_LEAVE_ACCRUAL_EXECUTED',
      actor: currentEmployee,
      targetId: targetMonthKey,
      targetType: 'ShowupLeaveBalanceBatch',
      details: `Processed monthly EL accrual (+1.5 EL; no monthly CSL credit) for ${creditedCount} employee(s) for ${targetMonthKey}.`,
    });

    showToast(
      'success',
      'Monthly EL Accrual Processed',
      `Credited +1.5 EL for ${creditedCount} employee(s) for ${targetMonthKey} (no monthly CSL credited).`
    );
  };

  const handleAdminProcessYearEndRollover = async () => {
    const yearStr = String(new Date().getFullYear());
    for (const emp of employees) {
      const empBal = leaveBalances.find((b) => b.employeeId === emp.id);
      const summary = PolicyEngine.computeEmployeeLeaveSummary(
        emp.id,
        empBal,
        leaveRequests
      );

      // EL: Carry forward 50% of unused EL, max 9 days. Excess lapses.
      const { carriedForward, lapsed: elLapsed } =
        PolicyEngine.calculateElYearEndCarryForward(summary.el.available);
      // CSL: 0 carry forward; unused CSL lapses at year-end.
      const cslLapsed = summary.csl.available;

      const txList: LeaveTransactionEntry[] = [
        {
          id: `tx_ye_el_cf_${emp.id}_${Date.now()}`,
          employeeId: emp.id,
          employeeName: emp.name,
          section: 'EL',
          leaveType: 'EL',
          transactionType: 'YEAR_END_CARRY_FORWARD',
          amount: carriedForward,
          balanceAfter: carriedForward,
          effectiveDate: `${yearStr}-12-31`,
          yearKey: yearStr,
          remark: `Year-end EL carry-forward: 50% of ${summary.el.available} unused EL (capped at max 9 days) = ${carriedForward} days carried forward; ${elLapsed} days lapsed.`,
          createdBy: currentEmployee.name,
          createdAt: new Date().toISOString(),
        },
        ...(cslLapsed > 0
          ? [
              {
                id: `tx_ye_csl_lapse_${emp.id}_${Date.now()}`,
                employeeId: emp.id,
                employeeName: emp.name,
                section: 'CSL' as const,
                leaveType: 'CSL',
                transactionType: 'YEAR_END_LAPSE' as const,
                amount: -cslLapsed,
                balanceAfter: 0,
                effectiveDate: `${yearStr}-12-31`,
                yearKey: yearStr,
                remark: `Year-end CSL lapse: ${cslLapsed} unused CSL day(s) lapsed (CSL is non-carry-forward).`,
                createdBy: currentEmployee.name,
                createdAt: new Date().toISOString(),
              },
            ]
          : []),
        ...(empBal?.transactions || []),
      ];

      await FirestoreEngine.setDocument('showup_leave_balances', emp.id, {
        ...(empBal || {}),
        id: emp.id,
        employeeId: emp.id,
        balances: {
          ...(empBal?.balances || {}),
          EL: carriedForward,
          CSL: 0,
        },
        elOpeningBalance: 0,
        elMonthlyCredits: 0,
        elCarriedForward: carriedForward,
        elLapsedAtYearEnd: elLapsed,
        elUsed: 0,
        elAvailable: carriedForward,
        cslOpeningBalance: 0,
        cslMonthlyCredits: 0,
        cslUsed: 0,
        cslLapsedAtYearEnd: cslLapsed,
        cslAvailable: 0,
        lastYearEndProcessed: Number(yearStr),
        lateMarksCount: empBal?.lateMarksCount || 0,
        lateLeaveDeducted: empBal?.lateLeaveDeducted || 0,
        transactions: txList,
        updatedAt: new Date().toISOString(),
      });
    }

    await AuditService.log({
      action: 'YEAR_END_LEAVE_ROLLOVER_EXECUTED',
      actor: currentEmployee,
      targetId: yearStr,
      targetType: 'ShowupLeaveBalanceBatch',
      details: `Executed year-end leave rollover for ${yearStr}: EL carried forward at 50% (max 9 days) and unused CSL lapsed.`,
    });

    showToast(
      'success',
      'Year-End Carry-Forward & Lapse Processed',
      'EL carried forward at 50% (max 9 days) and unused CSL lapsed across employees.'
    );
  };

  // Admin: Save Additional Leave Type Config
  const handleSaveAlTypeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alCodeInput.trim() || !alNameInput.trim()) return;

    const id =
      editingAlType?.id ||
      `AL_${alCodeInput.trim().toUpperCase().replace(/\s+/g, '_')}`;
    const newConfig: AdditionalLeaveTypeConfig = {
      id,
      code: alCodeInput.trim(),
      name: alNameInput.trim(),
      description: alDescInput.trim(),
      annualAllocationDays: Math.max(0, Number(alAllocInput)),
      eligibilityRule: alEligibilityInput.trim() || 'All active employees',
      requiresApproval: true,
      allowCarryForward: alCarryInput,
      isActive: true,
      updatedAt: new Date().toISOString(),
      updatedBy: currentEmployee.name,
    };

    await FirestoreEngine.setDocument(
      'showup_additional_leave_types',
      id,
      newConfig
    );

    await AuditService.log({
      action: editingAlType
        ? 'ADDITIONAL_LEAVE_TYPE_UPDATED'
        : 'ADDITIONAL_LEAVE_TYPE_CREATED',
      actor: currentEmployee,
      targetId: id,
      targetType: 'AdditionalLeaveTypeConfig',
      details: `Configured Additional Leave (AL) type "${newConfig.name}" (${newConfig.code}): ${newConfig.annualAllocationDays} days allocation.`,
    });

    showToast(
      'success',
      'Additional Leave Type Saved',
      `${newConfig.name} (${newConfig.annualAllocationDays} days) configured under Additional Leaves (AL).`
    );
    setAlConfigModalOpen(false);
    setEditingAlType(null);
  };

  // Admin: Save Opening Leave Balances for an Employee (Non-overwriting, separate from monthly credits)
  const applyOpeningBalanceForEmployee = async (
    emp: Employee,
    elVal: number,
    cslVal: number,
    alMap: Record<string, number>,
    effDate: string,
    rem: string
  ) => {
    const existingOpening = openingBalances.find(
      (o) => o.employeeId === emp.id
    );
    const empBal = leaveBalances.find((b) => b.employeeId === emp.id);

    const round2 = (v: number) => Math.round(Math.max(0, Number(v) || 0) * 100) / 100;
    const alCarryForward = round2(alMap['Carryforward Leaves']);
    const alLeavesDeducted = round2(alMap['Leaves Deducted']);
    const alAdditionalLeaves =
      Math.round((alCarryForward - alLeavesDeducted) * 100) / 100;
    const normalizedAlMap: Record<string, number> = {};
    for (const [k, v] of Object.entries(alMap || {})) {
      normalizedAlMap[k] = round2(v);
    }
    normalizedAlMap['Carryforward Leaves'] = alCarryForward;
    normalizedAlMap['Leaves Deducted'] = alLeavesDeducted;
    normalizedAlMap['Additional Leaves'] = alAdditionalLeaves;

    const recordId = `opening_${emp.id}`;
    const openingRecord: OpeningLeaveBalanceRecord = {
      id: recordId,
      employeeId: emp.id,
      employeeName: emp.name,
      employeeEcode: emp.ecode,
      openingEL: round2(elVal),
      openingCSL: round2(cslVal),
      openingAL: normalizedAlMap,
      effectiveDate: effDate,
      remark: rem || 'Opening Leave Balance Migration',
      addedBy: currentEmployee.name,
      addedById: currentEmployee.id,
      addedAt: existingOpening?.addedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument(
      'showup_opening_leave_balances',
      recordId,
      openingRecord
    );

    // Update ShowupLeaveBalance while preserving existing monthly credits and leave requests
    // Note: AL Carryforward Leaves are NOT added to EL; remove any legacy tx_open_cf_el_ entry.
    const hadLegacyCfTx = (empBal?.transactions || []).some(
      (t) => t.id === `tx_open_cf_el_${emp.id}`
    );
    const preservedElCarriedForward = hadLegacyCfTx
      ? 0
      : empBal?.elCarriedForward ?? 0;

    const prevTx = (empBal?.transactions || []).filter(
      (t) =>
        t.transactionType !== 'OPENING_BALANCE' &&
        t.id !== `tx_open_cf_el_${emp.id}` &&
        !(t.section === 'CSL' && t.transactionType === 'MONTHLY_CREDIT')
    );

    const nextElTotalAvailable = round2(
      openingRecord.openingEL +
        (empBal?.elMonthlyCredits ?? 1.5) +
        preservedElCarriedForward -
        (empBal?.elUsed ?? 0)
    );

    const openingTransactions: LeaveTransactionEntry[] = [
      {
        id: `tx_open_el_${emp.id}`,
        employeeId: emp.id,
        employeeName: emp.name,
        section: 'EL',
        leaveType: 'EL',
        transactionType: 'OPENING_BALANCE',
        amount: openingRecord.openingEL,
        balanceAfter: nextElTotalAvailable,
        effectiveDate: effDate,
        remark: `Opening EL Balance (${rem || 'Migration adjustment'})`,
        createdBy: currentEmployee.name,
        createdAt: new Date().toISOString(),
      },
      {
        id: `tx_open_csl_${emp.id}`,
        employeeId: emp.id,
        employeeName: emp.name,
        section: 'CSL',
        leaveType: 'CSL',
        transactionType: 'OPENING_BALANCE',
        amount: openingRecord.openingCSL,
        balanceAfter: Math.max(
          0,
          round2(
            openingRecord.openingCSL -
              (empBal?.cslUsed ?? 0) -
              (empBal?.lateLeaveDeducted ?? 0)
          )
        ),
        effectiveDate: effDate,
        remark: `Opening CSL Balance (${rem || 'Migration adjustment'})`,
        createdBy: currentEmployee.name,
        createdAt: new Date().toISOString(),
      },
    ];

    const nextCslAvailable = Math.max(
      0,
      round2(
        openingRecord.openingCSL -
          (empBal?.cslUsed ?? 0) -
          (empBal?.lateLeaveDeducted ?? 0)
      )
    );

    const nextBalances: Record<string, number> = {
      ...(empBal?.balances || {}),
      ...normalizedAlMap,
      EL: nextElTotalAvailable,
      CSL: nextCslAvailable,
    };

    await FirestoreEngine.setDocument('showup_leave_balances', emp.id, {
      ...(empBal || {}),
      id: emp.id,
      employeeId: emp.id,
      balances: nextBalances,
      elOpeningBalance: openingRecord.openingEL,
      elCarriedForward: preservedElCarriedForward,
      elMonthlyCredits: empBal?.elMonthlyCredits ?? 1.5,
      cslOpeningBalance: openingRecord.openingCSL,
      cslMonthlyCredits: 0,
      cslAvailable: nextCslAvailable,
      lateMarksCount: empBal?.lateMarksCount || 0,
      lateLeaveDeducted: empBal?.lateLeaveDeducted || 0,
      transactions: [...openingTransactions, ...prevTx],
      updatedAt: new Date().toISOString(),
    });

    await AuditService.log({
      action: existingOpening
        ? 'OPENING_LEAVE_BALANCE_MODIFIED'
        : 'OPENING_LEAVE_BALANCE_ADDED',
      actor: currentEmployee,
      targetId: emp.id,
      targetType: 'OpeningLeaveBalanceRecord',
      details: `${existingOpening ? 'Modified' : 'Added'} Opening Leave Balances for ${emp.name} (${emp.ecode}) effective ${effDate}: Opening EL=${openingRecord.openingEL}, Opening CSL=${openingRecord.openingCSL}, AL Carryforward=${alCarryForward}, Leaves Deducted=${alLeavesDeducted}, Additional Leaves=${alAdditionalLeaves}, Remark="${openingRecord.remark}".`,
    });
  };

  // Admin: Apply & Broadcast Finalized Leave Balances for All 11 Employees to Cloud
  const handleApplyFinalizedLeaveBalances = async () => {
    const nowIso = new Date().toISOString();
    const effDate = new Date().toISOString().slice(0, 10);
    const currMonth = new Date().toISOString().slice(0, 7);

    for (const row of FINALIZED_EMPLOYEE_LEAVE_BALANCES_2026_12) {
      const matchedEmp = employees.find(
        (e) =>
          (e.name || '').trim().toLowerCase() ===
            row.employeeName.trim().toLowerCase() ||
          PermissionsService.normalizeEmpId(e.id) ===
            PermissionsService.normalizeEmpId(row.employeeId) ||
          PermissionsService.normalizeEmpId(e.ecode) ===
            PermissionsService.normalizeEmpId(row.ecode)
      );
      const targetId = matchedEmp?.id || row.employeeId;
      const targetEcode = matchedEmp?.ecode || row.ecode;

      const carryForward = row.alAfterDeduction >= 0 ? row.alAfterDeduction : 0;
      const leavesDeducted =
        row.alAfterDeduction < 0 ? Math.abs(row.alAfterDeduction) : 0;

      const existingOpening = openingBalances.find(
        (o) =>
          PermissionsService.normalizeEmpId(o.employeeId) ===
          PermissionsService.normalizeEmpId(targetId)
      );
      const existingBal = leaveBalances.find(
        (b) =>
          PermissionsService.normalizeEmpId(b.employeeId || b.id) ===
          PermissionsService.normalizeEmpId(targetId)
      );

      const alMap: Record<string, number> = {
        Maternity: 180,
        Paternity: 15,
        Optional: 4,
        'Special Leave': 5,
        LWP: 90,
        ...(existingOpening?.openingAL || {}),
        'Carryforward Leaves': carryForward,
        'Leaves Deducted': leavesDeducted,
        'Additional Leaves': row.alAfterDeduction,
      };

      await FirestoreEngine.setDocument(
        'showup_opening_leave_balances',
        `opening_${targetId}`,
        {
          id: `opening_${targetId}`,
          employeeId: targetId,
          employeeName: row.employeeName,
          employeeEcode: targetEcode,
          openingEL: row.el,
          openingCSL: row.cl,
          openingAL: alMap,
          effectiveDate: effDate,
          remark: 'Finalized Leave Balance Update (Dec 2026)',
          addedBy: currentEmployee.name,
          addedById: currentEmployee.id,
          addedAt: existingOpening?.addedAt || nowIso,
          updatedAt: nowIso,
        }
      );

      const prevTx = (existingBal?.transactions || []).filter(
        (t) =>
          t.transactionType !== 'OPENING_BALANCE' &&
          t.id !== `tx_open_cf_el_${targetId}` &&
          !(t.section === 'CSL' && t.transactionType === 'MONTHLY_CREDIT')
      );

      await FirestoreEngine.setDocument('showup_leave_balances', targetId, {
        ...(existingBal || {}),
        id: targetId,
        employeeId: targetId,
        balances: {
          ...(existingBal?.balances || {}),
          ...alMap,
          EL: row.el,
          CSL: row.cl,
        },
        elOpeningBalance: row.el,
        elMonthlyCredits: 0,
        elCarriedForward: 0,
        elUsed: 0,
        elAvailable: row.el,
        cslOpeningBalance: row.cl,
        cslMonthlyCredits: 0,
        cslUsed: 0,
        cslAvailable: row.cl,
        lastAccruedMonth: currMonth,
        lateMarksCount: 0,
        lateLeaveDeducted: 0,
        transactions: [
          {
            id: `tx_open_el_${targetId}`,
            employeeId: targetId,
            employeeName: row.employeeName,
            section: 'EL',
            leaveType: 'EL',
            transactionType: 'OPENING_BALANCE',
            amount: row.el,
            balanceAfter: row.el,
            effectiveDate: effDate,
            remark: 'Finalized EL Balance Update (Dec 2026)',
            createdBy: currentEmployee.name,
            createdAt: nowIso,
          },
          {
            id: `tx_open_csl_${targetId}`,
            employeeId: targetId,
            employeeName: row.employeeName,
            section: 'CSL',
            leaveType: 'CSL',
            transactionType: 'OPENING_BALANCE',
            amount: row.cl,
            balanceAfter: row.cl,
            effectiveDate: effDate,
            remark: 'Finalized CL/CSL Balance Update (Dec 2026)',
            createdBy: currentEmployee.name,
            createdAt: nowIso,
          },
          ...prevTx,
        ],
        updatedAt: nowIso,
      });
    }

    await AuditService.log({
      action: 'FINALIZED_LEAVE_BALANCES_APPLIED',
      actor: currentEmployee,
      targetId: 'ALL_EMPLOYEES',
      targetType: 'OpeningLeaveBalanceRecord',
      details: `Applied and synced finalized EL, CL, and AL balances for all ${FINALIZED_EMPLOYEE_LEAVE_BALANCES_2026_12.length} employees.`,
    });

    showToast(
      'success',
      'Finalized Leave Balances Applied & Synced',
      `Updated and broadcasted finalized EL, CL, and AL balances for all ${FINALIZED_EMPLOYEE_LEAVE_BALANCES_2026_12.length} employees.`
    );
  };

  // Admin: Re-broadcast all saved Opening & Leave Balances to Cloud so every employee sees latest balances immediately
  const handleSyncAllLeaveBalancesToCloud = async () => {
    let syncedCount = 0;
    const nowIso = new Date().toISOString();
    for (const openRec of openingBalances) {
      const cf = Math.round(Math.max(0, Number(openRec.openingAL?.['Carryforward Leaves']) || 0) * 100) / 100;
      const ded = Math.round(Math.max(0, Number(openRec.openingAL?.['Leaves Deducted']) || 0) * 100) / 100;
      const addl = Math.max(0, Math.round((cf - ded) * 100) / 100);
      const nextOpeningAl = {
        ...(openRec.openingAL || {}),
        'Carryforward Leaves': cf,
        'Leaves Deducted': ded,
        'Additional Leaves': addl,
      };
      await FirestoreEngine.setDocument(
        'showup_opening_leave_balances',
        openRec.id,
        { ...openRec, openingAL: nextOpeningAl, updatedAt: nowIso }
      );
      const empBal = leaveBalances.find(
        (b) =>
          PermissionsService.normalizeEmpId(b.employeeId || b.id) ===
          PermissionsService.normalizeEmpId(openRec.employeeId)
      );
      if (empBal) {
        const hadLegacyCfTx = (empBal.transactions || []).some(
          (t) => t.id === `tx_open_cf_el_${empBal.id}`
        );
        const cleanedTx = (empBal.transactions || []).filter(
          (t) =>
            t.id !== `tx_open_cf_el_${empBal.id}` &&
            !(t.section === 'CSL' && t.transactionType === 'MONTHLY_CREDIT')
        );
        const nextCsl = Math.max(
          0,
          Math.round(
            ((openRec.openingCSL ?? 0) -
              (empBal.cslUsed ?? 0) -
              (empBal.lateLeaveDeducted ?? 0)) *
              100
          ) / 100
        );
        await FirestoreEngine.setDocument('showup_leave_balances', empBal.id, {
          ...empBal,
          balances: {
            ...(empBal.balances || {}),
            ...nextOpeningAl,
            CSL: nextCsl,
          },
          elOpeningBalance: openRec.openingEL,
          elCarriedForward: hadLegacyCfTx ? 0 : empBal.elCarriedForward ?? 0,
          cslOpeningBalance: openRec.openingCSL,
          cslMonthlyCredits: 0,
          cslAvailable: nextCsl,
          transactions: cleanedTx,
          updatedAt: nowIso,
        });
      }
      syncedCount++;
    }
    showToast(
      'success',
      'Leave Balances Synced to All Employees',
      `Broadcasted ${syncedCount} employee leave balance record(s) to the central cloud database.`
    );
  };

  const handleSaveSingleOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmp = employees.find((emp) => emp.id === openingEmpId);
    if (!targetEmp) return;

    await applyOpeningBalanceForEmployee(
      targetEmp,
      openingElInput,
      openingCslInput,
      openingAlInputs,
      openingEffectiveDate,
      openingRemark
    );

    const cfDays = Math.round(Math.max(0, Number(openingAlInputs['Carryforward Leaves']) || 0) * 100) / 100;
    const dedDays = Math.round(Math.max(0, Number(openingAlInputs['Leaves Deducted']) || 0) * 100) / 100;
    const addlDays = Math.max(0, Math.round((cfDays - dedDays) * 100) / 100);
    showToast(
      'success',
      'Opening Leave Balances Recorded',
      `Opening EL (${openingElInput}d), CSL (${openingCslInput}d), and AL balances (Additional Leaves: ${addlDays}d = ${cfDays}d − ${dedDays}d) saved for ${targetEmp.name} (${targetEmp.ecode}).`
    );
  };

  const handleBulkCsvUploadOpeningBalances = async () => {
    if (!csvBulkText.trim()) {
      showToast(
        'warning',
        'Empty CSV Input',
        'Paste CSV lines or upload a CSV file first.'
      );
      return;
    }

    const lines = csvBulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let processedCount = 0;

    for (const line of lines) {
      if (line.toLowerCase().startsWith('ecode,')) continue; // skip header
      const parts = line.split(',').map((p) => p.trim());
      const [rawEcode, rawEl, rawCsl, _rawUnused, rawEffDate, ...remParts] =
        parts;
      if (!rawEcode) continue;

      const normTarget = PermissionsService.normalizeEmpId(rawEcode);
      const matchedEmp = employees.find(
        (e) =>
          PermissionsService.normalizeEmpId(e.ecode) === normTarget ||
          PermissionsService.normalizeEmpId(e.id) === normTarget
      );
      if (!matchedEmp) continue;

      const elVal = parseFloat(rawEl || '0') || 0;
      const cslVal = parseFloat(rawCsl || '0') || 0;
      const effDate = rawEffDate || openingEffectiveDate;
      const rem = remParts.join(', ') || 'Bulk CSV Opening Balance Upload';

      await applyOpeningBalanceForEmployee(
        matchedEmp,
        elVal,
        cslVal,
        {
          ...openingAlInputs,
        },
        effDate,
        rem
      );
      processedCount++;
    }

    showToast(
      'success',
      'Bulk Opening Balances Imported',
      `Successfully imported opening leave balances for ${processedCount} employee(s).`
    );
    setCsvBulkText('');
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      setCsvBulkText(content);
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-5">
      {/* Manager / Admin Unified Team Leave Requests Banner */}
      {canAccessApprovalQueue && (
        <div
          className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 transition-all ${
            activeSection === 'TEAM_APPROVALS'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-400/20'
              : totalPendingTeamCount > 0
              ? 'bg-amber-50/80 border-amber-300'
              : 'bg-white border-neutral-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold uppercase tracking-wide text-neutral-900">
                  {isAdmin
                    ? 'Organization Leave & WFH Approval Queue'
                    : 'Manager Team Leave & WFH Requests'}
                </span>
                <Badge variant={totalPendingTeamCount > 0 ? 'warning' : 'success'}>
                  {totalPendingTeamCount} Pending
                </Badge>
                {!isAdmin && (
                  <Badge variant="neutral">
                    {directReports.length} Direct Report{directReports.length === 1 ? '' : 's'}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-neutral-600 mt-0.5">
                {isAdmin
                  ? 'Review and approve or reject all pending and previously submitted leave & WFH requests across the organization.'
                  : 'View and approve/reject all current and previously submitted pending leave & WFH requests strictly from your assigned direct reports.'}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant={activeSection === 'TEAM_APPROVALS' ? 'primary' : 'secondary'}
            icon={<Users className="w-4 h-4" />}
            onClick={() => setActiveSection('TEAM_APPROVALS')}
          >
            {activeSection === 'TEAM_APPROVALS'
              ? `Viewing Team Requests (${totalPendingTeamCount} Pending)`
              : `Open Team Leave Requests (${totalPendingTeamCount} Pending)`}
          </Button>
        </div>
      )}

      {/* 4 Main Leave Management Sections Selector (+ Admin Opening Balance Option) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Card 1: Earned Leaves (EL) */}
        <button
          type="button"
          onClick={() => setActiveSection('EL')}
          className={`p-4 text-left rounded-xl border transition-all cursor-pointer ${
            activeSection === 'EL'
              ? 'bg-sky-50/90 border-sky-500 ring-2 ring-sky-500/20 shadow-xs'
              : 'bg-white border-neutral-200 hover:border-neutral-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wide text-sky-800">
              1. Earned Leaves (EL)
            </span>
            <Briefcase className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-extrabold text-neutral-900 mt-1.5 font-mono">
            {myLeaveSummary.el.available}{' '}
            <span className="text-xs font-normal text-neutral-500">
              days available
            </span>
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">
            +1.5 EL/month • Carry-forward 50% (Max 9d)
          </div>
        </button>

        {/* Card 2: Casual/Sick Leave (CSL) */}
        <button
          type="button"
          onClick={() => setActiveSection('CSL')}
          className={`p-4 text-left rounded-xl border transition-all cursor-pointer ${
            activeSection === 'CSL'
              ? 'bg-emerald-50/90 border-emerald-500 ring-2 ring-emerald-500/20 shadow-xs'
              : 'bg-white border-neutral-200 hover:border-neutral-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
              2. Casual/Sick Leave (CSL)
            </span>
            <HeartPulse className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-neutral-900 mt-1.5 font-mono">
            {myLeaveSummary.csl.available}{' '}
            <span className="text-xs font-normal text-neutral-500">
              days available
            </span>
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">
            No monthly CSL credit • 3 Late Marks = -0.5 CSL
          </div>
        </button>

        {/* Card 3: Additional Leaves (AL) */}
        <button
          type="button"
          onClick={() => setActiveSection('AL')}
          className={`p-4 text-left rounded-xl border transition-all cursor-pointer ${
            activeSection === 'AL'
              ? 'bg-amber-50/90 border-amber-500 ring-2 ring-amber-500/20 shadow-xs'
              : 'bg-white border-neutral-200 hover:border-neutral-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wide text-amber-800">
              3. Additional Leaves (AL)
            </span>
            <Calendar className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-neutral-900 mt-1.5 font-mono">
            {alTypes.filter((a) => a.isActive).length}{' '}
            <span className="text-xs font-normal text-neutral-500">
              configured categories
            </span>
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">
            Maternity, Paternity, Restricted Holiday, LWP
          </div>
        </button>

        {/* Card 4: Work From Home (WFH) */}
        <button
          type="button"
          onClick={() => setActiveSection('WFH')}
          className={`p-4 text-left rounded-xl border transition-all cursor-pointer ${
            activeSection === 'WFH'
              ? 'bg-indigo-50/90 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
              : 'bg-white border-neutral-200 hover:border-neutral-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wide text-indigo-800">
              4. Work From Home (WFH)
            </span>
            <Home className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-extrabold text-neutral-900 mt-1.5 font-mono">
            {myWfhMonthStats.remainingThisMonth} / {maxWfhPerMonth}{' '}
            <span className="text-xs font-normal text-neutral-500">
              days left this month
            </span>
          </div>
          <div className="text-[11px] text-neutral-500 mt-1">
            Used: {myWfhMonthStats.usedThisMonth}d • Zero leave deduction
          </div>
        </button>
      </div>

      {/* Employee Shortcut Banner: Access Leave Calculation Summary in Employee Documents */}
      {onOpenEmployeeDocuments && (
        <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-sky-950">
            <FileText className="w-4 h-4 text-sky-700 shrink-0" />
            <div>
              <span className="font-bold">Leave Calculation Summary:</span> View or download your official leave calculation summary document in <strong>Employee Documents</strong>.
            </div>
          </div>
          <Button
            size="xs"
            variant="primary"
            icon={<FileText className="w-3.5 h-3.5" />}
            onClick={() => onOpenEmployeeDocuments('Leave Calculation Summary')}
          >
            {isAdmin
              ? 'Upload / View Leave Summary (Employee Documents)'
              : 'View Leave Calculation Summary'}
          </Button>
        </div>
      )}

      {/* Admin Action Bar for Opening Leave Balances & Monthly Accrual Engine */}
      {isAdmin && (
        <div className="p-3.5 bg-neutral-900 text-white rounded-xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-sky-400" />
            <div className="text-xs">
              <span className="font-bold">Admin Leave Controls:</span> Configure
              Opening Leave Balances (Migration), Additional Leave (AL) rules,
              and automated monthly EL accrual (+1.5 EL).
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant={
                activeSection === 'ADMIN_OPENING' ? 'primary' : 'secondary'
              }
              icon={<Upload className="w-3.5 h-3.5" />}
              onClick={() => setActiveSection('ADMIN_OPENING')}
            >
              Add Existing / Opening Leave Balances
            </Button>
            <button
              type="button"
              onClick={() => handleAdminRunAccrualForMonth(currentMonthKey)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-black text-white border border-neutral-600 hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Process {currentMonthKey} Accrual (+1.5 EL)</span>
            </button>
            <button
              type="button"
              onClick={handleApplyFinalizedLeaveBalances}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-black text-white border border-neutral-600 hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Apply Finalized Balances (All 11)</span>
            </button>
            <button
              type="button"
              onClick={handleSyncAllLeaveBalancesToCloud}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-black text-white border border-neutral-600 hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync All Balances to Employees</span>
            </button>
            <button
              type="button"
              onClick={handleAdminProcessYearEndRollover}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-black text-white border border-neutral-600 hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <span>Run Year-End Rollover (50% EL Max 9d)</span>
            </button>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 1: EARNED LEAVES (EL)                                         */}
      {/* ===================================================================== */}
      {activeSection === 'EL' && (
        <div className="space-y-5">
          <Card
            title="Section 1: Earned Leaves (EL) — Balance, Accrual & Carry-Forward Ledger"
            subtitle={`Policy: 1.5 EL automatically credited every month. Maximum year-end carry-forward is 50% of unused EL balance, subject to a maximum of 9 days (excess lapses at year-end).`}
            action={
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => {
                  setApplySection('EL');
                  setLeaveError('');
                  setApplyModalOpen(true);
                }}
              >
                Apply for Earned Leave (EL)
              </Button>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
              <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                <div className="text-[11px] font-bold text-sky-800">
                  Available EL Balance
                </div>
                <div className="text-xl font-extrabold font-mono text-sky-900 mt-1">
                  {myLeaveSummary.el.available} d
                </div>
              </div>
              <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
                <div className="text-[11px] font-bold text-neutral-600">
                  Opening Balance
                </div>
                <div className="text-xl font-extrabold font-mono text-neutral-900 mt-1">
                  {myLeaveSummary.el.opening} d
                </div>
              </div>
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                <div className="text-[11px] font-bold text-emerald-800">
                  Monthly Credits (+1.5/mo)
                </div>
                <div className="text-xl font-extrabold font-mono text-emerald-900 mt-1">
                  +{myLeaveSummary.el.monthlyCredits} d
                </div>
              </div>
              <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
                <div className="text-[11px] font-bold text-neutral-600">
                  Carried Forward EL
                </div>
                <div className="text-xl font-extrabold font-mono text-neutral-900 mt-1">
                  {myLeaveSummary.el.carriedForward} d
                </div>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                <div className="text-[11px] font-bold text-amber-800">
                  Used / Deducted EL
                </div>
                <div className="text-xl font-extrabold font-mono text-amber-900 mt-1">
                  {myLeaveSummary.el.used} d
                </div>
              </div>
              <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl">
                <div className="text-[11px] font-bold text-indigo-800">
                  Eligible Year-End Carry (Max 9d)
                </div>
                <div className="text-xl font-extrabold font-mono text-indigo-900 mt-1">
                  {myLeaveSummary.el.projectedCarryForward} d
                </div>
                <div className="text-[10px] text-indigo-700">
                  Lapse: {myLeaveSummary.el.projectedLapse}d (50% rule)
                </div>
              </div>
            </div>
          </Card>

          {/* Manager / Admin Approval Queue for EL */}
          {canAccessApprovalQueue && (
            <Card
              title="Earned Leave (EL) Manager / Admin Approval Queue"
              subtitle="Review and approve or reject Earned Leave applications with team collision detection."
            >
              {approvalQueueLeaveRequests.filter((r) =>
                isLeaveInSection(r, 'EL')
              ).length === 0 ? (
                <EmptyState
                  title="No Earned Leave (EL) Requests in Queue"
                  description="EL applications from direct reports will appear here."
                />
              ) : (
                <Table
                  headers={[
                    'Employee',
                    'Dates & Days',
                    'Reason',
                    'Collision Check',
                    'Status',
                    'Actions',
                  ]}
                >
                  {approvalQueueLeaveRequests
                    .filter((r) => isLeaveInSection(r, 'EL'))
                    .map((req) => {
                      const collisions = PolicyEngine.detectLeaveCollisions(
                        req,
                        approvalQueueLeaveRequests
                      );
                      return (
                        <tr key={req.id}>
                          <td className="px-3 py-2.5 text-xs font-bold">
                            {req.employeeName}
                          </td>
                          <td className="px-3 py-2.5 text-xs font-mono">
                            {req.startDate} → {req.endDate} ({req.days}d)
                          </td>
                          <td className="px-3 py-2.5 text-xs text-neutral-600">
                            {req.reason}
                          </td>
                          <td className="px-3 py-2.5">
                            {collisions.length > 0 ? (
                              <Badge variant="warning">
                                Overlaps:{' '}
                                {collisions.map((c) => c.employeeName).join(', ')}
                              </Badge>
                            ) : (
                              <Badge variant="success">No Overlap</Badge>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge
                              variant={
                                req.status === 'Approved'
                                  ? 'success'
                                  : req.status === 'Rejected'
                                  ? 'danger'
                                  : 'warning'
                              }
                            >
                              {req.status}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5">
                            {req.status === 'Pending' ? (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="xs"
                                  variant="success"
                                  onClick={() =>
                                    handleReviewLeave(req, 'Approved')
                                  }
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="xs"
                                  variant="danger"
                                  onClick={() =>
                                    handleReviewLeave(req, 'Rejected')
                                  }
                                >
                                  Reject
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-neutral-400">
                                {req.reviewedBy}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </Table>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 2: CASUAL/SICK LEAVE (CSL)                                    */}
      {/* ===================================================================== */}
      {activeSection === 'CSL' && (
        <div className="space-y-5">
          <Card
            title="Section 2: Casual/Sick Leave (CSL) & Late-Mark Deduction Ledger"
            subtitle="Policy: 1 CSL automatically credited every month. CSL is not carried forward to the next year (unused CSL lapses at year-end). Every 3 late marks automatically deduct 0.5 day from CSL."
            action={
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                onClick={() => {
                  setApplySection('CSL');
                  setLeaveError('');
                  setApplyModalOpen(true);
                }}
              >
                Apply for Casual/Sick Leave (CSL)
              </Button>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 mb-4">
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                <div className="text-[11px] font-bold text-emerald-800">
                  Available CSL Balance
                </div>
                <div className="text-xl font-extrabold font-mono text-emerald-900 mt-1">
                  {myLeaveSummary.csl.available} d
                </div>
              </div>
              <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
                <div className="text-[11px] font-bold text-neutral-600">
                  Opening CSL Balance
                </div>
                <div className="text-xl font-extrabold font-mono text-neutral-900 mt-1">
                  {myLeaveSummary.csl.opening} d
                </div>
              </div>
              <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                <div className="text-[11px] font-bold text-sky-800">
                  Monthly Credits (+1.0/mo)
                </div>
                <div className="text-xl font-extrabold font-mono text-sky-900 mt-1">
                  +{myLeaveSummary.csl.monthlyCredits} d
                </div>
              </div>
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
                <div className="text-[11px] font-bold text-amber-800">
                  CSL Leave Used
                </div>
                <div className="text-xl font-extrabold font-mono text-amber-900 mt-1">
                  {myLeaveSummary.csl.used} d
                </div>
              </div>
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl">
                <div className="text-[11px] font-bold text-rose-800">
                  Late Marks Recorded
                </div>
                <div className="text-xl font-extrabold font-mono text-rose-900 mt-1">
                  {myLeaveSummary.csl.lateMarksCount} marks
                </div>
                <div className="text-[10px] text-rose-700">
                  3 Late Marks = 0.5 CSL
                </div>
              </div>
              <div className="p-3 bg-orange-50 border border-orange-200 rounded-xl">
                <div className="text-[11px] font-bold text-orange-800">
                  CSL Pending Deduction
                </div>
                <div className="text-xl font-extrabold font-mono text-orange-900 mt-1">
                  {myLeaveSummary.csl.pendingLateMarkDeductions ?? 0} d
                </div>
                <div className="text-[10px] text-orange-700">
                  Awaiting approval (not deducted)
                </div>
              </div>
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl">
                <div className="text-[11px] font-bold text-rose-800">
                  CSL Deducted (Approved)
                </div>
                <div className="text-xl font-extrabold font-mono text-rose-900 mt-1">
                  -{myLeaveSummary.csl.lateMarkDeductions} d
                </div>
                <div className="text-[10px] text-rose-700">
                  Year-end carry: 0d (Lapses)
                </div>
              </div>
            </div>

            {/* CSL & Late-Mark Transaction History */}
            <div className="mt-4">
              <h4 className="text-xs font-bold uppercase text-neutral-500 mb-2 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  Casual/Sick Leave (CSL) & Late-Mark Deduction Transaction Ledger
                </span>
              </h4>
              <Table
                headers={[
                  'Effective Date',
                  'Transaction Type',
                  'Credit / Deduction',
                  'Balance After',
                  'Details & Remarks',
                  'Processed By',
                ]}
              >
                {(myBalanceDoc?.transactions || [])
                  .filter((t) => t.section === 'CSL')
                  .map((tx) => (
                    <tr key={tx.id} className="hover:bg-neutral-50">
                      <td className="px-3 py-2 text-xs font-mono">
                        {tx.effectiveDate}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          variant={
                            tx.transactionType === 'LATE_MARK_DEDUCTION'
                              ? 'danger'
                              : tx.transactionType === 'OPENING_BALANCE'
                              ? 'info'
                              : tx.amount >= 0
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {tx.transactionType.replace(/_/g, ' ')}
                        </Badge>
                      </td>
                      <td
                        className={`px-3 py-2 text-xs font-mono font-bold ${
                          tx.amount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} d
                      </td>
                      <td className="px-3 py-2 text-xs font-mono font-bold">
                        {tx.balanceAfter} d
                      </td>
                      <td className="px-3 py-2 text-xs text-neutral-600">
                        {tx.remark}
                      </td>
                      <td className="px-3 py-2 text-xs text-neutral-500">
                        {tx.createdBy}
                      </td>
                    </tr>
                  ))}
              </Table>
            </div>
          </Card>

          {/* Manager / Admin Approval Queue for CSL */}
          {canAccessApprovalQueue && (
            <Card
              title="Casual/Sick Leave (CSL) Manager / Admin Approval Queue"
              subtitle="Review and approve or reject CSL applications."
            >
              {approvalQueueLeaveRequests.filter((r) =>
                isLeaveInSection(r, 'CSL')
              ).length === 0 ? (
                <EmptyState
                  title="No Casual/Sick Leave (CSL) Requests in Queue"
                  description="CSL applications from direct reports will appear here."
                />
              ) : (
                <Table
                  headers={[
                    'Employee',
                    'Leave Type',
                    'Dates & Days',
                    'Reason',
                    'Status',
                    'Actions',
                  ]}
                >
                  {approvalQueueLeaveRequests
                    .filter((r) => isLeaveInSection(r, 'CSL'))
                    .map((req) => (
                      <tr key={req.id}>
                        <td className="px-3 py-2.5 text-xs font-bold">
                          {req.employeeName}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant="success">{req.leaveType}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-xs font-mono">
                          {req.startDate} → {req.endDate} ({req.days}d)
                        </td>
                        <td className="px-3 py-2.5 text-xs text-neutral-600">
                          {req.reason}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              req.status === 'Approved'
                                ? 'success'
                                : req.status === 'Rejected'
                                ? 'danger'
                                : 'warning'
                            }
                          >
                            {req.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          {req.status === 'Pending' ? (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="xs"
                                variant="success"
                                onClick={() =>
                                  handleReviewLeave(req, 'Approved')
                                }
                              >
                                Approve
                              </Button>
                              <Button
                                size="xs"
                                variant="danger"
                                onClick={() =>
                                  handleReviewLeave(req, 'Rejected')
                                }
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-neutral-400">
                              {req.reviewedBy}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                </Table>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 3: ADDITIONAL LEAVES (AL)                                     */}
      {/* ===================================================================== */}
      {activeSection === 'AL' && (
        <div className="space-y-5">
          <Card
            title="Section 3: Additional Leaves (AL) — Special & Statutory Leave Categories"
            subtitle="All leave types other than EL and CSL (Additional Leaves, Maternity Leave, Paternity Leave, Optional / Restricted Holiday, Special Leave, LWP). Does not follow monthly EL/CSL accrual."
            action={
              <div className="flex items-center gap-2">
                {isAdmin && (
                  <Button
                    variant="outline"
                    size="sm"
                    icon={<Sliders className="w-4 h-4" />}
                    onClick={() => {
                      setEditingAlType(null);
                      setAlCodeInput('');
                      setAlNameInput('');
                      setAlDescInput('');
                      setAlAllocInput(5);
                      setAlEligibilityInput('All active employees');
                      setAlCarryInput(false);
                      setAlConfigModalOpen(true);
                    }}
                  >
                    + Add / Configure AL Type
                  </Button>
                )}
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => {
                    setApplySection('AL');
                    setSelectedAlType('Additional Leaves');
                    setAlProofFile(null);
                    setAlProofDataUrl('');
                    setLeaveError('');
                    setApplyModalOpen(true);
                  }}
                >
                  Apply for Additional Leave (AL)
                </Button>
              </div>
            }
          >
            {/* Carryforward Leaves, Leaves Deducted & Net Additional Leaves Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-5">
              <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl">
                <div className="text-[11px] font-bold uppercase tracking-wide text-sky-800">
                  Carryforward Leaves
                </div>
                <div className="text-2xl font-mono font-extrabold text-sky-950 mt-1">
                  {myAlCarryForwardSummary.carryForwardLeaves} d
                </div>
                <div className="text-[11px] text-sky-700 mt-0.5">
                  Tracked under Additional Leaves (separate from EL)
                </div>
              </div>

              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl">
                <div className="text-[11px] font-bold uppercase tracking-wide text-rose-800">
                  Leaves Deducted
                </div>
                <div className="text-2xl font-mono font-extrabold text-rose-950 mt-1">
                  {myAlCarryForwardSummary.leavesDeducted} d
                </div>
                <div className="text-[11px] text-rose-700 mt-0.5">
                  Deducted from Carryforward Leaves
                </div>
              </div>

              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                    Additional Leaves
                  </div>
                  <div className="text-2xl font-mono font-extrabold text-emerald-950 mt-1">
                    {myAlCarryForwardSummary.additionalLeaves} d
                  </div>
                  <div className="text-[11px] text-emerald-700 mt-0.5 font-mono">
                    = Carryforward ({myAlCarryForwardSummary.carryForwardLeaves}) − Deducted ({myAlCarryForwardSummary.leavesDeducted})
                  </div>
                </div>
                <div className="mt-2.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setApplySection('AL');
                      setSelectedAlType('Additional Leaves');
                      setAlProofFile(null);
                      setAlProofDataUrl('');
                      setLeaveError('');
                      setApplyModalOpen(true);
                    }}
                    className="px-2.5 py-1 text-[11px] font-bold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 cursor-pointer"
                  >
                    Apply Additional Leave
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 mb-4">
              {alTypes
                .filter((a) => a.isActive)
                .map((al) => {
                  const info = getAlTypeBalanceInfo(currentEmployee.id, al);
                  return (
                    <div
                      key={al.id}
                      className="p-4 bg-neutral-50 border border-neutral-200 rounded-xl flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-neutral-900">
                            {al.name}
                          </span>
                          <Badge variant="info">{al.code}</Badge>
                        </div>
                        <p className="text-[11px] text-neutral-500 mt-1">
                          {al.description}
                        </p>
                        <div className="text-[10px] text-neutral-500 mt-1">
                          <strong>Eligibility:</strong> {al.eligibilityRule}
                        </div>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-neutral-200 flex items-center justify-between text-xs">
                        <div>
                          <span className="text-neutral-500">Available: </span>
                          <strong className="font-mono text-neutral-900">
                            {info.available} / {info.allocated} d
                          </strong>
                          {info.used > 0 && (
                            <span className="ml-1.5 text-[10px] text-amber-700 font-mono">
                              (Used: {info.used}d)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAlType(al);
                                setAlCodeInput(al.code);
                                setAlNameInput(al.name);
                                setAlDescInput(al.description);
                                setAlAllocInput(al.annualAllocationDays);
                                setAlEligibilityInput(al.eligibilityRule);
                                setAlCarryInput(al.allowCarryForward);
                                setAlConfigModalOpen(true);
                              }}
                              className="text-[11px] font-bold text-sky-700 hover:underline cursor-pointer"
                            >
                              Edit Rule
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setApplySection('AL');
                              setSelectedAlType(al.code);
                              setAlProofFile(null);
                              setAlProofDataUrl('');
                              setLeaveError('');
                              setApplyModalOpen(true);
                            }}
                            className="px-2 py-1 text-[11px] font-bold bg-neutral-900 text-white rounded-md hover:bg-neutral-800 cursor-pointer"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </Card>

          {/* AL Approval Queue & Personal Records */}
          {canAccessApprovalQueue && (
            <Card
              title="Additional Leaves (AL) Approval Queue (Admin / Manager)"
              subtitle="Approve, reject, or review Additional Leave applications by sub-type."
            >
              {approvalQueueLeaveRequests.filter((r) =>
                isLeaveInSection(r, 'AL')
              ).length === 0 ? (
                <EmptyState
                  title="No Additional Leave (AL) Applications Pending"
                  description="Additional Leaves, Maternity, Paternity, Restricted Holiday, Special Leave, and LWP requests will appear here."
                />
              ) : (
                <Table
                  headers={[
                    'Employee',
                    'AL Category',
                    'Dates & Days',
                    'Proof',
                    'Reason',
                    'Status',
                    'Actions',
                  ]}
                >
                  {approvalQueueLeaveRequests
                    .filter((r) => isLeaveInSection(r, 'AL'))
                    .map((req) => (
                      <tr key={req.id}>
                        <td className="px-3 py-2.5 text-xs font-bold">
                          {req.employeeName}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant="info">{req.leaveType}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-xs font-mono">
                          {req.startDate} → {req.endDate} ({req.days}d)
                        </td>
                        <td className="px-3 py-2.5">
                          {req.proofDataUrl ? (
                            <Button
                              size="xs"
                              variant="outline"
                              icon={<Eye className="w-3 h-3" />}
                              onClick={() => setPreviewLeaveProof(req)}
                            >
                              View Proof
                            </Button>
                          ) : (
                            <span className="text-[11px] text-neutral-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-neutral-600">
                          {req.reason}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={
                              req.status === 'Approved'
                                ? 'success'
                                : req.status === 'Rejected'
                                ? 'danger'
                                : req.status === 'Withdrawn'
                                ? 'neutral'
                                : 'warning'
                            }
                          >
                            {req.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          {req.status === 'Pending' ? (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="xs"
                                variant="success"
                                onClick={() =>
                                  handleReviewLeave(req, 'Approved')
                                }
                              >
                                Approve
                              </Button>
                              <Button
                                size="xs"
                                variant="danger"
                                onClick={() =>
                                  handleReviewLeave(req, 'Rejected')
                                }
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-neutral-400">
                              {req.reviewedBy}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                </Table>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 4: WORK FROM HOME (WFH)                                       */}
      {/* ===================================================================== */}
      {activeSection === 'WFH' && (
        <div className="space-y-5">
          <Card
            title="Section 4: Work From Home (WFH) — Monthly Quota & Approval Tracker"
            subtitle={`Policy: Maximum ${maxWfhPerMonth} WFH days per employee per calendar month. Approved WFH is recorded separately from EL, CSL, and AL and does NOT deduct from any leave balance.`}
            action={
              <Button
                variant="primary"
                size="sm"
                icon={<Plus className="w-4 h-4" />}
                disabled={myWfhMonthStats.remainingThisMonth <= 0}
                onClick={() => {
                  setWfhError('');
                  setWfhModalOpen(true);
                }}
              >
                Apply for Work From Home (WFH)
              </Button>
            }
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 mb-5">
              <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl">
                <div className="text-xs font-bold text-indigo-800">
                  WFH Days Used This Month ({currentMonthKey})
                </div>
                <div className="text-2xl font-extrabold font-mono text-indigo-900 mt-1">
                  {myWfhMonthStats.usedThisMonth} / {maxWfhPerMonth} d
                </div>
              </div>

              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl">
                <div className="text-xs font-bold text-emerald-800">
                  Remaining WFH Days This Month
                </div>
                <div className="text-2xl font-extrabold font-mono text-emerald-900 mt-1">
                  {myWfhMonthStats.remainingThisMonth} d
                </div>
              </div>

              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl">
                <div className="text-xs font-bold text-amber-800">
                  Pending WFH Applications
                </div>
                <div className="text-2xl font-extrabold font-mono text-amber-900 mt-1">
                  {myWfhMonthStats.pendingCount}{' '}
                  <span className="text-xs font-normal">
                    ({myWfhMonthStats.pendingDaysThisMonth}d)
                  </span>
                </div>
              </div>

              <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-xl">
                <div className="text-xs font-bold text-sky-800">
                  Approved WFH Applications
                </div>
                <div className="text-2xl font-extrabold font-mono text-sky-900 mt-1">
                  {myWfhMonthStats.approvedCount}
                </div>
                <div className="text-[10px] text-sky-700">
                  0 leave balance deducted
                </div>
              </div>
            </div>

            {/* My WFH Application History */}
            <h4 className="text-xs font-bold uppercase text-neutral-500 mb-2">
              My Work From Home (WFH) Application History
            </h4>
            {myWfhRequests.length === 0 ? (
              <EmptyState
                title="No Work From Home Applications Yet"
                description={`You can apply for up to ${maxWfhPerMonth} WFH days per calendar month without deducting from your leave balances.`}
              />
            ) : (
              <Table
                headers={[
                  'Month',
                  'WFH Dates & Days',
                  'Approval from Manager',
                  'Reason / Comment',
                  'Leave Deduction',
                  'Status',
                  'Reviewed By',
                  'Actions',
                ]}
              >
                {myWfhRequests.map((w) => (
                  <tr key={w.id} className="hover:bg-neutral-50">
                    <td className="px-3 py-2.5 text-xs font-mono font-bold">
                      {w.monthKey}
                    </td>
                    <td className="px-3 py-2.5 text-xs font-mono">
                      <div>
                        {w.startDate} → {w.endDate} ({w.days}d)
                      </div>
                      {(w.isHalfDay || w.days === 0.5) && (
                        <Badge variant="info" className="mt-1">
                          Half Day WFH
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {w.managerApprovalDataUrl ? (
                        <Button
                          size="xs"
                          variant="outline"
                          icon={<Eye className="w-3 h-3" />}
                          onClick={() => setPreviewWfhApproval(w)}
                        >
                          View Screenshot
                        </Button>
                      ) : (
                        <span className="text-[11px] text-neutral-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-neutral-600">
                      {w.reason || '-'}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge variant="neutral">0 Days (Separate WFH)</Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant={
                          w.status === 'Approved'
                            ? 'success'
                            : w.status === 'Rejected'
                            ? 'danger'
                            : w.status === 'Withdrawn'
                            ? 'neutral'
                            : 'warning'
                        }
                      >
                        {w.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-neutral-500">
                      {w.status === 'Withdrawn'
                        ? 'Withdrawn by employee'
                        : w.reviewedBy || 'Pending Manager / Admin'}
                    </td>
                    <td className="px-3 py-2.5">
                      {isPendingStatus(w.status) ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          icon={<RotateCcw className="w-3 h-3" />}
                          onClick={() => handleWithdrawWfh(w)}
                        >
                          Withdraw
                        </Button>
                      ) : w.status === 'Approved' ? (
                        <span className="text-[11px] text-neutral-400">
                          Approved (Cannot withdraw)
                        </span>
                      ) : (
                        <span className="text-[11px] text-neutral-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>

          {/* Manager / Admin WFH Approval Queue */}
          {canAccessApprovalQueue && (
            <Card
              title="Work From Home (WFH) Manager / Admin Approval Queue"
              subtitle="Approve or reject employee WFH applications."
            >
              {approvalQueueWfhRequests.length === 0 ? (
                <EmptyState
                  title="No WFH Requests in Approval Queue"
                  description="Employee WFH requests will appear here for Manager / Admin approval."
                />
              ) : (
                <Table
                  headers={[
                    'Employee',
                    'Month',
                    'WFH Dates & Days',
                    'Approval from Manager',
                    'Reason / Comment',
                    'Status',
                    'Actions',
                  ]}
                >
                  {approvalQueueWfhRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-neutral-50">
                      <td className="px-3 py-2.5 text-xs font-bold">
                        {req.employeeName}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono">
                        {req.monthKey}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono">
                        <div>
                          {req.startDate} → {req.endDate} ({req.days}d)
                        </div>
                        {(req.isHalfDay || req.days === 0.5) && (
                          <Badge variant="info" className="mt-1">
                            Half Day WFH
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {req.managerApprovalDataUrl ? (
                          <Button
                            size="xs"
                            variant="outline"
                            icon={<Eye className="w-3 h-3" />}
                            onClick={() => setPreviewWfhApproval(req)}
                          >
                            View Screenshot
                          </Button>
                        ) : (
                          <span className="text-[11px] text-neutral-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-neutral-600">
                        {req.reason || '-'}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={
                            req.status === 'Approved'
                              ? 'success'
                              : req.status === 'Rejected'
                              ? 'danger'
                              : 'warning'
                          }
                        >
                          {req.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        {req.status === 'Pending' ? (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="success"
                              onClick={() => handleReviewWfh(req, 'Approved')}
                            >
                              Approve WFH
                            </Button>
                            <Button
                              size="xs"
                              variant="danger"
                              onClick={() => handleReviewWfh(req, 'Rejected')}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-neutral-400">
                            {req.reviewedBy}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* ADMIN SECTION 2.4: ADD EXISTING / OPENING LEAVE BALANCES              */}
      {/* ===================================================================== */}
      {activeSection === 'ADMIN_OPENING' && isAdmin && (
        <div className="space-y-6">
          <Card
            title="Admin Option — Add Existing Employee Leave Balances (Opening Leave Balance)"
            subtitle="Enter accumulated opening balances for EL, CSL, and AL by leave type with effective date and remark. Recorded separately as Opening Balances in the transaction history without overwriting existing records or duplicating monthly credits."
          >
            <form
              onSubmit={handleSaveSingleOpeningBalance}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    Select Employee *
                  </label>
                  <select
                    value={openingEmpId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setOpeningEmpId(id);
                      const existing = openingBalances.find(
                        (o) => o.employeeId === id
                      );
                      const empBal = leaveBalances.find(
                        (b) => b.employeeId === id
                      );
                      setOpeningElInput(
                        existing?.openingEL ?? empBal?.elOpeningBalance ?? 0
                      );
                      setOpeningCslInput(
                        existing?.openingCSL ?? empBal?.cslOpeningBalance ?? 0
                      );
                      if (existing?.openingAL) {
                        setOpeningAlInputs({
                          ...existing.openingAL,
                          'Carryforward Leaves':
                            existing.openingAL['Carryforward Leaves'] ?? 0,
                          'Leaves Deducted':
                            existing.openingAL['Leaves Deducted'] ?? 0,
                        });
                      } else {
                        setOpeningAlInputs((prev) => ({
                          ...prev,
                          'Carryforward Leaves': 0,
                          'Leaves Deducted': 0,
                        }));
                      }
                    }}
                    className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.ecode}) — {emp.department}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-sky-800 mb-1">
                    Existing / Opening EL Balance *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    required
                    value={openingElInput}
                    onChange={(e) => setOpeningElInput(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono font-bold border border-neutral-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-emerald-800 mb-1">
                    Existing / Opening CSL Balance *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    required
                    value={openingCslInput}
                    onChange={(e) => setOpeningCslInput(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono font-bold border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Existing AL Balances by Leave Type */}
              <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl">
                <div className="text-xs font-bold text-neutral-800 mb-2">
                  Existing Additional Leave (AL) Balances by Leave Type
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
                  {alTypes
                    .filter((a) => a.isActive)
                    .map((al) => (
                      <div key={al.id}>
                        <label className="block text-[11px] font-bold text-neutral-600 mb-1 truncate">
                          {al.code}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={
                            openingAlInputs[al.code] ??
                            al.annualAllocationDays
                          }
                          onChange={(e) =>
                            setOpeningAlInputs((prev) => ({
                              ...prev,
                              [al.code]: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 text-xs font-mono border border-neutral-300 rounded-lg bg-white"
                        />
                      </div>
                    ))}
                  <div>
                    <label
                      className="block text-[11px] font-bold text-sky-800 mb-1 truncate"
                      title="Carryforward Leaves tracked under Additional Leaves (NOT added to EL)"
                    >
                      Carryforward Leaves
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={openingAlInputs['Carryforward Leaves'] ?? 0}
                      onChange={(e) =>
                        setOpeningAlInputs((prev) => ({
                          ...prev,
                          'Carryforward Leaves': Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-bold border border-sky-300 rounded-lg bg-white text-sky-900"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[11px] font-bold text-rose-800 mb-1 truncate"
                      title="Leaves deducted from Carryforward Leaves"
                    >
                      Leaves Deducted
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={openingAlInputs['Leaves Deducted'] ?? 0}
                      onChange={(e) =>
                        setOpeningAlInputs((prev) => ({
                          ...prev,
                          'Leaves Deducted': Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-bold border border-rose-300 rounded-lg bg-white text-rose-900"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[11px] font-bold text-emerald-800 mb-1 truncate"
                      title="Additional Leaves = Carryforward Leaves − Leaves Deducted"
                    >
                      Additional Leaves
                    </label>
                    <input
                      type="number"
                      readOnly
                      value={
                        Math.round(
                          ((Number(openingAlInputs['Carryforward Leaves']) || 0) -
                            (Number(openingAlInputs['Leaves Deducted']) || 0)) *
                            100
                        ) / 100
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-bold border border-emerald-300 rounded-lg bg-emerald-50 text-emerald-900"
                    />
                    <div className="text-[10px] text-emerald-700 mt-0.5 font-medium">
                      Carryforward − Deducted
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    Effective Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={openingEffectiveDate}
                    onChange={(e) => setOpeningEffectiveDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    Description / Remark (Optional)
                  </label>
                  <input
                    type="text"
                    value={openingRemark}
                    onChange={(e) => setOpeningRemark(e.target.value)}
                    placeholder="e.g. Pre-migration accumulated leave balance"
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>

                <div>
                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full"
                    icon={<CheckCircle2 className="w-4 h-4" />}
                  >
                    Save Opening Leave Balance
                  </Button>
                </div>
              </div>
            </form>
          </Card>

          {/* Bulk CSV / Excel Upload for Opening Leave Balances */}
          <Card
            title={
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>
                  Bulk Upload Existing Leave Balances (CSV / Excel Compatible)
                </span>
              </div>
            }
            subtitle="Format: ECode, Opening_EL, Opening_CSL, Opening_CompOff, EffectiveDate, Remark"
          >
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-neutral-600 font-mono">
                  Example:{' '}
                  <code>
                    #GSL014, 6.5, 3.0, 2, 2026-11-01, Migrated from previous
                    HRMS
                  </code>
                </span>
                <label className="px-3 py-1.5 text-xs font-bold bg-neutral-100 border border-neutral-300 rounded-lg cursor-pointer hover:bg-neutral-200">
                  Upload .CSV File
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <textarea
                rows={4}
                value={csvBulkText}
                onChange={(e) => setCsvBulkText(e.target.value)}
                placeholder={`ECode,Opening_EL,Opening_CSL,Opening_CompOff,EffectiveDate,Remark\n#GSL014,6.5,3.0,2,2026-11-01,Opening balance migration\n#GSL002,4.5,2.0,2,2026-11-01,Opening balance migration`}
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
              />
              <div className="flex justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Upload className="w-4 h-4" />}
                  onClick={handleBulkCsvUploadOpeningBalances}
                >
                  Import Bulk Opening Leave Balances
                </Button>
              </div>
            </div>
          </Card>

          {/* Opening Leave Balance Audit Registry */}
          <Card
            title="Opening Leave Balances Audit Log (showup_opening_leave_balances)"
            subtitle="Complete record of opening balances added or modified by Admin."
          >
            {openingBalances.length === 0 ? (
              <EmptyState
                title="No Opening Leave Balances Added Yet"
                description="Use the form or bulk CSV importer above to enter pre-existing employee leave balances."
              />
            ) : (
              <Table
                headers={[
                  'Employee',
                  'Opening EL',
                  'Opening CSL',
                  'Effective Date',
                  'Remark',
                  'Added / Modified By',
                  'Timestamp',
                ]}
              >
                {openingBalances.map((ob) => (
                  <tr key={ob.id} className="hover:bg-neutral-50">
                    <td className="px-3 py-2.5 text-xs font-bold">
                      {ob.employeeName} ({ob.employeeEcode})
                    </td>
                    <td className="px-3 py-2.5 text-xs font-mono font-bold text-sky-800">
                      {ob.openingEL} d
                    </td>
                    <td className="px-3 py-2.5 text-xs font-mono font-bold text-emerald-800">
                      {ob.openingCSL} d
                    </td>
                    <td className="px-3 py-2.5 text-xs font-mono">
                      {ob.effectiveDate}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-neutral-600">
                      {ob.remark}
                    </td>
                    <td className="px-3 py-2.5 text-xs font-semibold">
                      {ob.addedBy}
                    </td>
                    <td className="px-3 py-2.5 text-xs font-mono text-neutral-500">
                      {new Date(ob.updatedAt || ob.addedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      )}

      {/* UNIFIED MANAGER / ADMIN TEAM LEAVE & WFH APPROVAL QUEUE */}
      {activeSection === 'TEAM_APPROVALS' && canAccessApprovalQueue && (
        <div className="space-y-5">
          {/* Reporting Scope & Status Filter Card */}
          <Card
            title={
              isAdmin
                ? 'All Organization Leave & WFH Requests (Admin View)'
                : 'Direct Reports Leave & WFH Requests (Manager View)'
            }
            subtitle={
              isAdmin
                ? 'Includes all pending, previously submitted, approved, and rejected leave applications across every leave category.'
                : 'Strictly linked to your reporting hierarchy: displays all pending (including previously submitted) and past leave/WFH requests from your direct reports only.'
            }
            action={
              <div className="flex flex-wrap items-center gap-1.5">
                {(['Pending', 'ALL', 'Approved', 'Rejected'] as const).map((statusOpt) => (
                  <button
                    key={statusOpt}
                    type="button"
                    onClick={() => setTeamApprovalStatusFilter(statusOpt)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      teamApprovalStatusFilter === statusOpt
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    {statusOpt === 'ALL'
                      ? `All (${approvalQueueLeaveRequests.length + approvalQueueWfhRequests.length})`
                      : statusOpt === 'Pending'
                      ? `Pending (${totalPendingTeamCount})`
                      : statusOpt}
                  </button>
                ))}
              </div>
            }
          >
            {!isAdmin && (
              <div className="mb-4 p-3 rounded-lg bg-neutral-50 border border-neutral-200 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-neutral-700">
                  Your Direct Reports ({directReports.length}):
                </span>
                {directReports.length === 0 ? (
                  <span className="text-neutral-500">
                    No employees are currently assigned with you as their Reporting Manager.
                  </span>
                ) : (
                  directReports.map((dr) => (
                    <Badge key={dr.id} variant="neutral">
                      {dr.name} ({dr.ecode})
                    </Badge>
                  ))
                )}
              </div>
            )}

            {filteredTeamLeaveRequests.length === 0 ? (
              <EmptyState
                title={
                  teamApprovalStatusFilter === 'Pending'
                    ? 'No Pending Team Leave Requests'
                    : 'No Team Leave Requests Match This Filter'
                }
                description={
                  isAdmin
                    ? 'All leave requests across EL, CSL, and AL matching this filter will appear here.'
                    : 'Leave requests submitted by your direct reports (including any previously applied pending requests) will appear here.'
                }
              />
            ) : (
              <Table
                headers={[
                  'Employee',
                  'Leave Type',
                  'Dates & Days',
                  'Applied On',
                  'Reason',
                  'Collision Check',
                  'Status',
                  'Actions',
                ]}
              >
                {filteredTeamLeaveRequests.map((req) => {
                  const empRec = employees.find(
                    (e) =>
                      PermissionsService.normalizeEmpId(e.id) ===
                        PermissionsService.normalizeEmpId(req.employeeId) ||
                      PermissionsService.normalizeEmpId(e.ecode) ===
                        PermissionsService.normalizeEmpId(req.employeeId)
                  );
                  const collisions = PolicyEngine.detectLeaveCollisions(
                    req,
                    approvalQueueLeaveRequests
                  );
                  const reqIsPending = isPendingStatus(req.status);
                  return (
                    <tr key={req.id} className="hover:bg-neutral-50">
                      <td className="px-3 py-2.5 text-xs">
                        <div className="font-bold text-neutral-900">
                          {req.employeeName || empRec?.name || req.employeeId}
                        </div>
                        <div className="text-[11px] text-neutral-500 font-mono">
                          {empRec?.ecode || req.employeeId}
                          {empRec?.department ? ` • ${empRec.department}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge variant="info">{req.leaveType}</Badge>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono">
                        {req.startDate} → {req.endDate} ({req.days}d)
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono text-neutral-500">
                        {req.appliedAt
                          ? new Date(req.appliedAt).toLocaleDateString()
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-neutral-600 max-w-xs">
                        <div>{req.reason || '—'}</div>
                        {req.proofDataUrl && (
                          <Button
                            size="xs"
                            variant="outline"
                            icon={<Eye className="w-3 h-3" />}
                            onClick={() => setPreviewLeaveProof(req)}
                            className="mt-1"
                          >
                            View Proof
                          </Button>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {collisions.length > 0 ? (
                          <Badge variant="warning">
                            Overlaps: {collisions.map((c) => c.employeeName).join(', ')}
                          </Badge>
                        ) : (
                          <Badge variant="success">No Overlap</Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={
                            req.status === 'Approved'
                              ? 'success'
                              : req.status === 'Rejected'
                              ? 'danger'
                              : 'warning'
                          }
                        >
                          {req.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        {reqIsPending ? (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="success"
                              onClick={() => handleReviewLeave(req, 'Approved')}
                            >
                              Approve
                            </Button>
                            <Button
                              size="xs"
                              variant="danger"
                              onClick={() => handleReviewLeave(req, 'Rejected')}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-neutral-400">
                            {req.reviewedBy || 'Reviewed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>

          {/* Direct Reports WFH Requests */}
          <Card
            title={
              isAdmin
                ? 'Work From Home (WFH) Requests — Organization Queue'
                : 'Work From Home (WFH) Requests — Direct Reports'
            }
            subtitle="Approve or reject Work From Home requests submitted by your team."
          >
            {filteredTeamWfhRequests.length === 0 ? (
              <EmptyState
                title="No WFH Requests Match This Filter"
                description="WFH requests submitted by your direct reports will appear here."
              />
            ) : (
              <Table
                headers={[
                  'Employee',
                  'Dates & Days',
                  'Approval from Manager',
                  'Applied On',
                  'Reason',
                  'Status',
                  'Actions',
                ]}
              >
                {filteredTeamWfhRequests.map((req) => {
                  const reqIsPending = isPendingStatus(req.status);
                  return (
                    <tr key={req.id} className="hover:bg-neutral-50">
                      <td className="px-3 py-2.5 text-xs font-bold text-neutral-900">
                        {req.employeeName}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono">
                        <div>
                          {req.startDate} → {req.endDate} ({req.days}d)
                        </div>
                        {(req.isHalfDay || req.days === 0.5) && (
                          <Badge variant="info" className="mt-1">
                            Half Day WFH
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {req.managerApprovalDataUrl ? (
                          <Button
                            size="xs"
                            variant="outline"
                            icon={<Eye className="w-3 h-3" />}
                            onClick={() => setPreviewWfhApproval(req)}
                          >
                            View Screenshot
                          </Button>
                        ) : (
                          <span className="text-[11px] text-neutral-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono text-neutral-500">
                        {req.appliedAt
                          ? new Date(req.appliedAt).toLocaleDateString()
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-neutral-600">
                        {req.reason || '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={
                            req.status === 'Approved'
                              ? 'success'
                              : req.status === 'Rejected'
                              ? 'danger'
                              : 'warning'
                          }
                        >
                          {req.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        {reqIsPending ? (
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="xs"
                              variant="success"
                              onClick={() => handleReviewWfh(req, 'Approved')}
                            >
                              Approve
                            </Button>
                            <Button
                              size="xs"
                              variant="danger"
                              onClick={() => handleReviewWfh(req, 'Rejected')}
                            >
                              Reject
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-neutral-400">
                            {req.reviewedBy || 'Reviewed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>
        </div>
      )}

      {/* Personal Leave Applications Across EL, CSL, AL */}
      {activeSection !== 'WFH' &&
        activeSection !== 'ADMIN_OPENING' &&
        activeSection !== 'TEAM_APPROVALS' && (
        <Card
          title={`My Submitted ${
            activeSection === 'EL'
              ? 'Earned Leave (EL)'
              : activeSection === 'CSL'
              ? 'Casual/Sick Leave (CSL)'
              : 'Additional Leave (AL)'
          } Applications`}
          subtitle="Track your personal leave requests and approval status."
        >
          {myOwnLeaveRequests.filter((r) => isLeaveInSection(r, activeSection))
            .length === 0 ? (
            <EmptyState
              title={`No ${activeSection} Leave Applications Submitted`}
              description="Click the Apply button above to submit a new application."
            />
          ) : (
            <Table
              headers={[
                'Category',
                'Date Range & Days',
                'Reason',
                ...(activeSection === 'AL' ? ['Proof'] : []),
                'Status',
                'Review Details',
                'Actions',
              ]}
            >
              {myOwnLeaveRequests
                .filter((r) => isLeaveInSection(r, activeSection))
                .map((req) => (
                  <tr key={req.id} className="hover:bg-neutral-50">
                    <td className="px-4 py-3">
                      <Badge variant="info">{req.leaveType}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {req.startDate} → {req.endDate} ({req.days}d)
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-600">
                      {req.reason}
                    </td>
                    {activeSection === 'AL' && (
                      <td className="px-4 py-3">
                        {req.proofDataUrl ? (
                          <Button
                            size="xs"
                            variant="outline"
                            icon={<Eye className="w-3 h-3" />}
                            onClick={() => setPreviewLeaveProof(req)}
                          >
                            View Proof
                          </Button>
                        ) : (
                          <span className="text-[11px] text-neutral-400">—</span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          req.status === 'Approved'
                            ? 'success'
                            : req.status === 'Rejected'
                            ? 'danger'
                            : req.status === 'Withdrawn'
                            ? 'neutral'
                            : 'warning'
                        }
                      >
                        {req.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-500">
                      {req.status === 'Pending'
                        ? 'Pending Manager / Admin Approval'
                        : req.status === 'Withdrawn'
                        ? 'Withdrawn by you'
                        : `Reviewed by ${req.reviewedBy || 'Manager'}`}
                    </td>
                    <td className="px-4 py-3">
                      {isPendingStatus(req.status) ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          icon={<RotateCcw className="w-3 h-3" />}
                          onClick={() => handleWithdrawLeave(req)}
                        >
                          Withdraw
                        </Button>
                      ) : req.status === 'Approved' ? (
                        <span className="text-[11px] text-neutral-400">
                          Approved (Cannot withdraw)
                        </span>
                      ) : (
                        <span className="text-[11px] text-neutral-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
            </Table>
          )}
        </Card>
      )}

      {/* MODAL: Apply for EL, CSL, or AL */}
      <Modal
        isOpen={applyModalOpen}
        onClose={() => setApplyModalOpen(false)}
        size="md"
        title={
          applySection === 'EL'
            ? 'Apply for Earned Leave (EL)'
            : applySection === 'CSL'
            ? 'Apply for Casual/Sick Leave (CSL)'
            : 'Apply for Additional Leave (AL)'
        }
        subtitle={
          applySection === 'EL'
            ? `Available EL: ${myLeaveSummary.el.available} days • Advance notice policy: ${policy.elAdvanceNoticeDays} days.`
            : applySection === 'CSL'
            ? `Available CSL: ${myLeaveSummary.csl.available} days • Accrues 1.0 day/month.`
            : 'Select the applicable Additional Leave (AL) type below.'
        }
      >
        <form onSubmit={handleSubmitLeaveApplication} className="space-y-4">
          {leaveError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{leaveError}</span>
            </div>
          )}

          {applySection === 'AL' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Additional Leave (AL) Type *
                </label>
                <select
                  value={selectedAlType}
                  onChange={(e) => setSelectedAlType(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="Additional Leaves">
                    Additional Leaves ({Math.max(0, myAlCarryForwardSummary.additionalLeaves)} day(s) available)
                  </option>
                  {alTypes
                    .filter((a) => a.isActive)
                    .map((al) => {
                      const info = getAlTypeBalanceInfo(currentEmployee.id, al);
                      return (
                        <option key={al.id} value={al.code}>
                          {al.name} ({info.available} day(s) available)
                        </option>
                      );
                    })}
                </select>
              </div>

              {/* Compulsory Proof Screenshot Attachment (same pattern as WFH) */}
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Proof Screenshot / Document *{' '}
                  <span className="text-rose-600 font-semibold">(Compulsory)</span>
                </label>
                <input
                  type="file"
                  required
                  accept="image/*,.png,.jpg,.jpeg,.webp,.pdf"
                  onChange={handleAlProofFileSelect}
                  className="w-full text-xs border border-neutral-300 rounded-lg p-2 bg-neutral-50"
                />
                <p className="text-[11px] text-neutral-500 mt-1">
                  Attach a screenshot or supporting proof for your Additional Leave request (PNG, JPG, JPEG, WEBP, or PDF — max 5 MB).
                </p>
                {alProofFile && alProofDataUrl && (
                  <div className="mt-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center gap-3">
                    {alProofFile.type.startsWith('image/') && (
                      <img
                        src={alProofDataUrl}
                        alt="Proof preview"
                        className="w-12 h-12 object-cover rounded border border-emerald-300 shrink-0"
                      />
                    )}
                    <div className="text-xs text-emerald-900 min-w-0">
                      <div className="font-bold truncate">{alProofFile.name}</div>
                      <div className="text-[11px] text-emerald-700">
                        {Math.max(1, Math.round(alProofFile.size / 1024))} KB • Attached
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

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

          {leaveStart === leaveEnd && (
            <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isHalfDayLeave}
                onChange={(e) => setIsHalfDayLeave(e.target.checked)}
              />
              <span>Apply for Half-Day Leave (0.5 day)</span>
            </label>
          )}

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Reason for Leave *
            </label>
            <textarea
              rows={2}
              required
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              placeholder="Provide reason for leave application..."
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setApplyModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Submit Application
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Apply for Work From Home (WFH) */}
      <Modal
        isOpen={wfhModalOpen}
        onClose={() => setWfhModalOpen(false)}
        size="md"
        title="Apply for Work From Home (WFH)"
        subtitle={`Monthly WFH Limit: ${maxWfhPerMonth} days/month • Remaining this month: ${myWfhMonthStats.remainingThisMonth} day(s) • Does not deduct from leave balance.`}
      >
        <form onSubmit={handleSubmitWfhRequest} className="space-y-4">
          {wfhError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 font-medium flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{wfhError}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                WFH Start Date *
              </label>
              <input
                type="date"
                required
                value={wfhStart}
                onChange={(e) => {
                  setWfhStart(e.target.value);
                  if (wfhIsHalfDay || wfhEnd < e.target.value) {
                    setWfhEnd(e.target.value);
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                WFH End Date *
              </label>
              <input
                type="date"
                required
                disabled={wfhIsHalfDay}
                value={wfhIsHalfDay ? wfhStart : wfhEnd}
                onChange={(e) => {
                  setWfhEnd(e.target.value);
                  if (e.target.value !== wfhStart) setWfhIsHalfDay(false);
                }}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100"
              />
            </div>
          </div>

          {/* Half Work From Home (0.5 Day) Option */}
          <label className="flex items-center gap-2.5 p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-200 cursor-pointer">
            <input
              type="checkbox"
              checked={wfhIsHalfDay}
              onChange={(e) => {
                const checked = e.target.checked;
                setWfhIsHalfDay(checked);
                if (checked) {
                  setWfhEnd(wfhStart);
                }
              }}
              className="w-4 h-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
            />
            <div className="text-xs">
              <span className="font-bold text-indigo-950">
                Apply for Half Work From Home (0.5 Day)
              </span>
              <span className="block text-[11px] text-indigo-700">
                Counts as 0.5 day toward your monthly {maxWfhPerMonth}-day WFH allowance.
              </span>
            </div>
          </label>

          {/* Compulsory Attachment: Approval from Manager */}
          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Approval from Manager (Screenshot) *{' '}
              <span className="text-rose-600 font-semibold">(Compulsory)</span>
            </label>
            <input
              type="file"
              required
              accept="image/*,.png,.jpg,.jpeg,.webp,.pdf"
              onChange={handleWfhApprovalFileSelect}
              className="w-full text-xs border border-neutral-300 rounded-lg p-2 bg-neutral-50"
            />
            <p className="text-[11px] text-neutral-500 mt-1">
              Attach a screenshot of your manager&apos;s WFH approval (PNG, JPG, JPEG, WEBP, or PDF — max 5 MB).
            </p>
            {wfhApprovalFile && wfhApprovalDataUrl && (
              <div className="mt-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center gap-3">
                {wfhApprovalFile.type.startsWith('image/') && (
                  <img
                    src={wfhApprovalDataUrl}
                    alt="Approval from Manager preview"
                    className="w-12 h-12 object-cover rounded border border-emerald-300 shrink-0"
                  />
                )}
                <div className="text-xs text-emerald-900 min-w-0">
                  <div className="font-bold truncate">{wfhApprovalFile.name}</div>
                  <div className="text-[11px] text-emerald-700">
                    {Math.max(1, Math.round(wfhApprovalFile.size / 1024))} KB • Attached
                  </div>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Reason / Comment (Optional)
            </label>
            <textarea
              rows={2}
              value={wfhReason}
              onChange={(e) => setWfhReason(e.target.value)}
              placeholder="Optional note or deliverables planned during WFH..."
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setWfhModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Submit WFH Request
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Preview WFH "Approval from Manager" Screenshot */}
      <Modal
        isOpen={Boolean(previewWfhApproval)}
        onClose={() => setPreviewWfhApproval(null)}
        size="lg"
        title="Approval from Manager — WFH Attachment"
        subtitle={
          previewWfhApproval
            ? `${previewWfhApproval.employeeName} • ${previewWfhApproval.startDate} to ${previewWfhApproval.endDate} (${previewWfhApproval.days}d)`
            : ''
        }
      >
        {previewWfhApproval && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-neutral-50 border border-neutral-200 rounded-lg p-3">
              <div className="font-mono text-neutral-700">
                {previewWfhApproval.managerApprovalFileName || 'approval_from_manager'}
                {previewWfhApproval.managerApprovalFileSizeKb
                  ? ` (${previewWfhApproval.managerApprovalFileSizeKb} KB)`
                  : ''}
              </div>
              {previewWfhApproval.managerApprovalDataUrl && (
                <a
                  href={previewWfhApproval.managerApprovalDataUrl}
                  download={
                    previewWfhApproval.managerApprovalFileName ||
                    `Approval_from_Manager_${previewWfhApproval.employeeName}.png`
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 text-white font-semibold text-xs hover:bg-neutral-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              )}
            </div>

            {previewWfhApproval.managerApprovalDataUrl?.startsWith('data:image/') ? (
              <div className="max-h-[65vh] overflow-auto rounded-lg border border-neutral-200 bg-neutral-100 p-2 flex justify-center">
                <img
                  src={previewWfhApproval.managerApprovalDataUrl}
                  alt="Approval from Manager"
                  className="max-w-full h-auto rounded"
                />
              </div>
            ) : previewWfhApproval.managerApprovalDataUrl ? (
              <div className="p-4 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900">
                This attachment is a non-image file (e.g., PDF). Click the{' '}
                <strong>Download</strong> button above to view it.
              </div>
            ) : null}
          </div>
        )}
      </Modal>

      {/* MODAL: Preview Additional Leave Proof Screenshot */}
      <Modal
        isOpen={Boolean(previewLeaveProof)}
        onClose={() => setPreviewLeaveProof(null)}
        size="lg"
        title="Additional Leave — Proof Attachment"
        subtitle={
          previewLeaveProof
            ? `${previewLeaveProof.employeeName} • ${previewLeaveProof.leaveType} • ${previewLeaveProof.startDate} to ${previewLeaveProof.endDate} (${previewLeaveProof.days}d)`
            : ''
        }
      >
        {previewLeaveProof && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs bg-neutral-50 border border-neutral-200 rounded-lg px-3 py-2">
              <span className="font-semibold text-neutral-700 truncate">
                {previewLeaveProof.proofFileName || 'proof_attachment'}
                {previewLeaveProof.proofFileSizeKb
                  ? ` (${previewLeaveProof.proofFileSizeKb} KB)`
                  : ''}
              </span>
              {previewLeaveProof.proofDataUrl && (
                <a
                  href={previewLeaveProof.proofDataUrl}
                  download={
                    previewLeaveProof.proofFileName ||
                    `Proof_${previewLeaveProof.employeeName}.png`
                  }
                  className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:underline shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              )}
            </div>
            {previewLeaveProof.proofDataUrl?.startsWith('data:image/') ? (
              <div className="border border-neutral-200 rounded-lg overflow-hidden bg-neutral-100 flex items-center justify-center max-h-[65vh]">
                <img
                  src={previewLeaveProof.proofDataUrl}
                  alt="Additional Leave proof"
                  className="max-h-[65vh] w-auto object-contain"
                />
              </div>
            ) : previewLeaveProof.proofDataUrl ? (
              <div className="p-4 text-xs text-neutral-600 bg-neutral-50 border border-neutral-200 rounded-lg">
                This attachment is a non-image file (e.g., PDF). Click the{' '}
                <strong>Download</strong> button above to view it.
              </div>
            ) : null}
          </div>
        )}
      </Modal>

      {/* MODAL: Admin Configure Additional Leave Type (AL) */}
      <Modal
        isOpen={alConfigModalOpen}
        onClose={() => setAlConfigModalOpen(false)}
        size="md"
        title={
          editingAlType
            ? `Configure Additional Leave Type — ${editingAlType.name}`
            : 'Add New Additional Leave (AL) Type'
        }
        subtitle="Define rules, eligibility, and leave allocation under Additional Leaves (AL)."
      >
        <form onSubmit={handleSaveAlTypeConfig} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Leave Code *
              </label>
              <input
                type="text"
                required
                value={alCodeInput}
                onChange={(e) => setAlCodeInput(e.target.value)}
                placeholder="e.g. Sabbatical / Study Leave"
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Allocation (Days / Year) *
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={alAllocInput}
                onChange={(e) => setAlAllocInput(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Full Display Name *
            </label>
            <input
              type="text"
              required
              value={alNameInput}
              onChange={(e) => setAlNameInput(e.target.value)}
              placeholder="e.g. Sabbatical Leave"
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Policy Description
            </label>
            <textarea
              rows={2}
              value={alDescInput}
              onChange={(e) => setAlDescInput(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Eligibility Rule
            </label>
            <input
              type="text"
              value={alEligibilityInput}
              onChange={(e) => setAlEligibilityInput(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAlConfigModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save AL Configuration
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
