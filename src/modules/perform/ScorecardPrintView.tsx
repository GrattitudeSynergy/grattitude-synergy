import React from 'react';
import { Printer, Award, CheckCircle2 } from 'lucide-react';
import { Modal, Button, Badge, Table } from '../../core/components/DesignSystem';
import {
  MAX_SCORE,
  getCleanSelfScore,
  getCleanManagerScore,
  getCleanCeoScore,
  calculateRoleWeightedScore,
  formatScoreOutOf5,
  resolveTargetValueType,
  formatTargetDisplay,
} from './scoringEngine';
import { getLifecycleLabel } from './lifecycleEngine';
import type { PerformScorecard, PerformKpiMaster } from '../../core/types';

export const ScorecardPrintView: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  scorecard: PerformScorecard | null;
  kpiMasters?: PerformKpiMaster[];
  viewerRole?: 'employee' | 'manager' | 'ceo' | 'admin';
}> = ({
  isOpen,
  onClose,
  scorecard,
  kpiMasters = [],
  viewerRole = 'employee',
}) => {
  if (!scorecard) return null;

  const isReleased = scorecard.status === 'Final Evaluation Released';
  const canSeeManagerScores =
    viewerRole === 'manager' || viewerRole === 'ceo' || viewerRole === 'admin';
  const canSeeCeoScores =
    viewerRole === 'ceo' || viewerRole === 'admin' || isReleased;

  const selfWeighted = calculateRoleWeightedScore(
    scorecard.items,
    'self',
    scorecard.status
  );
  const ceoWeighted = calculateRoleWeightedScore(
    scorecard.items,
    'ceo',
    scorecard.status
  );
  const mgrWeighted = calculateRoleWeightedScore(
    scorecard.items,
    'manager',
    scorecard.status
  );

  const displayedHeaderScore = canSeeCeoScores && isReleased
    ? ceoWeighted > 0
      ? ceoWeighted
      : scorecard.totalWeightedScore
    : viewerRole === 'ceo' || viewerRole === 'admin'
    ? ceoWeighted > 0
      ? ceoWeighted
      : mgrWeighted > 0
      ? mgrWeighted
      : selfWeighted
    : viewerRole === 'manager'
    ? mgrWeighted > 0
      ? mgrWeighted
      : selfWeighted
    : selfWeighted;

  const displayedScoreLabel =
    viewerRole === 'employee' && !isReleased
      ? 'Self Weighted Score'
      : isReleased
      ? 'Final Released Score'
      : 'Weighted Score';

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="2xl"
      title={
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-sky-600" />
          <span>Official KPI Appraisal Scorecard Statement</span>
        </div>
      }
      subtitle={`${scorecard.employeeName} (${scorecard.employeeEcode}) • ${scorecard.fiscalYear} (${scorecard.quarter})`}
      footer={
        <div className="flex items-center gap-2 no-print">
          <Button variant="outline" onClick={onClose}>
            Close Preview
          </Button>
          <Button
            variant="primary"
            icon={<Printer className="w-4 h-4" />}
            onClick={handlePrint}
          >
            Print / Save as PDF
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Official Header */}
        <div className="p-5 bg-neutral-50 text-neutral-900 border border-neutral-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-sky-700">
              Grattitude Synergy — Enterprise Performance Management
            </div>
            <h3 className="text-lg font-extrabold mt-0.5 text-neutral-900">
              {scorecard.employeeName} ({scorecard.employeeEcode})
            </h3>
            <p className="text-xs text-neutral-600 mt-0.5">
              Department: {scorecard.department} • Level {scorecard.employeeLevel} • Cycle:{' '}
              {scorecard.fiscalYear} / {scorecard.quarter}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[11px] uppercase text-neutral-500">
                {displayedScoreLabel}
              </div>
              <div className="text-2xl font-extrabold text-neutral-900">
                {formatScoreOutOf5(displayedHeaderScore, 2)}
              </div>
            </div>
            {(isReleased || viewerRole !== 'employee') && (
              <div className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-center">
                <div className="text-[10px] font-bold uppercase">
                  {isReleased ? 'Final Grade' : 'Projected Grade'}
                </div>
                <div className="text-2xl font-extrabold">{scorecard.grade}</div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs bg-neutral-50 border border-neutral-200 rounded-lg px-4 py-2.5">
          <div>
            <strong>Lifecycle Status:</strong>{' '}
            <Badge variant={isReleased ? 'success' : 'info'}>
              {getLifecycleLabel(scorecard.status)}
            </Badge>
          </div>
          <div className="font-mono text-neutral-500">
            Document ID: {scorecard.id}
          </div>
        </div>

        {/* KPI Matrix Table */}
        <Table
          allowHorizontalScroll
          headers={[
            '#',
            'KPI & Performance Pillar',
            'Target',
            'Achieved',
            'Weight',
            `Self (/${MAX_SCORE})`,
            ...(canSeeManagerScores ? [`Manager (/${MAX_SCORE})`] : []),
            ...(canSeeCeoScores ? [`CEO Final (/${MAX_SCORE})`] : []),
          ]}
        >
          {scorecard.items.map((item, idx) => {
            const masterKpi = kpiMasters.find((k) => k.id === item.kpiId);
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
            const selfS = getCleanSelfScore(item, scorecard.status);
            const mgrS = getCleanManagerScore(item);
            const ceoS = getCleanCeoScore(item);
            return (
              <tr key={item.kpiId}>
                <td className="px-3 py-2.5 text-xs font-mono text-neutral-500">
                  {idx + 1}
                </td>
                <td className="px-3 py-2.5">
                  <div className="text-xs font-bold text-neutral-900">
                    {effTitle}
                  </div>
                  <div className="text-[10px] text-neutral-500">
                    {effCategory} — {effDesc}
                  </div>
                  {item.selfJustification && (
                    <div className="text-[11px] text-neutral-600 mt-1 italic">
                      Justification: "{item.selfJustification}"
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono">
                  {formatTargetDisplay(
                    item.target,
                    effTargetType,
                    item.unit,
                    effShowTarget
                  ) || '—'}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono font-bold">
                  {item.actual !== undefined && item.actual !== null && String(item.actual).trim() !== ''
                    ? `${item.actual}${item.unit ? ` ${item.unit}` : ''}`
                    : '—'}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono">
                  {item.weightage}%
                </td>
                <td className="px-3 py-2.5 text-xs font-mono">
                  {formatScoreOutOf5(selfS, 1)}
                </td>
                {canSeeManagerScores && (
                  <td className="px-3 py-2.5 text-xs font-mono">
                    {formatScoreOutOf5(mgrS, 1)}
                  </td>
                )}
                {canSeeCeoScores && (
                  <td className="px-3 py-2.5 text-xs font-mono font-bold text-emerald-700">
                    {formatScoreOutOf5(ceoS, 1)}
                  </td>
                )}
              </tr>
            );
          })}
        </Table>

        {((canSeeManagerScores && scorecard.manager1on1Notes) ||
          (canSeeCeoScores && scorecard.ceoCalibrationNotes)) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {canSeeManagerScores && scorecard.manager1on1Notes && (
              <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-lg text-xs">
                <div className="font-bold text-neutral-900 mb-1">
                  Manager 1:1 Review Notes
                </div>
                <p className="text-neutral-700">{scorecard.manager1on1Notes}</p>
              </div>
            )}
            {canSeeCeoScores && scorecard.ceoCalibrationNotes && (
              <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-lg text-xs">
                <div className="font-bold text-neutral-900 mb-1">
                  CEO Executive Calibration Notes
                </div>
                <p className="text-neutral-700">{scorecard.ceoCalibrationNotes}</p>
              </div>
            )}
          </div>
        )}

        <div className="pt-4 border-t border-neutral-200 flex items-center justify-between text-[11px] text-neutral-500">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Deterministically Verified by Grattitude Synergy Scoring Engine (0–{MAX_SCORE} Scale)</span>
          </div>
          <span>Printed on {new Date().toLocaleString()}</span>
        </div>
      </div>
    </Modal>
  );
};
