import type {
  TargetValueType,
  PerformScorecardItem,
  LetterGrade,
  PerformGradeConfig,
  AppraisalLifecycleStatus,
} from '../../core/types';

// ============================================================================
// PERFORM SCORING & TARGET VALUE FORMATTING ENGINE (scoringEngine.ts)
// ============================================================================
// Scoring Scale: 0 to 5 (out of 5).
// Final Weighted Score: Sum(kpiScore * (kpiWeight / 100)) on a 0–5 scale.

export const MAX_SCORE = 5;

export const TARGET_VALUE_TYPES: TargetValueType[] = [
  'Text',
  'Number',
  'Percentage',
];

/**
 * Detects legacy auto-prefilled Draft items (where the old engine prefilled
 * actual=100, selfScore=100, and auto-generated justification text).
 */
export function isLegacyAutoPrefilledItem(
  item: PerformScorecardItem,
  status?: AppraisalLifecycleStatus
): boolean {
  if (item.selfScoreEntered) return false;
  if (status && status !== 'Draft') return false;
  const rawSelf = item.selfScore;
  if (typeof rawSelf !== 'number') return false;
  if (rawSelf > MAX_SCORE) return true;
  return false;
}

/**
 * Normalizes a score to the 0–5 scale.
 * - Returns null if score is null, undefined, or NaN.
 * - If a legacy non-draft score > 5 (e.g. 85 on a 0–100 scale), converts proportionally to 0–5.
 */
export function normalizeScoreTo5(
  score: number | null | undefined
): number | null {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return null;
  }
  if (score > MAX_SCORE) {
    return Math.round(Math.max(0, Math.min(MAX_SCORE, score / 20)) * 100) / 100;
  }
  return Math.round(Math.max(0, Math.min(MAX_SCORE, score)) * 100) / 100;
}

/**
 * Returns the clean employee self-score (0–5) or null if not yet entered.
 */
export function getCleanSelfScore(
  item: PerformScorecardItem,
  status?: AppraisalLifecycleStatus
): number | null {
  if (isLegacyAutoPrefilledItem(item, status)) return null;
  return normalizeScoreTo5(item.selfScore);
}

/**
 * Returns the clean manager review score (0–5) or null if not yet entered.
 */
export function getCleanManagerScore(
  item: PerformScorecardItem
): number | null {
  if (item.managerScore === null || item.managerScore === undefined) return null;
  if (item.managerScore === 0 && !item.selfScoreEntered && (item.selfScore ?? 0) > MAX_SCORE) {
    return null;
  }
  return normalizeScoreTo5(item.managerScore);
}

/**
 * Returns the clean CEO final score (0–5) or null if not yet entered.
 */
export function getCleanCeoScore(item: PerformScorecardItem): number | null {
  if (item.ceoScore === null || item.ceoScore === undefined) return null;
  if (item.ceoScore === 0 && !item.selfScoreEntered && (item.selfScore ?? 0) > MAX_SCORE) {
    return null;
  }
  return normalizeScoreTo5(item.ceoScore);
}

/**
 * Formats a score out of 5 cleanly (e.g. "4.25 / 5") or "—" when unset.
 */
export function formatScoreOutOf5(
  score: number | null | undefined,
  decimals: number = 2
): string {
  const norm = normalizeScoreTo5(score);
  if (norm === null) return '—';
  return `${Number(norm.toFixed(decimals))} / ${MAX_SCORE}`;
}

/**
 * Resolves the Target Value Data Type ('Text' | 'Number' | 'Percentage')
 * with automatic inference for legacy KPIs that don't yet have `targetType` stored.
 */
export function resolveTargetValueType(item: {
  targetType?: TargetValueType;
  target?: number | string;
  unit?: string;
}): TargetValueType {
  if (
    item.targetType === 'Text' ||
    item.targetType === 'Number' ||
    item.targetType === 'Percentage'
  ) {
    return item.targetType;
  }
  if (item.unit?.trim() === '%') {
    return 'Percentage';
  }
  if (
    typeof item.target === 'string' &&
    item.target.trim() !== '' &&
    Number.isNaN(Number(item.target))
  ) {
    return 'Text';
  }
  return 'Number';
}

/**
 * Formats a KPI target value according to its TargetValueType and visibility flag.
 * Returns an empty string when target visibility is disabled or target is empty.
 */
export function formatTargetDisplay(
  target?: number | string,
  targetType?: TargetValueType,
  unit?: string,
  showTarget: boolean = true
): string {
  if (showTarget === false) return '';
  if (target === undefined || target === null || String(target).trim() === '') {
    return '';
  }
  const type = resolveTargetValueType({ targetType, target, unit });
  if (type === 'Percentage') {
    const clean = String(target).replace(/%\s*$/, '').trim();
    return `${clean}%`;
  }
  if (type === 'Text') {
    return String(target);
  }
  // Number
  const cleanUnit = (unit || '').trim();
  if (cleanUnit && cleanUnit !== '%') {
    return `${target} ${cleanUnit}`;
  }
  return String(target);
}

/**
 * Computes a 0–5 KPI score from actual achievement and optional numeric/percentage target.
 * Kept for helper calculations when needed; employees now enter their own 0–5 score directly.
 */
export function calculateKpiScore(
  actual: number,
  target?: number | string,
  targetType?: TargetValueType,
  maxScore: number = MAX_SCORE
): number {
  const safeActual = Number.isFinite(actual) ? actual : 0;
  if (
    targetType === 'Text' ||
    target === undefined ||
    target === null ||
    String(target).trim() === ''
  ) {
    return Math.round(Math.max(0, Math.min(maxScore, safeActual)) * 100) / 100;
  }

  const numTarget = Number(target);
  if (!Number.isFinite(numTarget) || numTarget <= 0) {
    return Math.round(Math.max(0, Math.min(maxScore, safeActual)) * 100) / 100;
  }

  if (safeActual <= 0) return 0;
  const raw = (safeActual / numTarget) * maxScore;
  return Math.round(Math.max(0, Math.min(maxScore, raw)) * 100) / 100;
}

/**
 * Computes weighted score (0–5) strictly from a single role's scores
 * ('self' | 'manager' | 'ceo') without mixing roles.
 */
export function calculateRoleWeightedScore(
  items: PerformScorecardItem[],
  role: 'self' | 'manager' | 'ceo',
  status?: AppraisalLifecycleStatus
): number {
  const sum = items.reduce((acc, item) => {
    let s: number | null = null;
    if (role === 'self') s = getCleanSelfScore(item, status);
    else if (role === 'manager') s = getCleanManagerScore(item);
    else s = getCleanCeoScore(item);
    return acc + (s ?? 0) * (item.weightage / 100);
  }, 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Determines which score column represents the active authoritative score
 * for an item based on the scorecard's lifecycle stage.
 */
export function getEffectiveItemScore(
  item: PerformScorecardItem,
  status: AppraisalLifecycleStatus
): number {
  const ceo = getCleanCeoScore(item);
  const mgr = getCleanManagerScore(item);
  const self = getCleanSelfScore(item, status);

  if (
    (status === 'CEO Reviewed' || status === 'Final Evaluation Released') &&
    ceo !== null
  ) {
    return ceo;
  }
  if (
    (status === 'Manager Review' ||
      status === 'CEO Reviewed' ||
      status === 'Final Evaluation Released') &&
    mgr !== null
  ) {
    return mgr;
  }
  return self ?? 0;
}

/**
 * Final Weighted Score: Sum(kpiScore * (kpiWeight / 100)) on a 0–5 scale.
 */
export function calculateTotalWeightedScore(
  items: PerformScorecardItem[],
  status: AppraisalLifecycleStatus
): number {
  const sum = items.reduce((acc, item) => {
    const kpiScore = getEffectiveItemScore(item, status);
    return acc + kpiScore * (item.weightage / 100);
  }, 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Letter Grade Cutoffs (percentage-based, mapped from 0–5 scale):
 * A+ (>= 90% = 4.50/5), A (80–89% = 4.00/5), B (70–79% = 3.50/5),
 * C (60–69% = 3.00/5), D (< 60% = <3.00/5)
 */
export function resolveLetterGrade(
  totalWeightedScore: number,
  gradeConfig?: PerformGradeConfig | null
): LetterGrade {
  const cutoffs = gradeConfig?.cutoffs || {
    APlus: 90,
    A: 80,
    B: 70,
    C: 60,
  };

  // Convert 0–5 score to percentage for comparison against percentage cutoffs
  const pct =
    totalWeightedScore <= MAX_SCORE
      ? (totalWeightedScore / MAX_SCORE) * 100
      : totalWeightedScore;

  if (pct >= cutoffs.APlus) return 'A+';
  if (pct >= cutoffs.A) return 'A';
  if (pct >= cutoffs.B) return 'B';
  if (pct >= cutoffs.C) return 'C';
  return 'D';
}
