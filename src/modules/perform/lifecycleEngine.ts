import type {
  AppraisalLifecycleStatus,
  Employee,
  PerformScorecard,
} from '../../core/types';
import {
  MAX_SCORE,
  getCleanSelfScore,
  getCleanManagerScore,
  getCleanCeoScore,
} from './scoringEngine';

// ============================================================================
// 5-STAGE APPRAISAL LIFECYCLE STATE MACHINE (lifecycleEngine.ts)
// ============================================================================
// Stages:
// 1. 'Draft'                     -> Employee Self-Evaluation (Draft)
// 2. 'Submitted to Manager'      -> Submitted to Manager (Pending Manager Review)
// 3. 'Manager Review'            -> Submitted to CEO (Manager Reviewed)
// 4. 'CEO Reviewed'              -> CEO Evaluated (Pending Final Release)
// 5. 'Final Evaluation Released' -> Final Score Released (Visible to Employee)

export const LIFECYCLE_STAGES: AppraisalLifecycleStatus[] = [
  'Draft',
  'Submitted to Manager',
  'Manager Review',
  'CEO Reviewed',
  'Final Evaluation Released',
];

export const LIFECYCLE_STAGE_LABELS: Record<AppraisalLifecycleStatus, string> = {
  Draft: 'Self-Evaluation Draft',
  'Submitted to Manager': 'Submitted to Manager',
  'Manager Review': 'Submitted to CEO',
  'CEO Reviewed': 'CEO Evaluated',
  'Final Evaluation Released': 'Final Score Released',
};

export function getLifecycleLabel(status: AppraisalLifecycleStatus): string {
  return LIFECYCLE_STAGE_LABELS[status] || status;
}

export function isPlaceholderKpiItem(item: {
  title?: string;
  weightage?: number;
}): boolean {
  const titleLower = String(item.title || '').trim().toLowerCase();
  const weight = Number(item.weightage ?? 0);
  return weight <= 0 && (titleLower === '' || titleLower === 'none');
}

export const LifecycleEngine = {
  /**
   * Validates if an Employee can submit their scorecard from 'Draft' to 'Submitted to Manager'.
   * Requires a valid 0–5 self-score AND self-review justification on all active (non-placeholder) KPIs.
   */
  validateEmployeeSelfSubmission(scorecard: PerformScorecard): {
    valid: boolean;
    error?: string;
  } {
    if (scorecard.status !== 'Draft') {
      return {
        valid: false,
        error: `Scorecard is currently in "${getLifecycleLabel(scorecard.status)}" and cannot be submitted as a Draft.`,
      };
    }

    const activeItems = scorecard.items.filter((item) => !isPlaceholderKpiItem(item));

    const missingScore = activeItems.find((item) => {
      const s = getCleanSelfScore(item, scorecard.status);
      return s === null || !Number.isFinite(s) || s < 0 || s > MAX_SCORE;
    });
    if (missingScore) {
      return {
        valid: false,
        error: `Please enter your Self Score (0 to ${MAX_SCORE}) for KPI "${missingScore.title}" before submitting.`,
      };
    }

    const missingJustification = activeItems.find(
      (item) => !item.selfJustification || item.selfJustification.trim().length < 3
    );
    if (missingJustification) {
      return {
        valid: false,
        error: `Mandatory self-review justification is missing for KPI "${missingJustification.title}". All active KPIs require justification notes before submission.`,
      };
    }

    return { valid: true };
  },

  /**
   * Validates Manager scores (0–5) before submitting the evaluation to the CEO.
   */
  validateManagerSubmission(scorecard: PerformScorecard): {
    valid: boolean;
    error?: string;
  } {
    const activeItems = scorecard.items.filter((item) => !isPlaceholderKpiItem(item));
    const missingMgr = activeItems.find((item) => {
      const m = getCleanManagerScore(item);
      return m === null || !Number.isFinite(m) || m < 0 || m > MAX_SCORE;
    });
    if (missingMgr) {
      return {
        valid: false,
        error: `Please enter a Manager Score (0 to ${MAX_SCORE}) for KPI "${missingMgr.title}" before submitting to CEO.`,
      };
    }
    return { valid: true };
  },

  /**
   * Validates CEO final scores (0–5) before saving/releasing final evaluation.
   */
  validateCeoSubmission(scorecard: PerformScorecard): {
    valid: boolean;
    error?: string;
  } {
    const activeItems = scorecard.items.filter((item) => !isPlaceholderKpiItem(item));
    const missingCeo = activeItems.find((item) => {
      const c = getCleanCeoScore(item);
      return c === null || !Number.isFinite(c) || c < 0 || c > MAX_SCORE;
    });
    if (missingCeo) {
      return {
        valid: false,
        error: `Please enter a CEO Final Score (0 to ${MAX_SCORE}) for KPI "${missingCeo.title}" before finalizing.`,
      };
    }
    return { valid: true };
  },

  canEmployeeSubmit(actor: Employee, scorecard: PerformScorecard): boolean {
    return (
      (actor.id === scorecard.employeeId || actor.role === 'Admin') &&
      scorecard.status === 'Draft'
    );
  },

  canManagerReview(actor: Employee, scorecard: PerformScorecard): boolean {
    const isDirectManager = scorecard.reportingManagerId === actor.id;
    const hasManagerPrivilege =
      isDirectManager ||
      actor.role === 'Manager' ||
      actor.role === 'Admin' ||
      actor.role === 'CEO';
    return (
      hasManagerPrivilege &&
      (scorecard.status === 'Submitted to Manager' || scorecard.status === 'Draft')
    );
  },

  canCeoCalibrate(actor: Employee, scorecard: PerformScorecard): boolean {
    return (
      (actor.role === 'CEO' || actor.role === 'Admin') &&
      (scorecard.status === 'Manager Review' ||
        scorecard.status === 'Submitted to Manager' ||
        scorecard.status === 'CEO Reviewed')
    );
  },

  canFinalRelease(actor: Employee, scorecard: PerformScorecard): boolean {
    return (
      (actor.role === 'CEO' || actor.role === 'Admin') &&
      scorecard.status === 'CEO Reviewed'
    );
  },

  canAdminOverride(actor: Employee): boolean {
    return actor.role === 'Admin';
  },
};
