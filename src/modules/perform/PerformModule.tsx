import React, { useState, useEffect } from 'react';
import {
  Target,
  Users,
  Award,
  Sliders,
  GitBranch,
  Printer,
  Send,
  CheckCircle2,
  RotateCcw,
  MessageSquare,
  Sparkles,
  GraduationCap,
  Lock,
  Eye,
  EyeOff,
  Save,
  Paperclip,
  Download,
  FileText,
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
  SEED_GRADE_CONFIG,
  SEED_PERFORM_LOCK,
  SEED_QUARTERLY_WEIGHTAGE_CONFIG,
} from '../../core/seedData';
import {
  MAX_SCORE,
  TARGET_VALUE_TYPES,
  resolveTargetValueType,
  formatTargetDisplay,
  isLegacyAutoPrefilledItem,
  getCleanSelfScore,
  getCleanManagerScore,
  getCleanCeoScore,
  formatScoreOutOf5,
  calculateRoleWeightedScore,
  calculateTotalWeightedScore,
  resolveLetterGrade,
} from './scoringEngine';
import {
  LifecycleEngine,
  LIFECYCLE_STAGES,
  getLifecycleLabel,
} from './lifecycleEngine';
import { ScorecardPrintView } from './ScorecardPrintView';
import { PerformOrgHierarchy } from './PerformOrgHierarchy';
import { InternEnablementTrack } from './InternEnablementTrack';
import { KpiAssignmentPanel } from './KpiAssignmentPanel';
import {
  AdminConfigTab,
  DEFAULT_PERFORMANCE_PILLARS,
} from './AdminConfigTab';
import type {
  Employee,
  Quarter,
  TargetValueType,
  PerformKpiMaster,
  PerformScorecard,
  PerformScorecardItem,
  PerformGradeConfig,
  PerformQuarterlyWeightageConfig,
  PerformLockConfig,
  PerformComment,
  PerformCommentAttachment,
  AppraisalLifecycleStatus,
} from '../../core/types';

export const PerformModule: React.FC<{
  currentEmployee: Employee;
  fiscalYear: string;
  quarter: Quarter;
  onQuarterChange?: (q: Quarter) => void;
}> = ({ currentEmployee, fiscalYear, quarter, onQuarterChange }) => {
  const { showToast } = useToast();

  const isIntern = PermissionsService.isIntern(currentEmployee);
  const isAdmin = PermissionsService.isAdmin(currentEmployee);
  const isCEO = PermissionsService.isCEO(currentEmployee);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const isManager =
    PermissionsService.isManager(currentEmployee) ||
    PermissionsService.getDirectReports(currentEmployee, employees).length > 0;

  const [activeTab, setActiveTab] = useState<string>(
    isIntern ? 'intern-track' : 'my-scorecard'
  );

  // Active quarter synced with top-bar quarter prop, plus draft-save prompt on switch
  const [selectedQuarter, setSelectedQuarter] = useState<Quarter>(quarter);
  useEffect(() => {
    setSelectedQuarter(quarter);
  }, [quarter]);

  const [kpiMasters, setKpiMasters] = useState<PerformKpiMaster[]>([]);
  const [scorecards, setScorecards] = useState<PerformScorecard[]>([]);
  const [gradeConfig, setGradeConfig] =
    useState<PerformGradeConfig>(SEED_GRADE_CONFIG);
  const [quarterlyWeights, setQuarterlyWeights] =
    useState<PerformQuarterlyWeightageConfig>(SEED_QUARTERLY_WEIGHTAGE_CONFIG);
  const [performLock, setPerformLock] =
    useState<PerformLockConfig>(SEED_PERFORM_LOCK);
  const [pillars, setPillars] = useState<string[]>(DEFAULT_PERFORMANCE_PILLARS);
  const [comments, setComments] = useState<PerformComment[]>([]);

  // Employee Self-Evaluation Local Draft State & Quarter Switch Confirmation
  const [selfDraftItems, setSelfDraftItems] = useState<
    PerformScorecardItem[] | null
  >(null);
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [pendingSwitchQuarter, setPendingSwitchQuarter] =
    useState<Quarter | null>(null);

  // Modals & Interactive States
  const [printScorecard, setPrintScorecard] = useState<PerformScorecard | null>(
    null
  );
  const [printViewerRole, setPrintViewerRole] = useState<
    'employee' | 'manager' | 'ceo' | 'admin'
  >('employee');
  const [managerStageFilter, setManagerStageFilter] = useState<string>('ALL');
  const [managerQuarterFilter, setManagerQuarterFilter] = useState<'ALL' | Quarter>('ALL');
  const [ceoQuarterFilter, setCeoQuarterFilter] = useState<'ALL' | Quarter>('ALL');
  const [reviewingScorecard, setReviewingScorecard] =
    useState<PerformScorecard | null>(null);
  const [reviewMode, setReviewMode] = useState<'manager' | 'ceo'>('manager');
  const [manager1on1Notes, setManager1on1Notes] = useState('');
  const [ceoCalibrationNotes, setCeoCalibrationNotes] = useState('');

  // Target Setting Modal
  const [targetModalSc, setTargetModalSc] = useState<PerformScorecard | null>(
    null
  );

  // Admin Override Modal
  const [overrideSc, setOverrideSc] = useState<PerformScorecard | null>(null);
  const [overrideTargetStage, setOverrideTargetStage] =
    useState<AppraisalLifecycleStatus>('Draft');
  const [overrideReason, setOverrideReason] = useState('');

  // Inline KPI Chat Modal
  const [activeChatKpi, setActiveChatKpi] = useState<{
    scorecardId: string;
    kpiId?: string;
    title: string;
  } | null>(null);
  const [newCommentText, setNewCommentText] = useState('');
  const [pendingChatAttachments, setPendingChatAttachments] = useState<
    PerformCommentAttachment[]
  >([]);
  const [postingComment, setPostingComment] = useState(false);

  useEffect(() => {
    const u1 = FirestoreEngine.subscribeCollection<Employee>(
      'employees',
      setEmployees
    );
    const u2 = FirestoreEngine.subscribeCollection<PerformKpiMaster>(
      'perform_kpi_masters',
      setKpiMasters
    );
    const u3 = FirestoreEngine.subscribeCollection<PerformScorecard>(
      'perform_scorecards',
      setScorecards
    );
    const u4 = FirestoreEngine.subscribeCollection<any>(
      'perform_config',
      (items) => {
        const foundGrade = items.find((i) => i.id === 'grade_cutoffs');
        if (foundGrade) setGradeConfig(foundGrade);
        const foundQw = items.find((i) => i.id === 'quarterly_weightage');
        if (foundQw) {
          setQuarterlyWeights({
            ...SEED_QUARTERLY_WEIGHTAGE_CONFIG,
            ...foundQw,
          });
        }
        const foundLock = items.find((i) => i.id === 'perform_lock');
        if (foundLock) setPerformLock(foundLock);
        const foundPillars = items.find((i) => i.id === 'performance_pillars');
        if (foundPillars && Array.isArray(foundPillars.pillars)) {
          setPillars(foundPillars.pillars);
        }
      }
    );
    const u5 = FirestoreEngine.subscribeCollection<PerformComment>(
      'perform_comments',
      setComments
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, []);

  const currentNormId = PermissionsService.normalizeEmpId(currentEmployee.id);
  const currentNormEcode = PermissionsService.normalizeEmpId(currentEmployee.ecode);
  const matchesCurrentEmployeeScorecard = (sc: PerformScorecard): boolean => {
    const scIdNorm = PermissionsService.normalizeEmpId(sc.employeeId);
    const scEcNorm = PermissionsService.normalizeEmpId(sc.employeeEcode);
    return (
      (scIdNorm !== '' && (scIdNorm === currentNormId || scIdNorm === currentNormEcode)) ||
      (scEcNorm !== '' && (scEcNorm === currentNormId || scEcNorm === currentNormEcode))
    );
  };

  // All released scorecards for the active fiscal year (across Q1–Q4)
  const fyReleasedScorecards = scorecards.filter(
    (sc) =>
      !sc.isAdminDraft &&
      sc.kpiReleased !== false &&
      sc.fiscalYear === fiscalYear
  );

  // Filter assigned & released scorecards for current fiscal cycle & selected quarter
  const cycleScorecards = fyReleasedScorecards.filter(
    (sc) => sc.quarter === selectedQuarter
  );

  const myScorecardId = `${currentEmployee.id}_${fiscalYear}_${selectedQuarter}`;
  const myScorecard =
    cycleScorecards.find((sc) => sc.id === myScorecardId) ||
    cycleScorecards.find((sc) => matchesCurrentEmployeeScorecard(sc));

  /**
   * Sanitizes scorecard items for Employee Self-Evaluation:
   * Strips any legacy auto-prefilled 100 scores / auto-generated justifications on Draft scorecards
   * so employees always enter their own 0–5 scores and justifications.
   */
  const sanitizeItemsForSelfEval = (
    sc: PerformScorecard
  ): PerformScorecardItem[] =>
    sc.items.map((item) => {
      if (isLegacyAutoPrefilledItem(item, sc.status)) {
        const isAutoJust =
          typeof item.selfJustification === 'string' &&
          (item.selfJustification.startsWith('Achieved benchmark target (') ||
            item.selfJustification.startsWith('Achieved performance score of '));
        return {
          ...item,
          actual: '',
          selfScore: null,
          selfScoreEntered: false,
          selfJustification: isAutoJust ? '' : item.selfJustification || '',
        };
      }
      return {
        ...item,
        selfScore: getCleanSelfScore(item, sc.status),
      };
    });

  // Sync local self-evaluation draft buffer whenever active scorecard changes (unless unsaved edits exist)
  useEffect(() => {
    if (!myScorecard) {
      setSelfDraftItems(null);
      setHasUnsavedDraft(false);
      return;
    }
    if (!hasUnsavedDraft) {
      setSelfDraftItems(sanitizeItemsForSelfEval(myScorecard));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myScorecard?.id, myScorecard?.updatedAt, myScorecard?.status]);

  // Reset unsaved flag when switching quarters after confirmation
  const applyQuarterSwitch = (nextQ: Quarter) => {
    setHasUnsavedDraft(false);
    setSelfDraftItems(null);
    setPendingSwitchQuarter(null);
    setSelectedQuarter(nextQ);
    onQuarterChange?.(nextQ);
  };

  /**
   * Quarter switcher guard: prompts employee to save their current quarter's
   * self-evaluation as a draft before switching to another quarter.
   */
  const requestQuarterSwitch = (nextQ: Quarter) => {
    if (nextQ === selectedQuarter) return;
    if (
      activeTab === 'my-scorecard' &&
      myScorecard &&
      myScorecard.status === 'Draft' &&
      hasUnsavedDraft
    ) {
      setPendingSwitchQuarter(nextQ);
      return;
    }
    applyQuarterSwitch(nextQ);
  };

  const handleUpdateSelfDraftItem = (
    kpiId: string,
    changes: Partial<PerformScorecardItem>
  ) => {
    setSelfDraftItems((prev) => {
      const base = prev || (myScorecard ? sanitizeItemsForSelfEval(myScorecard) : []);
      return base.map((item) =>
        item.kpiId === kpiId ? { ...item, ...changes } : item
      );
    });
    setHasUnsavedDraft(true);
  };

  /**
   * Persist employee's current quarter self-evaluation as a Draft in Supabase
   */
  const handleSaveSelfDraft = async (
    sc: PerformScorecard,
    itemsOverride?: PerformScorecardItem[],
    silent: boolean = false
  ): Promise<PerformScorecard | null> => {
    const itemsToSave =
      itemsOverride || selfDraftItems || sanitizeItemsForSelfEval(sc);
    setSavingDraft(true);
    try {
      const nowIso = new Date().toISOString();
      const selfWeighted = calculateRoleWeightedScore(
        itemsToSave,
        'self',
        'Draft'
      );
      const grade = resolveLetterGrade(selfWeighted, gradeConfig);
      const updated: PerformScorecard = {
        ...sc,
        items: itemsToSave,
        totalWeightedScore: selfWeighted,
        grade,
        draftSavedAt: nowIso,
        updatedAt: nowIso,
      };
      await FirestoreEngine.setDocument('perform_scorecards', sc.id, updated);
      await syncJustificationsToChat(updated, itemsToSave, 'employee');
      setHasUnsavedDraft(false);
      if (!silent) {
        showToast(
          'success',
          'Draft Saved',
          `Your ${fiscalYear} ${sc.quarter} self-evaluation draft has been saved.`
        );
      }
      return updated;
    } catch (err: any) {
      showToast(
        'error',
        'Draft Save Failed',
        err?.message || 'Could not save your draft.'
      );
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  /**
   * Initialize 15-KPI Scorecard for any non-intern employee (Levels 1 to 5)
   * Scores and achieved targets start blank (never prefilled with 100).
   */
  const initializeScorecardForEmployee = async (emp: Employee) => {
    if (emp.level === 0) {
      showToast(
        'info',
        'Intern Track Active',
        'Level 0 Interns use the Intern Enablement Track instead of the 15-KPI numerical scorecard.'
      );
      return;
    }
    const levelKpis = kpiMasters
      .filter((k) => k.level === emp.level)
      .sort((a, b) => a.id.localeCompare(b.id));

    if (levelKpis.length === 0) {
      showToast(
        'error',
        'KPI Catalog Not Ready',
        `No master KPIs found for Level ${emp.level}.`
      );
      return;
    }

    const items: PerformScorecardItem[] = levelKpis.map((k) => {
      const targetType = resolveTargetValueType(k);
      return {
        kpiId: k.id,
        title: k.title,
        description: k.description,
        category: k.category,
        target: k.target,
        targetType,
        showTarget: k.showTarget !== false,
        unit: targetType === 'Percentage' ? '%' : targetType === 'Text' ? '' : k.unit,
        weightage: k.weightage,
        actual: '',
        selfScore: null,
        managerScore: null,
        ceoScore: null,
        selfScoreEntered: false,
        selfJustification: '',
        managerComments: '',
      };
    });

    const newSc: PerformScorecard = {
      id: `${emp.id}_${fiscalYear}_${selectedQuarter}`,
      employeeId: emp.id,
      employeeName: emp.name,
      employeeEcode: emp.ecode,
      employeeLevel: emp.level,
      department: emp.department,
      reportingManagerId: emp.reportingManagerId || 'EMP-001',
      fiscalYear,
      quarter: selectedQuarter,
      status: 'Draft',
      kpiReleased: true,
      items,
      totalWeightedScore: 0,
      grade: 'D',
      updatedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument('perform_scorecards', newSc.id, newSc);
    await AuditService.log({
      action: 'SCORECARD_INITIALIZED',
      actor: currentEmployee,
      targetId: newSc.id,
      targetType: 'PerformScorecard',
      details: `Initialized 15-KPI scorecard for ${emp.name} (${emp.ecode}, Level ${emp.level}) for ${fiscalYear} ${selectedQuarter}.`,
    });
    showToast(
      'success',
      '15-KPI Scorecard Initialized',
      `Scorecard created for ${emp.name} (${fiscalYear} ${selectedQuarter}).`
    );
  };

  const handleUpdateScorecardItem = async (
    sc: PerformScorecard,
    kpiId: string,
    changes: Partial<PerformScorecardItem>
  ) => {
    const updatedItems = sc.items.map((item) => {
      if (item.kpiId !== kpiId) return item;
      return { ...item, ...changes };
    });

    const totalWeightedScore = calculateTotalWeightedScore(
      updatedItems,
      sc.status
    );
    const grade = resolveLetterGrade(totalWeightedScore, gradeConfig);

    const updatedSc: PerformScorecard = {
      ...sc,
      items: updatedItems,
      totalWeightedScore,
      grade,
      updatedAt: new Date().toISOString(),
    };

    if (reviewingScorecard?.id === updatedSc.id) {
      setReviewingScorecard(updatedSc);
    }
    if (targetModalSc?.id === updatedSc.id) {
      setTargetModalSc(updatedSc);
    }
    await FirestoreEngine.setDocument(
      'perform_scorecards',
      updatedSc.id,
      updatedSc
    );
  };

  /**
   * Stage 2 -> Stage 3: Employee submits from 'Draft' to 'Submitted to Manager'
   */
  const handleEmployeeSubmitToManager = async (sc: PerformScorecard) => {
    const workingItems = selfDraftItems || sanitizeItemsForSelfEval(sc);
    const candidateSc: PerformScorecard = { ...sc, items: workingItems };
    const check = LifecycleEngine.validateEmployeeSelfSubmission(candidateSc);
    if (!check.valid) {
      showToast('error', 'Self-Evaluation Incomplete', check.error);
      return;
    }

    const totalWeightedScore = calculateRoleWeightedScore(
      workingItems,
      'self',
      'Submitted to Manager'
    );
    const grade = resolveLetterGrade(totalWeightedScore, gradeConfig);
    const nowIso = new Date().toISOString();

    const updated: PerformScorecard = {
      ...sc,
      items: workingItems,
      status: 'Submitted to Manager',
      totalWeightedScore,
      grade,
      draftSavedAt: nowIso,
      updatedAt: nowIso,
    };

    await FirestoreEngine.setDocument('perform_scorecards', sc.id, updated);
    await syncJustificationsToChat(updated, workingItems, 'employee');
    setHasUnsavedDraft(false);
    await AuditService.log({
      action: 'SCORECARD_SUBMITTED_TO_MANAGER',
      actor: currentEmployee,
      targetId: sc.id,
      targetType: 'PerformScorecard',
      details: `${sc.employeeName} submitted ${sc.fiscalYear} ${sc.quarter} self-evaluation (${formatScoreOutOf5(totalWeightedScore)}) to manager.`,
    });

    const currentManager = PermissionsService.getReportingManager(
      currentEmployee,
      employees
    );
    const managerRecipientId = currentManager?.id || sc.reportingManagerId;
    if (managerRecipientId) {
      await NotificationService.create({
        recipientId: managerRecipientId,
        title: 'Quarterly Self-Evaluation Submitted',
        message: `${sc.employeeName} (${sc.employeeEcode}) submitted their ${fiscalYear} ${sc.quarter} KPI self-evaluation for Manager Review.`,
        route: '/perform',
        actorName: currentEmployee.name,
      });
    }

    showToast(
      'success',
      'Submitted to Manager',
      'Your quarterly self-evaluation has been submitted to your Reporting Manager for review.'
    );
  };

  /**
   * Manager saves review progress without submitting to CEO yet (remains hidden from employee)
   */
  const handleSaveManagerDraft = async (sc: PerformScorecard) => {
    const updated: PerformScorecard = {
      ...sc,
      manager1on1Notes: manager1on1Notes.trim() || sc.manager1on1Notes,
      updatedAt: new Date().toISOString(),
    };
    await FirestoreEngine.setDocument('perform_scorecards', sc.id, updated);
    await syncJustificationsToChat(updated, updated.items, 'manager');
    setReviewingScorecard(updated);
    showToast(
      'success',
      'Manager Review Saved',
      `Saved your review progress for ${sc.employeeName}. Not visible to employee.`
    );
  };

  /**
   * Stage 3 -> Stage 4: Manager completes review & submits to CEO ('Manager Review' = Submitted to CEO)
   */
  const handleCompleteManagerReview = async (sc: PerformScorecard) => {
    const check = LifecycleEngine.validateManagerSubmission(sc);
    if (!check.valid) {
      showToast('error', 'Manager Scores Incomplete', check.error);
      return;
    }

    const totalWeightedScore = calculateRoleWeightedScore(
      sc.items,
      'manager',
      'Manager Review'
    );
    const grade = resolveLetterGrade(totalWeightedScore, gradeConfig);

    const updated: PerformScorecard = {
      ...sc,
      status: 'Manager Review',
      totalWeightedScore,
      grade,
      manager1on1Notes: manager1on1Notes.trim() || sc.manager1on1Notes,
      updatedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument('perform_scorecards', sc.id, updated);
    await syncJustificationsToChat(updated, updated.items, 'manager');
    await AuditService.log({
      action: 'SCORECARD_MANAGER_REVIEWED',
      actor: currentEmployee,
      targetId: sc.id,
      targetType: 'PerformScorecard',
      details: `Manager ${currentEmployee.name} submitted ${sc.employeeName}'s ${sc.fiscalYear} ${sc.quarter} evaluation (${formatScoreOutOf5(totalWeightedScore)}) to CEO.`,
    });

    // Notify CEO(s)
    const ceos = employees.filter((e) => e.role === 'CEO' || e.role === 'Admin');
    for (const ceo of ceos) {
      if (ceo.id !== currentEmployee.id) {
        await NotificationService.create({
          recipientId: ceo.id,
          title: 'Manager KPI Review Submitted to CEO',
          message: `${currentEmployee.name} submitted ${sc.employeeName}'s ${sc.fiscalYear} ${sc.quarter} KPI evaluation for CEO Final Evaluation.`,
          route: '/perform',
          actorName: currentEmployee.name,
        });
      }
    }

    showToast(
      'success',
      'Submitted to CEO',
      `${sc.employeeName}'s quarterly evaluation has been submitted to the CEO for final evaluation.`
    );
    setReviewingScorecard(null);
  };

  /**
   * Stage 5: CEO saves final evaluation ('CEO Reviewed') — NOT yet visible to employee until CEO clicks "Release Final Score"
   */
  const handleCompleteCeoCalibration = async (sc: PerformScorecard) => {
    const check = LifecycleEngine.validateCeoSubmission(sc);
    if (!check.valid) {
      showToast('error', 'CEO Final Scores Incomplete', check.error);
      return;
    }

    const totalWeightedScore = calculateRoleWeightedScore(
      sc.items,
      'ceo',
      'CEO Reviewed'
    );
    const grade = resolveLetterGrade(totalWeightedScore, gradeConfig);

    const updated: PerformScorecard = {
      ...sc,
      status: 'CEO Reviewed',
      totalWeightedScore,
      grade,
      ceoCalibrationNotes:
        ceoCalibrationNotes.trim() || sc.ceoCalibrationNotes,
      updatedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument('perform_scorecards', sc.id, updated);
    await syncJustificationsToChat(updated, updated.items, 'ceo');
    await AuditService.log({
      action: 'SCORECARD_CEO_CALIBRATED',
      actor: currentEmployee,
      targetId: sc.id,
      targetType: 'PerformScorecard',
      details: `CEO final evaluation saved for ${sc.employeeName} (${sc.fiscalYear} ${sc.quarter}): ${formatScoreOutOf5(totalWeightedScore)} (Grade ${grade}). Pending Final Score Release.`,
    });

    showToast(
      'success',
      'CEO Final Evaluation Saved',
      `${sc.employeeName}'s final scores are saved (${formatScoreOutOf5(totalWeightedScore)}). Click "Release Final Score" when ready to make it visible to the employee.`
    );
    setReviewingScorecard(updated);
  };

  /**
   * Stage 6 -> Stage 7: CEO clicks "Release Final Score" ('Final Evaluation Released')
   * Makes final quarterly score visible to employee & includes it in Yearly KPI Calculation.
   */
  const handleFinalRelease = async (sc: PerformScorecard) => {
    const check = LifecycleEngine.validateCeoSubmission(sc);
    if (!check.valid) {
      showToast(
        'error',
        'Enter CEO Final Scores First',
        check.error
      );
      return;
    }

    const totalWeightedScore = calculateRoleWeightedScore(
      sc.items,
      'ceo',
      'Final Evaluation Released'
    );
    const grade = resolveLetterGrade(totalWeightedScore, gradeConfig);
    const nowIso = new Date().toISOString();

    const updated: PerformScorecard = {
      ...sc,
      status: 'Final Evaluation Released',
      totalWeightedScore,
      grade,
      ceoCalibrationNotes:
        ceoCalibrationNotes.trim() || sc.ceoCalibrationNotes,
      finalScoreReleasedAt: nowIso,
      finalScoreReleasedBy: currentEmployee.name,
      updatedAt: nowIso,
    };

    await FirestoreEngine.setDocument('perform_scorecards', sc.id, updated);
    await syncJustificationsToChat(updated, updated.items, 'ceo');
    await AuditService.log({
      action: 'SCORECARD_FINAL_RELEASED',
      actor: currentEmployee,
      targetId: sc.id,
      targetType: 'PerformScorecard',
      details: `Released final score for ${sc.employeeName} (${sc.employeeEcode}, ${sc.fiscalYear} ${sc.quarter}): ${formatScoreOutOf5(totalWeightedScore)} — Grade ${grade}.`,
    });

    await NotificationService.create({
      recipientId: sc.employeeId,
      title: 'Final Quarterly KPI Score Released',
      message: `Your ${sc.fiscalYear} ${sc.quarter} Final KPI Score (${formatScoreOutOf5(totalWeightedScore)}, Grade ${grade}) has been released by the CEO.`,
      route: '/perform',
      actorName: currentEmployee.name,
    });

    showToast(
      'success',
      'Final Score Released',
      `Final score (${formatScoreOutOf5(totalWeightedScore)}, Grade ${grade}) is now visible to ${sc.employeeName} and included in their yearly KPI calculation.`
    );
    if (reviewingScorecard?.id === sc.id) {
      setReviewingScorecard(null);
    }
  };

  /**
   * Admin Lifecycle Override with Mandatory Audit Logging
   */
  const handleAdminLifecycleOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideSc || !overrideReason.trim()) return;

    const totalWeightedScore = calculateTotalWeightedScore(
      overrideSc.items,
      overrideTargetStage
    );
    const grade = resolveLetterGrade(totalWeightedScore, gradeConfig);

    const updated: PerformScorecard = {
      ...overrideSc,
      status: overrideTargetStage,
      totalWeightedScore,
      grade,
      updatedAt: new Date().toISOString(),
    };

    await FirestoreEngine.setDocument(
      'perform_scorecards',
      overrideSc.id,
      updated
    );
    await AuditService.log({
      action: 'ADMIN_LIFECYCLE_STATE_OVERRIDE',
      actor: currentEmployee,
      targetId: overrideSc.id,
      targetType: 'PerformScorecard',
      details: `Admin overrode scorecard state for ${overrideSc.employeeName} from "${overrideSc.status}" to "${overrideTargetStage}". Reason: ${overrideReason.trim()}`,
    });

    showToast(
      'warning',
      'Lifecycle Override Executed',
      `Reverted/moved ${overrideSc.employeeName} to "${overrideTargetStage}".`
    );
    setOverrideSc(null);
    setOverrideReason('');
  };

  /**
   * Logs new or updated per-KPI justifications (Employee, Manager, or CEO) into that KPI's
   * chat thread (`perform_comments`) so the chat records every justification chronologically.
   */
  const syncJustificationsToChat = async (
    sc: PerformScorecard,
    items: PerformScorecardItem[],
    role: 'employee' | 'manager' | 'ceo'
  ) => {
    const entryType: PerformComment['entryType'] =
      role === 'employee'
        ? 'employee_justification'
        : role === 'manager'
        ? 'manager_justification'
        : 'ceo_justification';

    for (const item of items) {
      const rawText =
        role === 'employee'
          ? item.selfJustification
          : role === 'manager'
          ? item.managerComments
          : item.ceoComments;
      const trimmed = (rawText || '').trim();
      if (!trimmed) continue;

      const existingSameRole = comments
        .filter(
          (c) =>
            c.scorecardId === sc.id &&
            c.kpiId === item.kpiId &&
            c.entryType === entryType
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      if (existingSameRole[0]?.message.trim() === trimmed) {
        continue;
      }

      const c: PerformComment = {
        id: `just_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        scorecardId: sc.id,
        kpiId: item.kpiId,
        authorId: currentEmployee.id,
        authorName: currentEmployee.name,
        authorRole: currentEmployee.role,
        entryType,
        message: trimmed,
        createdAt: new Date().toISOString(),
      };
      await FirestoreEngine.setDocument('perform_comments', c.id, c);
    }
  };

  const MAX_CHAT_ATTACHMENT_BYTES = 650 * 1024; // 650 KB per file to stay well under Firestore 1MB doc limit

  const handleSelectChatAttachments = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const loaded: PerformCommentAttachment[] = [];
    for (const file of files) {
      if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
        showToast(
          'error',
          'Attachment Too Large',
          `"${file.name}" is ${Math.round(
            file.size / 1024
          )} KB. Maximum allowed size per chat attachment is 650 KB.`
        );
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      loaded.push({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl,
      });
    }

    if (loaded.length > 0) {
      setPendingChatAttachments((prev) => [...prev, ...loaded]);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChatKpi) return;
    const trimmed = newCommentText.trim();
    if (!trimmed && pendingChatAttachments.length === 0) return;

    setPostingComment(true);
    try {
      const c: PerformComment = {
        id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        scorecardId: activeChatKpi.scorecardId,
        kpiId: activeChatKpi.kpiId,
        authorId: currentEmployee.id,
        authorName: currentEmployee.name,
        authorRole: currentEmployee.role,
        entryType: 'comment',
        message:
          trimmed ||
          `Shared ${pendingChatAttachments.length} attachment${
            pendingChatAttachments.length === 1 ? '' : 's'
          }`,
        ...(pendingChatAttachments.length > 0
          ? { attachments: pendingChatAttachments }
          : {}),
        createdAt: new Date().toISOString(),
      };
      await FirestoreEngine.setDocument('perform_comments', c.id, c);
      setNewCommentText('');
      setPendingChatAttachments([]);
    } finally {
      setPostingComment(false);
    }
  };

  // Team scorecards for Manager Team Hub (direct reports across all quarters of the fiscal year)
  const teamScorecards = fyReleasedScorecards
    .filter((sc) => {
      const isDirectReport =
        isAdmin ||
        isCEO ||
        PermissionsService.isReportingManagerOfRequest(
          currentEmployee,
          {
            employeeId: sc.employeeId,
            employeeName: sc.employeeName,
            reportingManagerId: sc.reportingManagerId,
          },
          employees
        );
      const matchesQuarter =
        managerQuarterFilter === 'ALL' || sc.quarter === managerQuarterFilter;
      const matchesStage =
        managerStageFilter === 'ALL' || sc.status === managerStageFilter;
      return isDirectReport && matchesQuarter && matchesStage;
    })
    .sort((a, b) => {
      const rank = (s: AppraisalLifecycleStatus) =>
        s === 'Submitted to Manager'
          ? 0
          : s === 'Manager Review'
          ? 1
          : s === 'CEO Reviewed'
          ? 2
          : s === 'Draft'
          ? 3
          : 4;
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return a.employeeName.localeCompare(b.employeeName) || a.quarter.localeCompare(b.quarter);
    });

  // CEO Executive Matrix scorecards (across all quarters of the fiscal year)
  const ceoScorecards = fyReleasedScorecards
    .filter((sc) => ceoQuarterFilter === 'ALL' || sc.quarter === ceoQuarterFilter)
    .sort((a, b) => {
      const rank = (s: AppraisalLifecycleStatus) =>
        s === 'Manager Review'
          ? 0
          : s === 'CEO Reviewed'
          ? 1
          : s === 'Submitted to Manager'
          ? 2
          : s === 'Draft'
          ? 3
          : 4;
      const diff = rank(a.status) - rank(b.status);
      if (diff !== 0) return diff;
      return a.employeeName.localeCompare(b.employeeName) || a.quarter.localeCompare(b.quarter);
    });

  // Build Role-Tailored Tabs
  const tabs = [
    ...(!isIntern
      ? [
          {
            id: 'my-scorecard',
            label: 'Employee Self-Appraisal (15 KPIs)',
            icon: <Target className="w-3.5 h-3.5" />,
          },
        ]
      : []),
    ...(isManager
      ? [
          {
            id: 'manager-hub',
            label: 'Manager Team Hub',
            icon: <Users className="w-3.5 h-3.5" />,
            badge: teamScorecards.length,
          },
        ]
      : []),
    ...(isCEO || isAdmin || currentEmployee.role === 'Advisor'
      ? [
          {
            id: 'ceo-executive',
            label: 'CEO Executive Calibration',
            icon: <Award className="w-3.5 h-3.5" />,
            badge: ceoScorecards.length,
          },
        ]
      : []),
    ...(isIntern || isManager || isAdmin
      ? [
          {
            id: 'intern-track',
            label: 'Intern Enablement Track (L0)',
            icon: <GraduationCap className="w-3.5 h-3.5" />,
          },
        ]
      : []),
    {
      id: 'org-hierarchy',
      label: 'Org Hierarchy Visualizer',
      icon: <GitBranch className="w-3.5 h-3.5" />,
    },
    ...(isAdmin
      ? [
          {
            id: 'kpi-assignment',
            label: 'KPI Assignment',
            icon: <Sliders className="w-3.5 h-3.5" />,
          },
          {
            id: 'admin-config',
            label: 'Admin KPI Catalog & Cutoffs',
            icon: <Sliders className="w-3.5 h-3.5" />,
          },
        ]
      : []),
  ];

  const isPerformLockedForMe = PermissionsService.isPerformLockedForViewer(
    currentEmployee,
    currentEmployee.id,
    performLock
  );

  if (isPerformLockedForMe && !isAdmin) {
    return (
      <Card
        title={
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-600" />
            <span>Perform Module Restricted by Administrator</span>
          </div>
        }
        subtitle="Access to KPI Appraisals, OKR Scorecards, and Roadmaps is currently locked for your account."
      >
        <div className="p-6 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-sm font-bold text-amber-900">
              Perform Module Lock Active ({performLock.mode.toUpperCase()} Mode)
            </h4>
            <p className="text-xs text-amber-800 mt-1 leading-relaxed">
              {performLock.lockMessage}
            </p>
            <p className="text-[11px] text-amber-700 mt-2">
              Please contact the Corporate Super Admin (<span className="font-mono font-semibold">EMP-001</span>) if you require an exception.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-Navigation Tabs */}
      <Tabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id)}
      />

      {/* TAB 1: EMPLOYEE 15-KPI SCORECARD */}
      {activeTab === 'my-scorecard' && !isIntern && (
        <div className="space-y-5">
          {/* Annual Quarterly Weightage Breakdown & Interactive Quarter Switcher */}
          {(() => {
            const fyQuarters: Quarter[] = ['Q1', 'Q2', 'Q3', 'Q4'];
            const myFyCards = scorecards.filter(
              (sc) =>
                !sc.isAdminDraft &&
                sc.kpiReleased !== false &&
                matchesCurrentEmployeeScorecard(sc) &&
                sc.fiscalYear === fiscalYear
            );
            // Yearly KPI Calculation considers ONLY quarters whose final score has been released by CEO
            const releasedCount = myFyCards.filter(
              (c) => c.status === 'Final Evaluation Released'
            ).length;
            const annualWeightedScore =
              Math.round(
                fyQuarters.reduce((sum, q) => {
                  const card = myFyCards.find((c) => c.quarter === q);
                  const isFinalReleased =
                    card?.status === 'Final Evaluation Released';
                  const qFinalScore = isFinalReleased
                    ? calculateRoleWeightedScore(card!.items, 'ceo', card!.status) ||
                      (card!.totalWeightedScore <= MAX_SCORE
                        ? card!.totalWeightedScore
                        : Math.round((card!.totalWeightedScore / 20) * 100) / 100)
                    : 0;
                  const qWeight = quarterlyWeights[q] ?? 25;
                  return sum + (qFinalScore * qWeight) / 100;
                }, 0) * 100
              ) / 100;
            const annualGrade =
              releasedCount > 0
                ? resolveLetterGrade(annualWeightedScore, gradeConfig)
                : null;

            return (
              <div className="p-4 bg-white border border-neutral-200 rounded-xl shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold text-neutral-900">
                      {fiscalYear} Annual Weighted KPI Evaluation Breakdown (Out of {MAX_SCORE})
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      Click any quarter below to switch quarters. Final quarterly scores count toward your yearly KPI score only after CEO release.
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="info">
                      Yearly Score: {annualWeightedScore.toFixed(2)} / {MAX_SCORE}
                    </Badge>
                    {annualGrade ? (
                      <Badge variant="success">Yearly Grade: {annualGrade}</Badge>
                    ) : (
                      <Badge variant="neutral">Awaiting CEO Final Release</Badge>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {fyQuarters.map((q) => {
                    const card = myFyCards.find((c) => c.quarter === q);
                    const wt = quarterlyWeights[q] ?? 25;
                    const isFinalReleased =
                      card?.status === 'Final Evaluation Released';
                    const qFinalScore = isFinalReleased
                      ? calculateRoleWeightedScore(card!.items, 'ceo', card!.status) ||
                        (card!.totalWeightedScore <= MAX_SCORE
                          ? card!.totalWeightedScore
                          : Math.round((card!.totalWeightedScore / 20) * 100) / 100)
                      : 0;
                    const contrib =
                      Math.round(((qFinalScore * wt) / 100) * 100) / 100;
                    const isSelected = q === selectedQuarter;
                    return (
                      <button
                        type="button"
                        key={q}
                        onClick={() => requestQuarterSwitch(q)}
                        className={`text-left p-2.5 rounded-lg border text-xs transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-sky-50 border-sky-400 ring-2 ring-sky-200'
                            : 'bg-neutral-50 border-neutral-200 hover:border-sky-300 hover:bg-sky-50/40'
                        }`}
                      >
                        <div className="flex items-center justify-between font-bold text-neutral-900">
                          <span>
                            {q} {isSelected ? '(Active)' : ''}
                          </span>
                          <span className="font-mono text-sky-700">{wt}% wt</span>
                        </div>
                        <div className="font-mono text-sm font-extrabold text-neutral-900 mt-1">
                          {!card
                            ? 'KPI Not Released'
                            : isFinalReleased
                            ? `${qFinalScore.toFixed(2)} / ${MAX_SCORE}`
                            : getLifecycleLabel(card.status)}
                        </div>
                        <div className="text-[10px] text-neutral-500 font-mono mt-0.5">
                          {isFinalReleased
                            ? `Yearly Contribution: ${contrib.toFixed(2)} / ${MAX_SCORE}`
                            : card?.draftSavedAt && card.status === 'Draft'
                            ? 'Draft saved'
                            : 'Counts after CEO release'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {!myScorecard ? (
            (() => {
              const releasedQuartersForMe = scorecards
                .filter(
                  (sc) =>
                    !sc.isAdminDraft &&
                    sc.kpiReleased !== false &&
                    matchesCurrentEmployeeScorecard(sc) &&
                    sc.fiscalYear === fiscalYear
                )
                .map((sc) => sc.quarter);
              return (
                <EmptyState
                  title={`No Active Scorecard for ${fiscalYear} (${selectedQuarter})`}
                  description={
                    releasedQuartersForMe.length > 0
                      ? `Your KPIs have been released for ${releasedQuartersForMe.join(
                          ', '
                        )} (${fiscalYear}). Click a released quarter above to begin your self-evaluation.`
                      : `Your KPIs for ${fiscalYear} (${selectedQuarter}) have not been released by Admin yet.`
                  }
                  icon={<Sparkles className="w-6 h-6 text-sky-600" />}
                  action={
                    isAdmin ? (
                      <Button
                        variant="primary"
                        icon={<Target className="w-4 h-4" />}
                        onClick={() => initializeScorecardForEmployee(currentEmployee)}
                      >
                        Initialize My 15-KPI Scorecard ({fiscalYear} {selectedQuarter})
                      </Button>
                    ) : undefined
                  }
                />
              );
            })()
          ) : (() => {
            const workingItems =
              selfDraftItems || sanitizeItemsForSelfEval(myScorecard);
            const isEditable = myScorecard.status === 'Draft';
            const isFinalReleased =
              myScorecard.status === 'Final Evaluation Released';
            const selfWeightedScore = calculateRoleWeightedScore(
              workingItems,
              'self',
              myScorecard.status
            );
            const releasedFinalScore = isFinalReleased
              ? calculateRoleWeightedScore(
                  myScorecard.items,
                  'ceo',
                  myScorecard.status
                ) || myScorecard.totalWeightedScore
              : null;

            return (
              <>
                {/* Scorecard Summary Header */}
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-neutral-900">
                          {myScorecard.employeeName} ({myScorecard.employeeEcode})
                        </h3>
                        <Badge variant="info">
                          Level {myScorecard.employeeLevel} ({workingItems.length} KPIs)
                        </Badge>
                        <Badge
                          variant={
                            isFinalReleased
                              ? 'success'
                              : isEditable
                              ? 'neutral'
                              : 'warning'
                          }
                        >
                          {getLifecycleLabel(myScorecard.status)}
                        </Badge>
                        {isEditable && hasUnsavedDraft && (
                          <Badge variant="warning">Unsaved Changes</Badge>
                        )}
                        {isEditable && !hasUnsavedDraft && myScorecard.draftSavedAt && (
                          <Badge variant="success">
                            Draft Saved {new Date(myScorecard.draftSavedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-neutral-500 mt-1">
                        Cycle: <strong>{fiscalYear}</strong> •{' '}
                        <strong>{selectedQuarter}</strong> • Scoring Scale:{' '}
                        <strong>Out of {MAX_SCORE}</strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="px-3.5 py-2 bg-neutral-100 border border-neutral-200 rounded-lg text-right">
                        <div className="text-[10px] font-bold uppercase text-neutral-500">
                          Self Weighted Score
                        </div>
                        <div className="text-base font-extrabold text-neutral-900 font-mono">
                          {selfWeightedScore.toFixed(2)} / {MAX_SCORE}
                        </div>
                      </div>

                      {isFinalReleased && releasedFinalScore !== null ? (
                        <>
                          <div className="px-3.5 py-2 bg-emerald-50 border border-emerald-300 rounded-lg text-right">
                            <div className="text-[10px] font-bold uppercase text-emerald-700">
                              Final Released Score
                            </div>
                            <div className="text-base font-extrabold text-emerald-900 font-mono">
                              {releasedFinalScore.toFixed(2)} / {MAX_SCORE}
                            </div>
                          </div>
                          <div className="px-3.5 py-2 bg-neutral-900 text-white rounded-lg text-center">
                            <div className="text-[10px] font-bold uppercase text-sky-400">
                              Final Grade
                            </div>
                            <div className="text-base font-extrabold">
                              {myScorecard.grade}
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="px-3.5 py-2 bg-amber-50 border border-amber-200 rounded-lg text-right">
                          <div className="text-[10px] font-bold uppercase text-amber-700">
                            Final Quarterly Score
                          </div>
                          <div className="text-xs font-bold text-amber-900">
                            Visible after CEO Release
                          </div>
                        </div>
                      )}

                      <Button
                        variant="outline"
                        size="sm"
                        icon={<MessageSquare className="w-4 h-4" />}
                        onClick={() =>
                          setActiveChatKpi({
                            scorecardId: myScorecard.id,
                            title: `General Scorecard Thread (${myScorecard.employeeEcode} • ${selectedQuarter})`,
                          })
                        }
                      >
                        Comments
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        icon={<Printer className="w-4 h-4" />}
                        onClick={() => {
                          setPrintViewerRole('employee');
                          setPrintScorecard(myScorecard);
                        }}
                      >
                        Print View
                      </Button>

                      {isEditable && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            icon={<Save className="w-4 h-4" />}
                            disabled={savingDraft}
                            onClick={() => handleSaveSelfDraft(myScorecard)}
                          >
                            {savingDraft ? 'Saving...' : 'Save Draft'}
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={<Send className="w-4 h-4" />}
                            onClick={() =>
                              handleEmployeeSubmitToManager(myScorecard)
                            }
                          >
                            Submit to Manager
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 5-Stage Lifecycle Stepper Bar */}
                  <div className="mt-4 pt-4 border-t border-neutral-200 grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {LIFECYCLE_STAGES.map((stage, idx) => {
                      const currentIdx = LIFECYCLE_STAGES.indexOf(
                        myScorecard.status
                      );
                      const isCompleted = idx <= currentIdx;
                      return (
                        <div
                          key={stage}
                          className={`p-2 rounded-lg border text-center text-xs font-bold ${
                            idx === currentIdx
                              ? 'bg-neutral-900 text-white border-neutral-900'
                              : isCompleted
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-neutral-50 text-neutral-400 border-neutral-200'
                          }`}
                        >
                          {idx + 1}. {getLifecycleLabel(stage)}
                        </div>
                      );
                    })}
                  </div>
                </Card>

                {/* KPI Self-Evaluation Matrix */}
                <Card
                  title={`${selectedQuarter} KPI Self-Evaluation Matrix (Score Out of ${MAX_SCORE})`}
                  subtitle={
                    isEditable
                      ? `Enter your achieved target value wherever specified, assign your own Self Score (0 to ${MAX_SCORE}), and provide justification. Save as draft anytime or submit to your Reporting Manager.`
                      : isFinalReleased
                      ? 'Your final quarterly score has been officially released by the CEO and included in your yearly KPI calculation.'
                      : 'Your self-evaluation has been submitted. Manager and CEO scores remain confidential until the CEO releases your final quarterly score.'
                  }
                >
                  <Table
                    allowHorizontalScroll
                    headers={[
                      '#',
                      'KPI & Pillar',
                      'Target',
                      'Achieved Target',
                      'Weight',
                      `Self Score (/${MAX_SCORE})`,
                      ...(isFinalReleased ? [`Final Score (/${MAX_SCORE})`] : []),
                      'Justification',
                      'KPI Chat',
                    ]}
                  >
                    {workingItems.map((item, idx) => {
                      const masterKpi = kpiMasters.find(
                        (k) => k.id === item.kpiId
                      );
                      const effTitle = item.title || masterKpi?.title;
                      const effDesc = item.description || masterKpi?.description;
                      const effCategory = item.category || masterKpi?.category;
                      const effShowTarget =
                        item.showTarget !== undefined
                          ? item.showTarget
                          : masterKpi?.showTarget !== false;
                      const effTargetType = resolveTargetValueType(
                        item.targetType ? item : masterKpi || item
                      );
                      const formattedTarget = formatTargetDisplay(
                        item.target,
                        effTargetType,
                        item.unit,
                        effShowTarget
                      );
                      const hasTargetValue = formattedTarget.trim() !== '';
                      const isHighImpact = item.weightage >= 8;
                      const kpiChatCount = comments.filter(
                        (c) =>
                          c.scorecardId === myScorecard.id &&
                          c.kpiId === item.kpiId
                      ).length;
                      const cleanSelf = getCleanSelfScore(
                        item,
                        myScorecard.status
                      );
                      const cleanCeo = getCleanCeoScore(item);

                      return (
                        <tr
                          key={item.kpiId}
                          className={
                            isHighImpact
                              ? 'bg-amber-50/30 hover:bg-amber-50/60'
                              : 'hover:bg-neutral-50'
                          }
                        >
                          <td className="px-3 py-3 text-xs font-mono text-neutral-500">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-3 max-w-xs">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-neutral-900">
                                {effTitle}
                              </span>
                              {isHighImpact && (
                                <Badge variant="warning">High Impact</Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-neutral-500 mt-0.5">
                              {effCategory} — {effDesc}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-xs font-mono whitespace-nowrap">
                            {hasTargetValue ? formattedTarget : '—'}
                          </td>
                          <td className="px-3 py-3 w-36">
                            {hasTargetValue ? (
                              effTargetType === 'Text' ? (
                                <input
                                  type="text"
                                  disabled={!isEditable}
                                  value={
                                    item.actual !== undefined &&
                                    item.actual !== null
                                      ? String(item.actual)
                                      : ''
                                  }
                                  placeholder="Achieved value..."
                                  onChange={(e) =>
                                    handleUpdateSelfDraftItem(item.kpiId, {
                                      actual: e.target.value,
                                    })
                                  }
                                  className="w-32 px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100"
                                />
                              ) : (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    step="any"
                                    disabled={!isEditable}
                                    value={
                                      item.actual !== undefined &&
                                      item.actual !== null &&
                                      String(item.actual) !== ''
                                        ? item.actual
                                        : ''
                                    }
                                    placeholder="Enter..."
                                    onChange={(e) =>
                                      handleUpdateSelfDraftItem(item.kpiId, {
                                        actual:
                                          e.target.value === ''
                                            ? ''
                                            : Number(e.target.value),
                                      })
                                    }
                                    className="w-24 px-2.5 py-1.5 text-xs font-mono font-bold border border-neutral-300 rounded-lg disabled:bg-neutral-100"
                                  />
                                  {effTargetType === 'Percentage' && (
                                    <span className="text-xs font-mono text-neutral-500">
                                      %
                                    </span>
                                  )}
                                </div>
                              )
                            ) : (
                              <span className="text-xs text-neutral-400 font-mono">
                                —
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-xs font-mono font-bold">
                            {item.weightage}%
                          </td>
                          <td className="px-3 py-3 w-28">
                            {isEditable ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={MAX_SCORE}
                                  step="0.1"
                                  value={cleanSelf !== null ? cleanSelf : ''}
                                  placeholder={`0–${MAX_SCORE}`}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    if (raw === '') {
                                      handleUpdateSelfDraftItem(item.kpiId, {
                                        selfScore: null,
                                        selfScoreEntered: true,
                                      });
                                    } else {
                                      const parsed = Number(raw);
                                      if (Number.isFinite(parsed)) {
                                        const clamped = Math.max(
                                          0,
                                          Math.min(MAX_SCORE, parsed)
                                        );
                                        handleUpdateSelfDraftItem(item.kpiId, {
                                          selfScore: clamped,
                                          selfScoreEntered: true,
                                        });
                                      }
                                    }
                                  }}
                                  className="w-20 px-2 py-1.5 text-xs font-mono font-bold border border-neutral-300 rounded-lg"
                                />
                                <span className="text-[11px] font-mono text-neutral-400">
                                  /{MAX_SCORE}
                                </span>
                              </div>
                            ) : (
                              <Badge
                                variant={
                                  (cleanSelf ?? 0) >= 4
                                    ? 'success'
                                    : (cleanSelf ?? 0) >= 3
                                    ? 'info'
                                    : 'warning'
                                }
                                className="font-mono"
                              >
                                {formatScoreOutOf5(cleanSelf, 1)}
                              </Badge>
                            )}
                          </td>
                          {isFinalReleased && (
                            <td className="px-3 py-3">
                              <Badge variant="success" className="font-mono">
                                {formatScoreOutOf5(cleanCeo, 1)}
                              </Badge>
                            </td>
                          )}
                          <td className="px-3 py-3 min-w-[240px]">
                            <input
                              type="text"
                              disabled={!isEditable}
                              value={item.selfJustification || ''}
                              onChange={(e) =>
                                handleUpdateSelfDraftItem(item.kpiId, {
                                  selfJustification: e.target.value,
                                })
                              }
                              placeholder="Enter justification for your score..."
                              className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100"
                            />
                          </td>
                          <td className="px-3 py-3">
                            <Button
                              size="xs"
                              variant="outline"
                              icon={<MessageSquare className="w-3 h-3" />}
                              onClick={() =>
                                setActiveChatKpi({
                                  scorecardId: myScorecard.id,
                                  kpiId: item.kpiId,
                                  title: `${selectedQuarter} • ${effTitle}`,
                                })
                              }
                            >
                              Chat{kpiChatCount > 0 ? ` (${kpiChatCount})` : ''}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </Table>
                </Card>
              </>
            );
          })()}
        </div>
      )}

      {/* TAB 2: MANAGER TEAM HUB */}
      {activeTab === 'manager-hub' && isManager && (
        <Card
          title="Manager Team Hub — Scorecards, Target Setting & 1:1 Reviews"
          subtitle={`Review direct report self-evaluations for ${fiscalYear} (${
            managerQuarterFilter === 'ALL' ? 'All Quarters Q1–Q4' : managerQuarterFilter
          }), assign Manager Scores (out of ${MAX_SCORE}, hidden from employee), and submit to CEO.`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={managerQuarterFilter}
                onChange={(e) => setManagerQuarterFilter(e.target.value as 'ALL' | Quarter)}
                className="px-3 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
              >
                <option value="ALL">All Quarters (Q1–Q4)</option>
                <option value="Q1">Q1</option>
                <option value="Q2">Q2</option>
                <option value="Q3">Q3</option>
                <option value="Q4">Q4</option>
              </select>
              <select
                value={managerStageFilter}
                onChange={(e) => setManagerStageFilter(e.target.value)}
                className="px-3 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
              >
                <option value="ALL">All Lifecycle Stages</option>
                {LIFECYCLE_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {getLifecycleLabel(s)}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          {teamScorecards.length === 0 ? (
            <EmptyState
              title="No Team Scorecards Found for Selected Filter"
              description="Once Admin releases KPIs for your direct reports, their scorecards will appear here."
            />
          ) : (
            <Table
              allowHorizontalScroll
              headers={[
                'Employee & Quarter',
                'Level & Dept',
                'Lifecycle Stage',
                `Self Score (/${MAX_SCORE})`,
                `Manager Score (/${MAX_SCORE})`,
                'Actions',
              ]}
            >
              {teamScorecards.map((sc) => {
                const selfW = calculateRoleWeightedScore(sc.items, 'self', sc.status);
                const mgrHasAny = sc.items.some((i) => getCleanManagerScore(i) !== null);
                const mgrW = mgrHasAny
                  ? calculateRoleWeightedScore(sc.items, 'manager', sc.status)
                  : null;
                return (
                  <tr key={sc.id} className="hover:bg-neutral-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-neutral-900">
                          {sc.employeeName}
                        </span>
                        <Badge variant="info">{sc.quarter}</Badge>
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500">
                        {sc.employeeEcode}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <Badge variant="info">Level {sc.employeeLevel}</Badge>{' '}
                      <span className="text-neutral-600 ml-1">
                        {sc.department}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          sc.status === 'Final Evaluation Released'
                            ? 'success'
                            : sc.status === 'Draft'
                            ? 'neutral'
                            : 'warning'
                        }
                      >
                        {getLifecycleLabel(sc.status)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono font-bold">
                      {formatScoreOutOf5(selfW, 2)}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono font-bold text-sky-800">
                      {mgrW !== null ? formatScoreOutOf5(mgrW, 2) : 'Pending'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setTargetModalSc(sc)}
                        >
                          Set Targets
                        </Button>
                        <Button
                          size="xs"
                          variant="primary"
                          onClick={() => {
                            setReviewMode('manager');
                            setReviewingScorecard(sc);
                            setManager1on1Notes(sc.manager1on1Notes || '');
                            setCeoCalibrationNotes(sc.ceoCalibrationNotes || '');
                          }}
                        >
                          Review & Score
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          icon={<Printer className="w-3 h-3" />}
                          onClick={() => {
                            setPrintViewerRole(isAdmin ? 'admin' : isCEO ? 'ceo' : 'manager');
                            setPrintScorecard(sc);
                          }}
                        >
                          Print
                        </Button>
                        {isAdmin && (
                          <Button
                            size="xs"
                            variant="danger"
                            icon={<RotateCcw className="w-3 h-3" />}
                            onClick={() => {
                              setOverrideSc(sc);
                              setOverrideTargetStage('Draft');
                            }}
                          >
                            Override State
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
      )}

      {/* TAB 3: CEO EXECUTIVE TAB */}
      {activeTab === 'ceo-executive' && (
        <Card
          title="CEO Final Evaluation & Final Score Release Matrix"
          subtitle={`Organization-wide scorecards for ${fiscalYear} (${
            ceoQuarterFilter === 'ALL' ? 'All Quarters Q1–Q4' : ceoQuarterFilter
          }). Review self & manager scores (out of ${MAX_SCORE}), assign CEO Final Scores, and click "Release Final Score" to publish to employees.`}
          action={
            <select
              value={ceoQuarterFilter}
              onChange={(e) => setCeoQuarterFilter(e.target.value as 'ALL' | Quarter)}
              className="px-3 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
            >
              <option value="ALL">All Quarters (Q1–Q4)</option>
              <option value="Q1">Q1</option>
              <option value="Q2">Q2</option>
              <option value="Q3">Q3</option>
              <option value="Q4">Q4</option>
            </select>
          }
        >
          {ceoScorecards.length === 0 ? (
            <EmptyState
              title="No Organizational Scorecards in Current Cycle"
              description="Once scorecards are initialized and reviewed, they appear here for CEO final evaluation and release."
            />
          ) : (
            <Table
              allowHorizontalScroll
              headers={[
                'Employee & Quarter',
                'Department & Level',
                'Lifecycle Stage',
                `Self (/${MAX_SCORE})`,
                `Manager (/${MAX_SCORE})`,
                `CEO Final (/${MAX_SCORE})`,
                'Executive Controls',
              ]}
            >
              {ceoScorecards.map((sc) => {
                const selfW = calculateRoleWeightedScore(sc.items, 'self', sc.status);
                const mgrHasAny = sc.items.some((i) => getCleanManagerScore(i) !== null);
                const mgrW = mgrHasAny
                  ? calculateRoleWeightedScore(sc.items, 'manager', sc.status)
                  : null;
                const ceoHasAny = sc.items.some((i) => getCleanCeoScore(i) !== null);
                const ceoW = ceoHasAny
                  ? calculateRoleWeightedScore(sc.items, 'ceo', sc.status)
                  : null;
                return (
                  <tr key={sc.id} className="hover:bg-neutral-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-neutral-900">
                          {sc.employeeName}
                        </span>
                        <Badge variant="info">{sc.quarter}</Badge>
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500">
                        {sc.employeeEcode}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {sc.department} •{' '}
                      <Badge variant="neutral">L{sc.employeeLevel}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          sc.status === 'Final Evaluation Released'
                            ? 'success'
                            : 'info'
                        }
                      >
                        {getLifecycleLabel(sc.status)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {formatScoreOutOf5(selfW, 2)}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-sky-800">
                      {mgrW !== null ? formatScoreOutOf5(mgrW, 2) : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono font-bold text-emerald-800">
                      {ceoW !== null ? (
                        <div className="flex items-center gap-1.5">
                          <span>{formatScoreOutOf5(ceoW, 2)}</span>
                          <Badge variant="success">{sc.grade}</Badge>
                        </div>
                      ) : (
                        'Pending'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(isCEO || isAdmin) && (
                          <>
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                setReviewMode('ceo');
                                setReviewingScorecard(sc);
                                setManager1on1Notes(sc.manager1on1Notes || '');
                                setCeoCalibrationNotes(
                                  sc.ceoCalibrationNotes || ''
                                );
                              }}
                            >
                              CEO Evaluate
                            </Button>
                            {sc.status !== 'Final Evaluation Released' && (
                              <Button
                                size="xs"
                                variant="success"
                                icon={<CheckCircle2 className="w-3 h-3" />}
                                onClick={() => handleFinalRelease(sc)}
                              >
                                Release Final Score
                              </Button>
                            )}
                          </>
                        )}
                        <Button
                          size="xs"
                          variant="outline"
                          icon={<Printer className="w-3 h-3" />}
                          onClick={() => {
                            setPrintViewerRole(isAdmin ? 'admin' : 'ceo');
                            setPrintScorecard(sc);
                          }}
                        >
                          Print
                        </Button>
                        {isAdmin && (
                          <Button
                            size="xs"
                            variant="danger"
                            onClick={() => {
                              setOverrideSc(sc);
                              setOverrideTargetStage('Draft');
                            }}
                          >
                            Override
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
      )}

      {/* TAB 4: INTERN ENABLEMENT TRACK */}
      {activeTab === 'intern-track' && (
        <InternEnablementTrack
          currentEmployee={currentEmployee}
          allEmployees={employees}
        />
      )}

      {/* TAB 5: ORG HIERARCHY VISUALIZER */}
      {activeTab === 'org-hierarchy' && (
        <PerformOrgHierarchy
          employees={employees}
          scorecards={cycleScorecards}
        />
      )}

      {/* TAB 6: ADMIN CONFIG TAB */}
      {activeTab === 'kpi-assignment' && isAdmin && (
        <KpiAssignmentPanel
          currentAdmin={currentEmployee}
          defaultFiscalYear={fiscalYear}
          defaultQuarter={quarter}
        />
      )}

      {activeTab === 'admin-config' && isAdmin && (
        <AdminConfigTab
          currentAdmin={currentEmployee}
          allEmployees={employees}
          kpiMasters={kpiMasters}
          gradeConfig={gradeConfig}
          scorecards={scorecards}
          pillars={pillars}
        />
      )}

      {/* MODAL: Printable Scorecard View */}
      <ScorecardPrintView
        isOpen={Boolean(printScorecard)}
        onClose={() => setPrintScorecard(null)}
        scorecard={printScorecard}
        kpiMasters={kpiMasters}
        viewerRole={printViewerRole}
      />

      {/* MODAL: Target Setting */}
      <Modal
        isOpen={Boolean(targetModalSc)}
        onClose={() => setTargetModalSc(null)}
        size="xl"
        title={
          targetModalSc
            ? `KPI Target Setting — ${targetModalSc.employeeName} (${targetModalSc.employeeEcode})`
            : 'Target Setting'
        }
        subtitle="Customize quarterly KPI numerical targets and toggle target visibility for this employee."
      >
        {targetModalSc && (
          <div className="space-y-4">
            <Table
              allowHorizontalScroll
              headers={[
                'KPI Title & Description',
                'Weight',
                'Target Visibility',
                'Data Type',
                'Target Value',
              ]}
            >
              {targetModalSc.items.map((item) => {
                const masterKpi = kpiMasters.find((k) => k.id === item.kpiId);
                const effTitle = item.title || masterKpi?.title;
                const effDesc = item.description || masterKpi?.description;
                const isTargetVisible =
                  item.showTarget !== undefined
                    ? item.showTarget
                    : masterKpi?.showTarget !== false;
                const effTargetType = resolveTargetValueType(
                  item.targetType ? item : masterKpi || item
                );

                return (
                  <tr key={item.kpiId}>
                    <td className="px-3 py-2 max-w-xs">
                      <div className="text-xs font-bold text-neutral-900">
                        {effTitle}
                      </div>
                      <div className="text-[10px] text-neutral-500 mt-0.5">
                        {effDesc}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs font-mono">
                      {item.weightage}%
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateScorecardItem(targetModalSc, item.kpiId, {
                            showTarget: !isTargetVisible,
                          })
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                          isTargetVisible
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                            : 'bg-neutral-100 text-neutral-500 border-neutral-300 hover:bg-neutral-200'
                        }`}
                      >
                        {isTargetVisible ? (
                          <>
                            <Eye className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Visible</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-neutral-400" />
                            <span>Hidden</span>
                          </>
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      {isTargetVisible ? (
                        <select
                          value={effTargetType}
                          onChange={(e) => {
                            const nextType = e.target.value as TargetValueType;
                            let nextTarget = item.target;
                            if (
                              nextType !== 'Text' &&
                              typeof nextTarget === 'string' &&
                              nextTarget.trim() !== '' &&
                              Number.isNaN(Number(nextTarget))
                            ) {
                              nextTarget = undefined;
                            } else if (
                              nextType !== 'Text' &&
                              typeof nextTarget === 'string' &&
                              nextTarget.trim() !== ''
                            ) {
                              nextTarget = Number(nextTarget);
                            }
                            handleUpdateScorecardItem(
                              targetModalSc,
                              item.kpiId,
                              {
                                targetType: nextType,
                                target: nextTarget,
                                unit:
                                  nextType === 'Percentage'
                                    ? '%'
                                    : nextType === 'Text'
                                    ? ''
                                    : item.unit === '%'
                                    ? ''
                                    : item.unit,
                              }
                            );
                          }}
                          className="px-2 py-1 text-xs border border-neutral-300 rounded-lg bg-white"
                        >
                          {TARGET_VALUE_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      {isTargetVisible ? (
                        effTargetType === 'Text' ? (
                          <input
                            type="text"
                            placeholder="Enter target text..."
                            value={item.target ?? ''}
                            onChange={(e) =>
                              handleUpdateScorecardItem(
                                targetModalSc,
                                item.kpiId,
                                {
                                  target:
                                    e.target.value.trim() === ''
                                      ? undefined
                                      : e.target.value,
                                }
                              )
                            }
                            className="w-32 px-2 py-1 text-xs border border-neutral-300 rounded-lg"
                          />
                        ) : (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="any"
                              min={effTargetType === 'Percentage' ? 0 : undefined}
                              max={effTargetType === 'Percentage' ? 100 : undefined}
                              value={item.target ?? ''}
                              onChange={(e) =>
                                handleUpdateScorecardItem(
                                  targetModalSc,
                                  item.kpiId,
                                  {
                                    target:
                                      e.target.value.trim() === ''
                                        ? undefined
                                        : Number(e.target.value),
                                  }
                                )
                              }
                              className="w-24 px-2 py-1 text-xs font-mono border border-neutral-300 rounded-lg"
                            />
                            {effTargetType === 'Percentage' && (
                              <span className="text-xs font-mono text-neutral-500">
                                %
                              </span>
                            )}
                          </div>
                        )
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </Table>
            <div className="flex justify-end">
              <Button variant="primary" onClick={() => setTargetModalSc(null)}>
                Done Setting Targets
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Manager & CEO Review / Calibration */}
      <Modal
        isOpen={Boolean(reviewingScorecard)}
        onClose={() => setReviewingScorecard(null)}
        size="2xl"
        title={
          reviewingScorecard
            ? `${
                reviewMode === 'ceo' ? 'CEO Final Evaluation' : 'Manager Review'
              } — ${reviewingScorecard.employeeName} (${getLifecycleLabel(
                reviewingScorecard.status
              )})`
            : 'Review Scorecard'
        }
        subtitle={`Review employee achieved targets, self-scores (out of ${MAX_SCORE}), and justifications. Manager and CEO scores remain strictly hidden from the employee until the CEO clicks "Release Final Score".`}
      >
        {reviewingScorecard && (() => {
          const selfWeighted = calculateRoleWeightedScore(
            reviewingScorecard.items,
            'self',
            reviewingScorecard.status
          );
          const mgrWeighted = calculateRoleWeightedScore(
            reviewingScorecard.items,
            'manager',
            reviewingScorecard.status
          );
          const ceoWeighted = calculateRoleWeightedScore(
            reviewingScorecard.items,
            'ceo',
            reviewingScorecard.status
          );
          const showCeoCols = isCEO || isAdmin;
          return (
            <div className="space-y-4">
              {/* Separate Weighted Score Summary Pills */}
              <div className="flex flex-wrap items-center gap-2.5 p-3 bg-neutral-50 border border-neutral-200 rounded-lg text-xs">
                <Badge variant="neutral" className="font-mono">
                  Employee Self: {formatScoreOutOf5(selfWeighted, 2)}
                </Badge>
                <Badge variant="info" className="font-mono">
                  Manager Review: {formatScoreOutOf5(mgrWeighted, 2)} (Hidden from Employee)
                </Badge>
                {showCeoCols && (
                  <Badge variant="success" className="font-mono">
                    CEO Final: {formatScoreOutOf5(ceoWeighted, 2)}{' '}
                    {reviewingScorecard.status === 'Final Evaluation Released'
                      ? '(Released)'
                      : '(Hidden until Released)'}
                  </Badge>
                )}
              </div>

              <Table
                allowHorizontalScroll
                headers={[
                  'KPI Title & Employee Justification',
                  'Target / Achieved',
                  'Weight',
                  `Self (/${MAX_SCORE})`,
                  `Manager Score (0–${MAX_SCORE})`,
                  ...(showCeoCols ? [`CEO Final Score (0–${MAX_SCORE})`] : []),
                  'Chat',
                ]}
              >
                {reviewingScorecard.items.map((item) => {
                  const masterKpi = kpiMasters.find((k) => k.id === item.kpiId);
                  const effTitle = item.title || masterKpi?.title;
                  const effDesc = item.description || masterKpi?.description;
                  const effShowTarget =
                    item.showTarget !== undefined
                      ? item.showTarget
                      : masterKpi?.showTarget !== false;
                  const effTargetType = resolveTargetValueType(
                    item.targetType ? item : masterKpi || item
                  );
                  const formattedTarget = formatTargetDisplay(
                    item.target,
                    effTargetType,
                    item.unit,
                    effShowTarget
                  );
                  const cleanSelf = getCleanSelfScore(
                    item,
                    reviewingScorecard.status
                  );
                  const cleanMgr = getCleanManagerScore(item);
                  const cleanCeo = getCleanCeoScore(item);
                  const kpiChatCount = comments.filter(
                    (c) =>
                      c.scorecardId === reviewingScorecard.id &&
                      c.kpiId === item.kpiId
                  ).length;

                  return (
                    <tr key={item.kpiId}>
                      <td className="px-3 py-2.5 max-w-xs">
                        <div className="text-xs font-bold text-neutral-900">
                          {effTitle}
                        </div>
                        <div className="text-[10px] text-neutral-500 mt-0.5">
                          {effDesc}
                        </div>
                        <div className="text-[11px] text-neutral-600 italic mt-0.5">
                          "{item.selfJustification || 'No justification provided'}"
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono">
                        {formattedTarget
                          ? `${
                              item.actual !== undefined &&
                              item.actual !== null &&
                              String(item.actual).trim() !== ''
                                ? item.actual
                                : '—'
                            } / ${formattedTarget}`
                          : item.actual !== undefined &&
                            item.actual !== null &&
                            String(item.actual).trim() !== ''
                          ? `${item.actual}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono">
                        {item.weightage}%
                      </td>
                      <td className="px-3 py-2.5 text-xs font-mono font-bold">
                        {formatScoreOutOf5(cleanSelf, 1)}
                      </td>
                      <td className="px-3 py-2.5 min-w-[200px]">
                        <div className="space-y-1.5">
                          <input
                            type="number"
                            min={0}
                            max={MAX_SCORE}
                            step="0.1"
                            placeholder={`0–${MAX_SCORE}`}
                            value={cleanMgr !== null ? cleanMgr : ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const val =
                                raw === ''
                                  ? null
                                  : Math.max(
                                      0,
                                      Math.min(MAX_SCORE, Number(raw))
                                    );
                              handleUpdateScorecardItem(
                                reviewingScorecard,
                                item.kpiId,
                                { managerScore: val }
                              );
                            }}
                            className="w-20 px-2 py-1 text-xs font-mono border border-neutral-300 rounded-lg"
                          />
                          <input
                            type="text"
                            value={item.managerComments || ''}
                            onChange={(e) =>
                              handleUpdateScorecardItem(
                                reviewingScorecard,
                                item.kpiId,
                                { managerComments: e.target.value }
                              )
                            }
                            placeholder="Manager justification..."
                            className="w-full px-2 py-1 text-[11px] border border-neutral-300 rounded-lg"
                          />
                        </div>
                      </td>
                      {showCeoCols && (
                        <td className="px-3 py-2.5 min-w-[200px]">
                          <div className="space-y-1.5">
                            <input
                              type="number"
                              min={0}
                              max={MAX_SCORE}
                              step="0.1"
                              placeholder={`0–${MAX_SCORE}`}
                              value={cleanCeo !== null ? cleanCeo : ''}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const val =
                                  raw === ''
                                    ? null
                                    : Math.max(
                                        0,
                                        Math.min(MAX_SCORE, Number(raw))
                                      );
                                handleUpdateScorecardItem(
                                  reviewingScorecard,
                                  item.kpiId,
                                  { ceoScore: val }
                                );
                              }}
                              className="w-20 px-2 py-1 text-xs font-mono border border-emerald-300 rounded-lg"
                            />
                            <input
                              type="text"
                              value={item.ceoComments || ''}
                              onChange={(e) =>
                                handleUpdateScorecardItem(
                                  reviewingScorecard,
                                  item.kpiId,
                                  { ceoComments: e.target.value }
                                )
                              }
                              placeholder="CEO justification..."
                              className="w-full px-2 py-1 text-[11px] border border-emerald-300 rounded-lg"
                            />
                          </div>
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <Button
                          size="xs"
                          variant="outline"
                          icon={<MessageSquare className="w-3 h-3" />}
                          onClick={() =>
                            setActiveChatKpi({
                              scorecardId: reviewingScorecard.id,
                              kpiId: item.kpiId,
                              title: `${reviewingScorecard.quarter} • ${effTitle}`,
                            })
                          }
                        >
                          {kpiChatCount > 0 ? kpiChatCount : 'Chat'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </Table>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 mb-1">
                    Manager 1:1 Discussion & Review Notes (Hidden from Employee)
                  </label>
                  <textarea
                    rows={2}
                    value={manager1on1Notes}
                    onChange={(e) => setManager1on1Notes(e.target.value)}
                    placeholder="Enter 1:1 discussion summary..."
                    className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
                {showCeoCols && (
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      CEO Final Evaluation Notes
                    </label>
                    <textarea
                      rows={2}
                      value={ceoCalibrationNotes}
                      onChange={(e) => setCeoCalibrationNotes(e.target.value)}
                      placeholder="Enter CEO final evaluation rationale..."
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200">
                <Button
                  variant="outline"
                  onClick={() => setReviewingScorecard(null)}
                >
                  Close
                </Button>
                <Button
                  variant="outline"
                  icon={<Save className="w-3.5 h-3.5" />}
                  onClick={() => handleSaveManagerDraft(reviewingScorecard)}
                >
                  Save Manager Draft
                </Button>
                <Button
                  variant="secondary"
                  icon={<Send className="w-3.5 h-3.5" />}
                  onClick={() =>
                    handleCompleteManagerReview(reviewingScorecard)
                  }
                >
                  Submit to CEO
                </Button>
                {showCeoCols && (
                  <>
                    <Button
                      variant="primary"
                      onClick={() =>
                        handleCompleteCeoCalibration(reviewingScorecard)
                      }
                    >
                      Save CEO Final Evaluation
                    </Button>
                    {reviewingScorecard.status !==
                      'Final Evaluation Released' && (
                      <Button
                        variant="success"
                        icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                        onClick={() => handleFinalRelease(reviewingScorecard)}
                      >
                        Release Final Score
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* MODAL: Quarter Switch Draft Confirmation Prompt */}
      <Modal
        isOpen={Boolean(pendingSwitchQuarter)}
        onClose={() => setPendingSwitchQuarter(null)}
        size="md"
        title={`Save ${selectedQuarter} Evaluation as Draft?`}
        subtitle={`You have unsaved changes in your ${fiscalYear} ${selectedQuarter} self-evaluation.`}
      >
        {pendingSwitchQuarter && myScorecard && (
          <div className="space-y-4">
            <p className="text-xs text-neutral-700 leading-relaxed">
              Would you like to save your current <strong>{selectedQuarter}</strong>{' '}
              self-evaluation as a draft before switching to{' '}
              <strong>{pendingSwitchQuarter}</strong>? Saved drafts are retained and
              can be resumed anytime.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-200">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPendingSwitchQuarter(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => applyQuarterSwitch(pendingSwitchQuarter)}
              >
                Discard & Switch to {pendingSwitchQuarter}
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<Save className="w-3.5 h-3.5" />}
                disabled={savingDraft}
                onClick={async () => {
                  const saved = await handleSaveSelfDraft(myScorecard);
                  if (saved) {
                    applyQuarterSwitch(pendingSwitchQuarter);
                  }
                }}
              >
                Save Draft & Switch to {pendingSwitchQuarter}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Admin Lifecycle Override */}
      <Modal
        isOpen={Boolean(overrideSc)}
        onClose={() => setOverrideSc(null)}
        size="md"
        title="Admin Appraisal Lifecycle Override"
        subtitle="Unlock or revert scorecard lifecycle stage with mandatory audit trail logging."
      >
        {overrideSc && (
          <form onSubmit={handleAdminLifecycleOverride} className="space-y-4">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
              Current Stage for <strong>{overrideSc.employeeName}</strong>:{' '}
              <Badge variant="warning">{overrideSc.status}</Badge>
            </div>

            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Target Lifecycle Stage *
              </label>
              <select
                value={overrideTargetStage}
                onChange={(e) =>
                  setOverrideTargetStage(
                    e.target.value as AppraisalLifecycleStatus
                  )
                }
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                {LIFECYCLE_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Mandatory Audit Justification *
              </label>
              <textarea
                rows={2}
                required
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Explain why this scorecard stage is being unlocked or reverted..."
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOverrideSc(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="danger">
                Execute Lifecycle Override
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: Inline KPI Chat & Scorecard Comments Thread */}
      <Modal
        isOpen={Boolean(activeChatKpi)}
        onClose={() => {
          setActiveChatKpi(null);
          setPendingChatAttachments([]);
        }}
        size="lg"
        title={activeChatKpi?.title || 'Scorecard Discussion Thread'}
        subtitle="Complete KPI chat thread showing Employee, Manager & CEO justifications, comments, and file attachments."
      >
        {activeChatKpi && (() => {
          const chatScorecard =
            (reviewingScorecard?.id === activeChatKpi.scorecardId
              ? reviewingScorecard
              : null) ||
            scorecards.find((s) => s.id === activeChatKpi.scorecardId) ||
            null;

          const chatKpiItem =
            activeChatKpi.kpiId && chatScorecard
              ? (myScorecard?.id === chatScorecard.id && selfDraftItems
                  ? selfDraftItems.find((i) => i.kpiId === activeChatKpi.kpiId)
                  : null) ||
                chatScorecard.items.find((i) => i.kpiId === activeChatKpi.kpiId) ||
                null
              : null;

          const threadComments = comments
            .filter(
              (c) =>
                c.scorecardId === activeChatKpi.scorecardId &&
                (activeChatKpi.kpiId
                  ? c.kpiId === activeChatKpi.kpiId
                  : !c.kpiId)
            )
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

          const empJust = (chatKpiItem?.selfJustification || '').trim();
          const mgrJust = (chatKpiItem?.managerComments || '').trim();
          const ceoJust = (chatKpiItem?.ceoComments || '').trim();

          return (
            <div className="space-y-4">
              {/* Pinned 3-Role Justifications Summary for This KPI */}
              {activeChatKpi.kpiId && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                    Justifications for This KPI (Employee • Manager • CEO)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <div className="p-2.5 bg-white border border-sky-200 rounded-lg">
                      <div className="text-[10px] font-extrabold uppercase text-sky-700 mb-1">
                        Employee Justification
                      </div>
                      <p className="text-xs text-neutral-800 whitespace-pre-wrap break-words">
                        {empJust || (
                          <span className="text-neutral-400 italic">
                            Not provided yet
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="p-2.5 bg-white border border-indigo-200 rounded-lg">
                      <div className="text-[10px] font-extrabold uppercase text-indigo-700 mb-1">
                        Manager Justification
                      </div>
                      <p className="text-xs text-neutral-800 whitespace-pre-wrap break-words">
                        {mgrJust || (
                          <span className="text-neutral-400 italic">
                            Not provided yet
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="p-2.5 bg-white border border-emerald-200 rounded-lg">
                      <div className="text-[10px] font-extrabold uppercase text-emerald-700 mb-1">
                        CEO Justification
                      </div>
                      <p className="text-xs text-neutral-800 whitespace-pre-wrap break-words">
                        {ceoJust || (
                          <span className="text-neutral-400 italic">
                            Not provided yet
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Chronological Chat & Justification History */}
              <div className="max-h-80 overflow-y-auto space-y-2.5 p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
                {threadComments.map((c) => {
                  const badgeInfo =
                    c.entryType === 'employee_justification'
                      ? { label: 'Employee Justification', cls: 'bg-sky-50 text-sky-700 border-sky-200' }
                      : c.entryType === 'manager_justification'
                      ? { label: 'Manager Justification', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' }
                      : c.entryType === 'ceo_justification'
                      ? { label: 'CEO Justification', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                      : null;

                  return (
                    <div
                      key={c.id}
                      className="p-3 bg-white border border-neutral-200 rounded-lg text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-neutral-900">
                            {c.authorName}
                          </span>
                          <span className="text-[10px] font-semibold text-neutral-500">
                            ({c.authorRole})
                          </span>
                          {badgeInfo && (
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${badgeInfo.cls}`}
                            >
                              {badgeInfo.label}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-neutral-400 font-mono">
                          {new Date(c.createdAt).toLocaleString()}
                        </span>
                      </div>

                      {c.message && (
                        <p className="text-neutral-700 whitespace-pre-wrap break-words leading-relaxed">
                          {c.message}
                        </p>
                      )}

                      {Array.isArray(c.attachments) && c.attachments.length > 0 && (
                        <div className="pt-1.5 flex flex-wrap gap-2">
                          {c.attachments.map((att) => {
                            const isImg = att.mimeType.startsWith('image/');
                            return (
                              <div
                                key={att.id}
                                className="border border-neutral-200 rounded-lg p-2 bg-neutral-50 max-w-xs"
                              >
                                {isImg && (
                                  <a
                                    href={att.dataUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block mb-1.5"
                                  >
                                    <img
                                      src={att.dataUrl}
                                      alt={att.name}
                                      className="max-h-36 rounded border border-neutral-200 object-contain"
                                    />
                                  </a>
                                )}
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <FileText className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                                    <span className="text-[11px] font-semibold text-neutral-800 truncate">
                                      {att.name}
                                    </span>
                                    <span className="text-[10px] text-neutral-400 shrink-0">
                                      ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                                    </span>
                                  </div>
                                  <a
                                    href={att.dataUrl}
                                    download={att.name}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 rounded hover:bg-sky-100 shrink-0"
                                  >
                                    <Download className="w-3 h-3" />
                                    Download
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {threadComments.length === 0 && (
                  <div className="text-center text-xs text-neutral-400 py-6">
                    No chat messages or attachments yet. Justifications entered above are shown automatically, and you can post comments or attach files below.
                  </div>
                )}
              </div>

              {/* Pending Attachment Pills */}
              {pendingChatAttachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {pendingChatAttachments.map((att) => (
                    <span
                      key={att.id}
                      className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-semibold bg-sky-50 text-sky-800 border border-sky-200 rounded-lg"
                    >
                      <Paperclip className="w-3 h-3 shrink-0" />
                      <span className="max-w-[180px] truncate">{att.name}</span>
                      <span className="text-[10px] text-sky-600">
                        ({Math.max(1, Math.round(att.sizeBytes / 1024))} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingChatAttachments((prev) =>
                            prev.filter((a) => a.id !== att.id)
                          )
                        }
                        className="text-sky-700 hover:text-rose-600 cursor-pointer"
                        title="Remove attachment"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Message & Attachment Composer */}
              <form onSubmit={handleAddComment} className="flex items-center gap-2">
                <label
                  title="Attach file (Image, PDF, Excel, Word — max 650 KB each)"
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-neutral-700 bg-neutral-100 hover:bg-neutral-200 border border-neutral-300 rounded-lg cursor-pointer shrink-0 transition-colors"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Attach</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                    onChange={handleSelectChatAttachments}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={newCommentText}
                  onChange={(e) => setNewCommentText(e.target.value)}
                  placeholder="Write a comment, justification note, or attach proof..."
                  className="flex-1 px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={
                    postingComment ||
                    (!newCommentText.trim() && pendingChatAttachments.length === 0)
                  }
                >
                  {postingComment ? 'Posting...' : 'Post'}
                </Button>
              </form>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
};
