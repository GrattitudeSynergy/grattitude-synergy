import React from 'react';
import { Check, Target } from 'lucide-react';
import { AVAILABLE_QUARTERS } from '../services/fiscalService';
import { PermissionsService } from '../services/permissionsService';
import type { Employee, PerformScorecard, Quarter } from '../types';

export interface KpiTimelineStageDef {
  key: 'draft' | 'self' | 'manager' | 'ceo' | 'final';
  label: string;
  shortLabel: string;
}

export const KPI_TIMELINE_STAGES: KpiTimelineStageDef[] = [
  { key: 'draft', label: 'Draft', shortLabel: 'Draft' },
  { key: 'self', label: 'Self Evaluation', shortLabel: 'Self Eval' },
  { key: 'manager', label: 'Manager Evaluation', shortLabel: 'Manager' },
  { key: 'ceo', label: 'CEO Evaluation', shortLabel: 'CEO' },
  { key: 'final', label: 'Final Release', shortLabel: 'Released' },
];

export interface QuarterKpiProgress {
  quarter: Quarter;
  /** -1 = Not Assigned, 0 = Draft, 1 = Self Evaluation, 2 = Manager Evaluation, 3 = CEO Evaluation, 4 = Final Release */
  stageIndex: number;
  stageLabel: string;
  subLabel: string;
  scorecard?: PerformScorecard;
}

const STAGE_THEME: Record<
  number,
  {
    badge: string;
    activeDot: string;
    activeRing: string;
    activeText: string;
    barFill: string;
  }
> = {
  [-1]: {
    badge: 'bg-neutral-100 text-neutral-500 border-neutral-200',
    activeDot: 'bg-neutral-300 border-neutral-300',
    activeRing: '',
    activeText: 'text-neutral-500',
    barFill: 'bg-neutral-300',
  },
  0: {
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    activeDot: 'bg-amber-500 border-amber-500',
    activeRing: 'ring-4 ring-amber-100',
    activeText: 'text-amber-700 font-bold',
    barFill: 'bg-amber-400',
  },
  1: {
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
    activeDot: 'bg-sky-600 border-sky-600',
    activeRing: 'ring-4 ring-sky-100',
    activeText: 'text-sky-700 font-bold',
    barFill: 'bg-sky-500',
  },
  2: {
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    activeDot: 'bg-indigo-600 border-indigo-600',
    activeRing: 'ring-4 ring-indigo-100',
    activeText: 'text-indigo-700 font-bold',
    barFill: 'bg-indigo-500',
  },
  3: {
    badge: 'bg-purple-50 text-purple-800 border-purple-200',
    activeDot: 'bg-purple-600 border-purple-600',
    activeRing: 'ring-4 ring-purple-100',
    activeText: 'text-purple-700 font-bold',
    barFill: 'bg-purple-500',
  },
  4: {
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    activeDot: 'bg-emerald-600 border-emerald-600',
    activeRing: 'ring-4 ring-emerald-100',
    activeText: 'text-emerald-700 font-bold',
    barFill: 'bg-emerald-500',
  },
};

export function resolveQuarterKpiProgress(
  employee: Employee,
  fiscalYear: string,
  quarter: Quarter,
  employeeScorecards: PerformScorecard[]
): QuarterKpiProgress {
  const matching = employeeScorecards.filter(
    (sc) => sc.fiscalYear === fiscalYear && sc.quarter === quarter
  );

  const released = matching.find(
    (sc) => !sc.isAdminDraft && sc.kpiReleased !== false
  );
  const adminDraft = matching.find(
    (sc) => sc.isAdminDraft || sc.kpiReleased === false
  );

  if (released) {
    switch (released.status) {
      case 'Final Evaluation Released':
        return {
          quarter,
          stageIndex: 4,
          stageLabel: 'Final Release',
          subLabel: 'Final score released to employee',
          scorecard: released,
        };
      case 'CEO Reviewed':
        return {
          quarter,
          stageIndex: 3,
          stageLabel: 'CEO Evaluation',
          subLabel: 'CEO evaluated • Pending final release',
          scorecard: released,
        };
      case 'Manager Review':
        return {
          quarter,
          stageIndex: 3,
          stageLabel: 'CEO Evaluation',
          subLabel: 'Submitted to CEO for final evaluation',
          scorecard: released,
        };
      case 'Submitted to Manager':
        return {
          quarter,
          stageIndex: 2,
          stageLabel: 'Manager Evaluation',
          subLabel: 'Submitted to Manager for review',
          scorecard: released,
        };
      case 'Draft':
      default:
        return {
          quarter,
          stageIndex: 1,
          stageLabel: 'Self Evaluation',
          subLabel: released.draftSavedAt
            ? 'Employee self-evaluation draft saved'
            : 'Released for employee self-evaluation',
          scorecard: released,
        };
    }
  }

  if (adminDraft) {
    return {
      quarter,
      stageIndex: 0,
      stageLabel: 'Draft',
      subLabel: 'Admin draft (not yet released)',
      scorecard: adminDraft,
    };
  }

  return {
    quarter,
    stageIndex: -1,
    stageLabel: employee.level === 0 ? 'Intern Track' : 'Not Assigned',
    subLabel:
      employee.level === 0
        ? 'Level 0 Intern — uses Intern Enablement Track'
        : 'No KPIs assigned for this quarter',
  };
}

export function buildEmployeeScorecardIndex(
  scorecards: PerformScorecard[],
  fiscalYear: string
): Map<string, PerformScorecard[]> {
  const map = new Map<string, PerformScorecard[]>();
  const add = (key: string, sc: PerformScorecard) => {
    if (!key) return;
    const list = map.get(key);
    if (list) {
      if (!list.some((existing) => existing.id === sc.id)) {
        list.push(sc);
      }
    } else {
      map.set(key, [sc]);
    }
  };

  for (const sc of scorecards) {
    if (sc.fiscalYear !== fiscalYear) continue;
    add(PermissionsService.normalizeEmpId(sc.employeeId), sc);
    add(PermissionsService.normalizeEmpId(sc.employeeEcode), sc);
  }
  return map;
}

export function getScorecardsForEmployee(
  employee: Employee,
  index: Map<string, PerformScorecard[]>
): PerformScorecard[] {
  const byId = index.get(PermissionsService.normalizeEmpId(employee.id)) || [];
  const byEcode =
    index.get(PermissionsService.normalizeEmpId(employee.ecode)) || [];
  if (byId.length === 0) return byEcode;
  if (byEcode.length === 0) return byId;
  const merged = [...byId];
  for (const sc of byEcode) {
    if (!merged.some((m) => m.id === sc.id)) merged.push(sc);
  }
  return merged;
}

export const EmployeeKpiQuarterTimeline: React.FC<{
  employee: Employee;
  fiscalYear: string;
  employeeScorecards: PerformScorecard[];
}> = ({ employee, fiscalYear, employeeScorecards }) => {
  const quarters = AVAILABLE_QUARTERS.map((q) =>
    resolveQuarterKpiProgress(employee, fiscalYear, q, employeeScorecards)
  );
  const releasedCount = quarters.filter((q) => q.stageIndex === 4).length;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-neutral-700">
          <Target className="w-3.5 h-3.5 text-sky-600 shrink-0" />
          <span>Quarterly KPI Timeline ({fiscalYear})</span>
        </div>
        <div className="text-[10px] font-semibold text-neutral-500">
          {releasedCount}/4 Quarters Released
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
        {quarters.map((q) => {
          const theme = STAGE_THEME[q.stageIndex] || STAGE_THEME[-1];
          const progressPercent =
            q.stageIndex <= 0 ? 0 : (q.stageIndex / (KPI_TIMELINE_STAGES.length - 1)) * 100;
          const stepCountLabel =
            q.stageIndex < 0 ? '0/5' : `${q.stageIndex + 1}/5`;

          return (
            <div
              key={q.quarter}
              title={`${q.quarter} (${fiscalYear}) — ${q.stageLabel}: ${q.subLabel}`}
              className="bg-white border border-neutral-200 rounded-lg px-3 py-2.5 shadow-2xs"
            >
              {/* Card Header: Quarter + Current Stage Badge */}
              <div className="flex items-center justify-between gap-1.5 mb-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] font-extrabold text-neutral-900 bg-neutral-100 border border-neutral-200 px-1.5 py-0.5 rounded">
                    {q.quarter}
                  </span>
                  <span className="font-mono text-[10px] font-semibold text-neutral-500">
                    {stepCountLabel}
                  </span>
                </div>
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold rounded border truncate max-w-[130px] ${theme.badge}`}
                >
                  {q.stageLabel}
                </span>
              </div>

              {/* 5-Stage Horizontal Timeline Progress Bar */}
              <div className="relative pt-1 pb-0.5">
                {/* Base Track + Active Fill (spanning center of first node to center of last node) */}
                <div className="absolute top-[11px] left-[10%] right-[10%] h-1 bg-neutral-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${theme.barFill}`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {/* 5 Stage Nodes */}
                <div className="relative grid grid-cols-5 gap-0.5">
                  {KPI_TIMELINE_STAGES.map((stage, idx) => {
                    const isCompleted =
                      q.stageIndex >= 0 &&
                      (idx < q.stageIndex || q.stageIndex === 4);
                    const isCurrent =
                      q.stageIndex >= 0 &&
                      idx === q.stageIndex &&
                      q.stageIndex < 4;

                    return (
                      <div
                        key={stage.key}
                        className="flex flex-col items-center"
                        title={`${q.quarter} • ${stage.label}${
                          isCompleted
                            ? ' (Completed)'
                            : isCurrent
                            ? ` (Current — ${q.subLabel})`
                            : ' (Pending)'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded-full flex items-center justify-center border-2 transition-all ${
                            isCompleted
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : isCurrent
                              ? `${theme.activeDot} ${theme.activeRing} text-white`
                              : 'bg-white border-neutral-300 text-transparent'
                          }`}
                        >
                          {isCompleted ? (
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          ) : isCurrent ? (
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                          ) : null}
                        </div>
                        <span
                          className={`mt-1 text-[9px] leading-tight text-center truncate w-full ${
                            isCurrent
                              ? theme.activeText
                              : isCompleted
                              ? 'text-neutral-700 font-semibold'
                              : 'text-neutral-400'
                          }`}
                        >
                          {stage.shortLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
