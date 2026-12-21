import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Download,
  Save,
  RefreshCw,
  RotateCcw,
  History,
  Trash2,
  ShieldAlert,
  Calculator,
  CheckCircle2,
  Edit3,
  Search,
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
import type {
  Employee,
  GrattitudeAccountsAccessConfig,
  SalarySlipRecord,
  SalarySlipTaxPaidByMonth,
  ShowupSalaryStructure,
  TaxRegimeType,
} from '../../core/types';
import {
  FINANCIAL_YEARS,
  FY_MONTHS,
  buildInitialSalarySlip,
  formatINR,
  formatPrintTimestamp,
  getCalendarYearForFyMonth,
  getCurrentFinancialYear,
  getMonthKeyForFyMonth,
  recalculateSalarySlip,
  round2,
} from './salarySlipEngine';
import {
  downloadSalarySlipDocx,
  downloadSalarySlipPdf,
} from './salarySlipExporters';

interface AdminSalarySlipGeneratorProps {
  currentAdmin: Employee;
  employees: Employee[];
  salaryStructures: ShowupSalaryStructure[];
  accountsAccess?: GrattitudeAccountsAccessConfig | null;
}

const EditableTextCell: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  align?: 'left' | 'right' | 'center';
  bold?: boolean;
}> = ({ value, onChange, placeholder, className = '', align = 'left', bold }) => (
  <input
    type="text"
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    className={`w-full bg-transparent px-1 py-0.5 text-[11px] leading-tight text-neutral-900 border border-transparent hover:border-sky-300 focus:border-sky-500 focus:bg-sky-50/40 focus:outline-none rounded transition-colors ${
      align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
    } ${bold ? 'font-bold' : 'font-normal'} ${className}`}
  />
);

const EditableNumberCell: React.FC<{
  value: number;
  onChange: (val: number) => void;
  overridden?: boolean;
  bold?: boolean;
  align?: 'left' | 'right' | 'center';
  className?: string;
}> = ({ value, onChange, overridden, bold, align = 'right', className = '' }) => {
  const [focused, setFocused] = useState(false);
  const [rawText, setRawText] = useState(String(value ?? 0));

  useEffect(() => {
    if (!focused) {
      setRawText(String(value ?? 0));
    }
  }, [value, focused]);

  return (
    <div className="relative flex items-center">
      {overridden && (
        <span
          title="Manually edited by Admin (preserved during auto-calculation)"
          className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0 mr-1"
        />
      )}
      <input
        type="text"
        inputMode="decimal"
        value={focused ? rawText : formatINR(value)}
        onFocus={() => {
          setFocused(true);
          setRawText(value === 0 ? '' : String(value));
        }}
        onBlur={() => {
          setFocused(false);
          const cleaned = rawText.replace(/,/g, '').trim();
          const parsed = cleaned === '' ? 0 : parseFloat(cleaned);
          onChange(Number.isFinite(parsed) ? round2(parsed) : 0);
        }}
        onChange={(e) => {
          setRawText(e.target.value);
          const cleaned = e.target.value.replace(/,/g, '').trim();
          const parsed = cleaned === '' ? 0 : parseFloat(cleaned);
          if (Number.isFinite(parsed)) {
            onChange(round2(parsed));
          }
        }}
        className={`w-full bg-transparent px-1 py-0.5 text-[11px] font-mono leading-tight text-neutral-900 border border-transparent hover:border-sky-300 focus:border-sky-500 focus:bg-sky-50/40 focus:outline-none rounded transition-colors ${
          align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
        } ${bold ? 'font-bold' : 'font-normal'} ${className}`}
      />
    </div>
  );
};

export const AdminSalarySlipGenerator: React.FC<AdminSalarySlipGeneratorProps> = ({
  currentAdmin,
  employees,
  salaryStructures,
  accountsAccess,
}) => {
  const { showToast } = useToast();
  const isStrictAdmin = PermissionsService.isAdmin(currentAdmin);
  const canAccess = PermissionsService.canAccessSalarySlipGeneration(
    currentAdmin,
    accountsAccess
  );
  const canEditSlips = isStrictAdmin || accountsAccess?.canEditSalarySlips !== false;
  const canDownloadSlips =
    isStrictAdmin || accountsAccess?.canDownloadSalarySlips !== false;
  const canDeleteSlips =
    isStrictAdmin || accountsAccess?.canDeleteSalarySlips === true;

  const [savedSlips, setSavedSlips] = useState<SalarySlipRecord[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [selectedFinancialYear, setSelectedFinancialYear] = useState<string>(
    getCurrentFinancialYear()
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const nowMonthIdx = new Date().getMonth() + 1;
    return (
      FY_MONTHS.find((m) => m.calendarMonth === nowMonthIdx)?.name || 'October'
    );
  });

  const [slip, setSlip] = useState<SalarySlipRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<'docx' | 'pdf' | null>(null);

  // Archive filters & history modal
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveFyFilter, setArchiveFyFilter] = useState<string>('ALL');
  const [historySlip, setHistorySlip] = useState<SalarySlipRecord | null>(null);

  // Subscribe to confidential salary slips collection (Admin & authorized Grattitude Accounts)
  useEffect(() => {
    if (!canAccess) return;
    const unsub = FirestoreEngine.subscribeCollection<SalarySlipRecord>(
      'showup_salary_slips',
      (items) => {
        const sorted = [...items].sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
        setSavedSlips(sorted);
      }
    );
    return () => unsub();
  }, [canAccess]);

  // Applicable employees list (sorted alphabetically; excludes system Admin & Accounts service profiles)
  const applicableEmployees = useMemo(() => {
    return [...employees]
      .filter((e) => e.id !== 'EMP-001' && e.id !== 'ACC-001' && e.role !== 'Accounts')
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [employees]);

  // Auto-select first employee once loaded
  useEffect(() => {
    if (!selectedEmployeeId && applicableEmployees.length > 0) {
      setSelectedEmployeeId(applicableEmployees[0].id);
    }
  }, [selectedEmployeeId, applicableEmployees]);

  const selectedEmployee = useMemo(
    () =>
      employees.find((e) => e.id === selectedEmployeeId) ||
      applicableEmployees[0] ||
      null,
    [employees, selectedEmployeeId, applicableEmployees]
  );

  const existingSavedSlipForSelection = useMemo(() => {
    if (!selectedEmployee) return null;
    const monthKey = getMonthKeyForFyMonth(selectedFinancialYear, selectedMonth);
    return (
      savedSlips.find(
        (s) =>
          s.employeeId === selectedEmployee.id &&
          s.financialYear === selectedFinancialYear &&
          s.monthKey === monthKey
      ) || null
    );
  }, [savedSlips, selectedEmployee, selectedFinancialYear, selectedMonth]);

  // Load existing saved slip OR build a fresh dynamic slip whenever selection changes
  useEffect(() => {
    if (!canAccess || !selectedEmployee) return;

    if (existingSavedSlipForSelection) {
      setSlip({
        ...existingSavedSlipForSelection,
        manualOverrides: { ...(existingSavedSlipForSelection.manualOverrides || {}) },
        taxPaidByMonth: { ...existingSavedSlipForSelection.taxPaidByMonth },
      });
      return;
    }

    const structure =
      salaryStructures.find((st) => st.employeeId === selectedEmployee.id) || null;
    const priorSlipsInFy = savedSlips.filter(
      (s) =>
        s.employeeId === selectedEmployee.id &&
        s.financialYear === selectedFinancialYear
    );

    const fresh = buildInitialSalarySlip({
      employee: selectedEmployee,
      salaryMonth: selectedMonth,
      financialYear: selectedFinancialYear,
      salaryStructure: structure,
      priorSlipsInFy,
      createdBy: currentAdmin.name,
    });
    setSlip(fresh);
  }, [
    canAccess,
    selectedEmployee?.id,
    selectedMonth,
    selectedFinancialYear,
    existingSavedSlipForSelection?.id,
  ]);

  // Strict Access Guard at UI Level
  if (!canAccess) {
    return (
      <Card
        title="Access Restricted — Admin & Grattitude Accounts Only"
        subtitle="Salary Slip Generation is confidential and accessible exclusively to authorized Admin and Grattitude Accounts users."
      >
        <div className="p-6 flex items-center gap-3 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl">
          <ShieldAlert className="w-6 h-6 shrink-0" />
          <div className="text-sm font-semibold">
            You do not have permission to view or generate employee salary slips.
          </div>
        </div>
      </Card>
    );
  }

  // Helper: update any text/simple field without triggering recalculation
  const updateField = <K extends keyof SalarySlipRecord>(
    key: K,
    value: SalarySlipRecord[K],
    markOverride = false
  ) => {
    setSlip((prev) => {
      if (!prev) return prev;
      const manualOverrides = markOverride
        ? { ...prev.manualOverrides, [String(key)]: true }
        : prev.manualOverrides;
      return { ...prev, [key]: value, manualOverrides };
    });
  };

  // Helper: update a numeric input & recalculate dependent fields (preserving manual overrides)
  const updateNumericAndRecalc = (
    key: keyof SalarySlipRecord,
    value: number,
    opts?: {
      markOverride?: boolean;
      recomputeSplitFromBase?: boolean;
      recomputeAnnualTdsFromMonthly?: boolean;
    }
  ) => {
    setSlip((prev) => {
      if (!prev) return prev;
      const nextDraft: SalarySlipRecord = {
        ...prev,
        [key]: value,
        manualOverrides: opts?.markOverride
          ? { ...prev.manualOverrides, [String(key)]: true }
          : { ...prev.manualOverrides },
      };
      return recalculateSalarySlip(nextDraft, {
        recomputeSplitFromBase: opts?.recomputeSplitFromBase,
        recomputeAnnualTdsFromMonthly: opts?.recomputeAnnualTdsFromMonthly,
        isAssociate: selectedEmployee?.isAssociate,
      });
    });
  };

  // Helper: update a TDS row (gross, exempt, taxable)
  const updateTdsRowField = (
    rowKey:
      | 'tdsBasic'
      | 'tdsHra'
      | 'tdsInternetTelephone'
      | 'tdsLta'
      | 'tdsSpecialAllowance'
      | 'tdsProfessionalEducation'
      | 'tdsVariablePay',
    subField: 'gross' | 'exempt' | 'taxable',
    value: number
  ) => {
    setSlip((prev) => {
      if (!prev) return prev;
      const nextOverrides = {
        ...prev.manualOverrides,
        [`${rowKey}.${subField}`]: true,
      };
      const nextDraft: SalarySlipRecord = {
        ...prev,
        [rowKey]: { ...prev[rowKey], [subField]: value },
        manualOverrides: nextOverrides,
      };
      return recalculateSalarySlip(nextDraft, {
        isAssociate: selectedEmployee?.isAssociate,
      });
    });
  };

  // Helper: update monthly tax paid cell (APR-MAR)
  const updateTaxPaidMonth = (
    monthShort: keyof SalarySlipTaxPaidByMonth,
    value: number
  ) => {
    setSlip((prev) => {
      if (!prev) return prev;
      const nextDraft: SalarySlipRecord = {
        ...prev,
        taxPaidByMonth: {
          ...prev.taxPaidByMonth,
          [monthShort]: value,
        },
      };
      return recalculateSalarySlip(nextDraft, {
        isAssociate: selectedEmployee?.isAssociate,
      });
    });
  };

  // Helper: switch Tax Regime (NEW / OLD)
  const handleRegimeChange = (regime: TaxRegimeType) => {
    setSlip((prev) => {
      if (!prev) return prev;
      const cleanedOverrides = { ...prev.manualOverrides };
      delete cleanedOverrides.standardDeduction;
      delete cleanedOverrides.totalViaDeduction;
      delete cleanedOverrides.taxableIncome;
      delete cleanedOverrides.rebate87A;
      delete cleanedOverrides.calculatedTax;
      delete cleanedOverrides.educationCess;
      delete cleanedOverrides.totalTaxIncludingCess;
      delete cleanedOverrides.balanceTaxPayable;
      delete cleanedOverrides.monthlyProjectedTax;
      delete cleanedOverrides.deductionIncomeTax;
      delete cleanedOverrides.totalDeduction;
      delete cleanedOverrides.netPay;
      delete cleanedOverrides.netPayInWords;

      return recalculateSalarySlip(
        { ...prev, taxRegime: regime, manualOverrides: cleanedOverrides },
        { isAssociate: selectedEmployee?.isAssociate }
      );
    });
  };

  // Reset all manual overrides and recalculate cleanly from formulas
  const handleResetAutoCalc = () => {
    if (!slip) return;
    const recalced = recalculateSalarySlip(
      { ...slip, manualOverrides: {} },
      {
        recomputeSplitFromBase: true,
        recomputeAnnualTdsFromMonthly: true,
        isAssociate: selectedEmployee?.isAssociate,
      }
    );
    setSlip(recalced);
    showToast(
      'info',
      'Auto-Calculations Restored',
      'All calculated fields have been recomputed using dynamic salary and tax formulas.'
    );
  };

  // Regenerate fresh from employee profile & salary structure
  const handleRegenerateFresh = () => {
    if (!selectedEmployee) return;
    const structure =
      salaryStructures.find((st) => st.employeeId === selectedEmployee.id) || null;
    const priorSlipsInFy = savedSlips.filter(
      (s) =>
        s.employeeId === selectedEmployee.id &&
        s.financialYear === selectedFinancialYear
    );
    const fresh = buildInitialSalarySlip({
      employee: selectedEmployee,
      salaryMonth: selectedMonth,
      financialYear: selectedFinancialYear,
      salaryStructure: structure,
      priorSlipsInFy,
      createdBy: currentAdmin.name,
    });
    if (existingSavedSlipForSelection) {
      fresh.version = existingSavedSlipForSelection.version;
      fresh.revisionHistory = existingSavedSlipForSelection.revisionHistory || [];
      fresh.createdAt = existingSavedSlipForSelection.createdAt;
      fresh.createdBy = existingSavedSlipForSelection.createdBy;
    }
    setSlip(fresh);
    showToast(
      'info',
      'Slip Regenerated',
      'Loaded fresh calculations from employee profile and salary structure. Click Save to store this revision.'
    );
  };

  // Save or Revise Salary Slip in Central Database
  const handleSaveSalarySlip = async () => {
    if (!slip || !selectedEmployee) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = existingSavedSlipForSelection;
      const nextVersion = existing ? (existing.version || 1) + 1 : 1;
      const nextHistory = [
        ...(existing?.revisionHistory || []),
        ...(existing
          ? [
              {
                version: existing.version || 1,
                savedAt: existing.updatedAt,
                savedBy: existing.updatedBy,
                summary: `Previous revision (${existing.salaryMonth} ${existing.salaryYear})`,
                netPay: existing.netPay,
                totalEarnings: existing.totalEarnings,
                totalDeduction: existing.totalDeduction,
              },
            ]
          : []),
      ];

      const recordToSave: SalarySlipRecord = {
        ...slip,
        printDate: slip.printDate || formatPrintTimestamp(),
        version: nextVersion,
        revisionHistory: nextHistory,
        createdBy: existing?.createdBy || currentAdmin.name,
        createdAt: existing?.createdAt || nowIso,
        updatedBy: currentAdmin.name,
        updatedAt: nowIso,
      };

      await FirestoreEngine.setDocument(
        'showup_salary_slips',
        recordToSave.id,
        recordToSave
      );

      await AuditService.log({
        action: existing ? 'SALARY_SLIP_REVISED' : 'SALARY_SLIP_GENERATED',
        actor: currentAdmin,
        targetId: recordToSave.id,
        targetType: 'SalarySlipRecord',
        details: `${existing ? 'Revised' : 'Generated'} Salary Slip v${nextVersion} for ${recordToSave.employeeName} (${recordToSave.employeeNo}) — ${recordToSave.salaryMonth} ${recordToSave.salaryYear} (FY ${recordToSave.financialYear}).`,
      });

      setSlip(recordToSave);
      showToast(
        'success',
        existing ? `Salary Slip Revised (v${nextVersion})` : 'Salary Slip Saved',
        `Saved ${recordToSave.employeeName}'s ${recordToSave.salaryMonth} ${recordToSave.salaryYear} salary slip to the central database.`
      );
    } catch (err: any) {
      showToast(
        'error',
        'Failed to Save Salary Slip',
        err?.message || 'Permission denied or database error.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadDocx = async (target: SalarySlipRecord) => {
    setExporting('docx');
    try {
      await downloadSalarySlipDocx(target);
      showToast(
        'success',
        'Word Document Downloaded',
        `Downloaded ${target.employeeName} (${target.salaryMonth} ${target.salaryYear}) as .docx`
      );
    } catch (err: any) {
      showToast('error', 'Word Export Failed', err?.message || 'Could not generate .docx');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPdf = async (target: SalarySlipRecord) => {
    setExporting('pdf');
    try {
      await downloadSalarySlipPdf(target);
      showToast(
        'success',
        'PDF Downloaded',
        `Downloaded ${target.employeeName} (${target.salaryMonth} ${target.salaryYear}) as .pdf`
      );
    } catch (err: any) {
      showToast('error', 'PDF Export Failed', err?.message || 'Could not generate .pdf');
    } finally {
      setExporting(null);
    }
  };

  const handleDeleteSlip = async (target: SalarySlipRecord) => {
    try {
      await FirestoreEngine.deleteDocument('showup_salary_slips', target.id);
      await AuditService.log({
        action: 'SALARY_SLIP_DELETED',
        actor: currentAdmin,
        targetId: target.id,
        targetType: 'SalarySlipRecord',
        details: `Deleted Salary Slip for ${target.employeeName} (${target.salaryMonth} ${target.salaryYear}, FY ${target.financialYear}).`,
      });
      showToast('info', 'Salary Slip Deleted', 'Record removed from central database.');
    } catch (err: any) {
      showToast('error', 'Delete Failed', err?.message || 'Could not delete salary slip.');
    }
  };

  const filteredArchiveSlips = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return savedSlips.filter((s) => {
      if (archiveFyFilter !== 'ALL' && s.financialYear !== archiveFyFilter) return false;
      if (!q) return true;
      return (
        s.employeeName.toLowerCase().includes(q) ||
        s.employeeNo.toLowerCase().includes(q) ||
        s.salaryMonth.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q)
      );
    });
  }, [savedSlips, archiveSearch, archiveFyFilter]);

  const manualOverrideCount = slip
    ? Object.values(slip.manualOverrides || {}).filter(Boolean).length
    : 0;

  return (
    <div className="space-y-6">
      {/* TOP CONTROL BAR: Employee, Month, Financial Year & Dynamic Formula Controls */}
      <Card
        title={
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-sky-700" />
            <span>Salary Slip Generation (Admin Only)</span>
            <Badge variant="info">Confidential</Badge>
          </div>
        }
        subtitle="Select an employee, salary month, and financial year. Every field in the salary slip below is directly editable — including calculated fields — and exports to exact-format Word (.docx) and PDF (.pdf)."
        action={
          slip && (
            <div className="flex flex-wrap items-center gap-2">
              {canEditSlips && (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Save className="w-3.5 h-3.5" />}
                  onClick={handleSaveSalarySlip}
                  disabled={saving}
                >
                  {existingSavedSlipForSelection
                    ? `Save Revision (v${existingSavedSlipForSelection.version + 1})`
                    : 'Save Salary Slip'}
                </Button>
              )}
              {canDownloadSlips && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={() => handleDownloadDocx(slip)}
                    disabled={exporting !== null}
                  >
                    {exporting === 'docx' ? 'Generating...' : 'Download Word (.docx)'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onClick={() => handleDownloadPdf(slip)}
                    disabled={exporting !== null}
                  >
                    {exporting === 'pdf' ? 'Generating...' : 'Download PDF (.pdf)'}
                  </Button>
                </>
              )}
            </div>
          )
        }
      >
        <div className="space-y-4">
          {/* Row 1: Employee, Month, FY, Tax Regime */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                Select Employee *
              </label>
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
              >
                {applicableEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.ecode}) — {emp.designation}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                Salary Month *
              </label>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
              >
                {FY_MONTHS.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} {getCalendarYearForFyMonth(selectedFinancialYear, m.name)}
                    {m.name === 'February' ? ' (PT ₹300)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                Financial Year *
              </label>
              <select
                value={selectedFinancialYear}
                onChange={(e) => setSelectedFinancialYear(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
              >
                {FINANCIAL_YEARS.map((fy) => (
                  <option key={fy} value={fy}>
                    FY {fy}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-neutral-700 mb-1">
                Income Tax Regime
              </label>
              <select
                value={slip?.taxRegime || 'NEW'}
                onChange={(e) => handleRegimeChange(e.target.value as TaxRegimeType)}
                className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
              >
                <option value="NEW">New Tax Regime u/s 115BAC (Std Ded ₹75,000)</option>
                <option value="OLD">Old Tax Regime (Std Ded ₹50,000 + VI-A)</option>
              </select>
            </div>
          </div>

          {/* Row 2: Dynamic Monthly Salary Input & Split Formula Percentages (from Excel Reference) */}
          {slip && (
            <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-neutral-500 mb-1">
                    Monthly Salary Base (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={slip.monthlySalaryBase}
                    onChange={(e) =>
                      updateNumericAndRecalc(
                        'monthlySalaryBase',
                        parseFloat(e.target.value) || 0,
                        {
                          recomputeSplitFromBase: true,
                          recomputeAnnualTdsFromMonthly: true,
                        }
                      )
                    }
                    className="w-36 px-2.5 py-1.5 text-xs font-mono font-bold border border-neutral-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-neutral-500 mb-1">
                    Basic (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={slip.basicPercent}
                    onChange={(e) =>
                      updateNumericAndRecalc(
                        'basicPercent',
                        parseFloat(e.target.value) || 0,
                        {
                          recomputeSplitFromBase: true,
                          recomputeAnnualTdsFromMonthly: true,
                        }
                      )
                    }
                    className="w-20 px-2 py-1.5 text-xs font-mono font-bold border border-neutral-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-neutral-500 mb-1">
                    HRA (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={slip.hraPercent}
                    onChange={(e) =>
                      updateNumericAndRecalc(
                        'hraPercent',
                        parseFloat(e.target.value) || 0,
                        {
                          recomputeSplitFromBase: true,
                          recomputeAnnualTdsFromMonthly: true,
                        }
                      )
                    }
                    className="w-20 px-2 py-1.5 text-xs font-mono font-bold border border-neutral-300 rounded-lg bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-neutral-500 mb-1">
                    Special Allow (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={round2(100 - slip.basicPercent - slip.hraPercent)}
                    readOnly
                    className="w-20 px-2 py-1.5 text-xs font-mono font-bold border border-neutral-200 rounded-lg bg-neutral-100 text-neutral-600"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {existingSavedSlipForSelection ? (
                  <Badge variant="success">
                    <CheckCircle2 className="w-3 h-3" /> Saved Record (v
                    {existingSavedSlipForSelection.version})
                  </Badge>
                ) : (
                  <Badge variant="warning">Unsaved Draft</Badge>
                )}

                {manualOverrideCount > 0 && (
                  <Badge variant="warning">
                    <Edit3 className="w-3 h-3" /> {manualOverrideCount} Manual Override
                    {manualOverrideCount > 1 ? 's' : ''}
                  </Badge>
                )}

                <Button
                  size="xs"
                  variant="outline"
                  icon={<RotateCcw className="w-3 h-3" />}
                  onClick={handleResetAutoCalc}
                >
                  Reset Auto-Calc
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  icon={<RefreshCw className="w-3 h-3" />}
                  onClick={handleRegenerateFresh}
                >
                  Regenerate Fresh
                </Button>
              </div>
            </div>
          )}

          {/* Row 3: Live 5-Step Tax & TDS Calculation Summary */}
          {slip && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="p-2.5 bg-white border border-neutral-200 rounded-xl">
                <div className="text-[10px] font-bold uppercase text-neutral-500 flex items-center gap-1">
                  <Calculator className="w-3 h-3 text-sky-600" />
                  Step 1: Calculated Tax
                </div>
                <div className="text-sm font-mono font-extrabold text-neutral-900 mt-0.5">
                  ₹{formatINR(slip.calculatedTax)}
                </div>
                <div className="text-[10px] text-neutral-500">
                  87A Rebate: ₹{formatINR(slip.rebate87A)}
                </div>
              </div>

              <div className="p-2.5 bg-white border border-neutral-200 rounded-xl">
                <div className="text-[10px] font-bold uppercase text-neutral-500">
                  Step 2: Education Cess (4%)
                </div>
                <div className="text-sm font-mono font-extrabold text-neutral-900 mt-0.5">
                  ₹{formatINR(slip.educationCess)}
                </div>
                <div className="text-[10px] text-neutral-500">
                  Calculated Tax × 4%
                </div>
              </div>

              <div className="p-2.5 bg-white border border-neutral-200 rounded-xl">
                <div className="text-[10px] font-bold uppercase text-neutral-500">
                  Step 3: Total Tax + Cess
                </div>
                <div className="text-sm font-mono font-extrabold text-sky-800 mt-0.5">
                  ₹{formatINR(slip.totalTaxIncludingCess)}
                </div>
                <div className="text-[10px] text-neutral-500">
                  Tax + 4% Cess
                </div>
              </div>

              <div className="p-2.5 bg-white border border-neutral-200 rounded-xl">
                <div className="text-[10px] font-bold uppercase text-neutral-500">
                  Step 4: Less TDS Paid
                </div>
                <div className="text-sm font-mono font-extrabold text-emerald-700 mt-0.5">
                  ₹{formatINR(slip.taxDeductedPrevEmployer + slip.taxDeductedTillDate)}
                </div>
                <div className="text-[10px] text-neutral-500">
                  Prev Emp + Till Date
                </div>
              </div>

              <div className="p-2.5 bg-sky-50 border border-sky-200 rounded-xl">
                <div className="text-[10px] font-bold uppercase text-sky-800">
                  Step 5: Balance Tax Payable
                </div>
                <div className="text-sm font-mono font-extrabold text-sky-950 mt-0.5">
                  ₹{formatINR(slip.balanceTaxPayable)}
                </div>
                <div className="text-[10px] text-sky-700">
                  Monthly TDS: ₹{formatINR(slip.monthlyProjectedTax)}
                </div>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* EXACT-FORMAT WYSIWYG EDITABLE SALARY SLIP SHEET (MATCHING UPLOADED WORD DOC) */}
      {slip && (
        <div className="bg-white border border-neutral-300 shadow-md rounded-xl p-4 sm:p-6 overflow-x-hidden">
          <div className="min-w-[820px] max-w-[960px] mx-auto bg-white text-neutral-900">
            {/* Document Header */}
            <div className="flex flex-col items-center text-center mb-3 space-y-1">
              <img
                src="/logo.png"
                alt="Grattitude Synergy"
                className="h-12 object-contain mb-1"
              />
              <input
                type="text"
                value={slip.companyName}
                onChange={(e) => updateField('companyName', e.target.value)}
                className="w-full text-center text-base font-extrabold tracking-wide text-neutral-900 bg-transparent border border-transparent hover:border-sky-300 focus:border-sky-500 rounded px-2 py-0.5 focus:outline-none"
              />
              <input
                type="text"
                value={slip.companyAddress}
                onChange={(e) => updateField('companyAddress', e.target.value)}
                className="w-full text-center text-xs text-neutral-700 bg-transparent border border-transparent hover:border-sky-300 focus:border-sky-500 rounded px-2 py-0.5 focus:outline-none"
              />
              <input
                type="text"
                value={slip.payslipTitle}
                onChange={(e) => updateField('payslipTitle', e.target.value)}
                className="w-full text-center text-sm font-bold text-neutral-900 bg-transparent border border-transparent hover:border-sky-300 focus:border-sky-500 rounded px-2 py-0.5 focus:outline-none"
              />
            </div>

            {/* SECTION 1: Employee & Employment Details Table */}
            <table className="w-full border-collapse border border-neutral-800 text-[11px] mb-3">
              <tbody>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1 font-bold w-[20%] align-top">
                    <div>Name:</div>
                    <div className="mt-1">Designation:</div>
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1 w-[30%] align-top">
                    <EditableTextCell
                      value={slip.employeeName}
                      onChange={(v) => updateField('employeeName', v)}
                      bold
                    />
                    <EditableTextCell
                      value={slip.designation}
                      onChange={(v) => updateField('designation', v)}
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1 font-bold w-[22%] align-top">
                    <div>Employee No:</div>
                    <div className="mt-1">Bank Name:</div>
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1 w-[28%] align-top">
                    <EditableTextCell
                      value={slip.employeeNo}
                      onChange={(v) => updateField('employeeNo', v)}
                      bold
                    />
                    <EditableTextCell
                      value={slip.bankName}
                      onChange={(v) => updateField('bankName', v)}
                      placeholder="Bank Name"
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1 font-bold">
                    Department:
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1">
                    <EditableTextCell
                      value={slip.department}
                      onChange={(v) => updateField('department', v)}
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1 font-bold">
                    Bank Account No.:
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1">
                    <EditableTextCell
                      value={slip.bankAccountNo}
                      onChange={(v) => updateField('bankAccountNo', v)}
                      placeholder="Account Number"
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1 font-bold">
                    Location:
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1">
                    <EditableTextCell
                      value={slip.location}
                      onChange={(v) => updateField('location', v)}
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1 font-bold">
                    PAN:
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1">
                    <EditableTextCell
                      value={slip.pan}
                      onChange={(v) => updateField('pan', v.toUpperCase())}
                      placeholder="PAN Number"
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1 font-bold">
                    Effective Work Days:
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1">
                    <EditableNumberCell
                      value={slip.effectiveWorkDays}
                      onChange={(v) => updateField('effectiveWorkDays', v)}
                      align="left"
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1 font-bold">
                    Last Working Date:
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1">
                    <EditableTextCell
                      value={slip.lastWorkingDate}
                      onChange={(v) => updateField('lastWorkingDate', v)}
                      placeholder="Optional (if exiting)"
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1 font-bold align-top">
                    <div>LOP:</div>
                    <div className="mt-1">Joining Date:</div>
                  </td>
                  <td className="border border-neutral-800 px-1.5 py-1 align-top">
                    <EditableNumberCell
                      value={slip.lop}
                      onChange={(v) => updateField('lop', v)}
                      align="left"
                    />
                    <EditableTextCell
                      value={slip.joiningDate}
                      onChange={(v) => updateField('joiningDate', v)}
                      placeholder="DD Month YYYY"
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1" />
                  <td className="border border-neutral-800 px-2 py-1" />
                </tr>
              </tbody>
            </table>

            {/* SECTION 2: Earnings & Deductions + Net Pay Row */}
            <table className="w-full border-collapse border border-neutral-800 text-[11px] mb-3">
              <thead>
                <tr className="bg-neutral-100">
                  <th className="border border-neutral-800 px-2 py-1.5 text-left font-bold w-[34%]">
                    Earnings
                  </th>
                  <th className="border border-neutral-800 px-2 py-1.5 text-right font-bold w-[16%]">
                    Amount
                  </th>
                  <th className="border border-neutral-800 px-2 py-1.5 text-left font-bold w-[34%]">
                    Deductions
                  </th>
                  <th className="border border-neutral-800 px-2 py-1.5 text-right font-bold w-[16%]">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1">BASIC</td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.earningsBasic}
                      overridden={slip.manualOverrides?.earningsBasic}
                      onChange={(v) =>
                        updateNumericAndRecalc('earningsBasic', v, {
                          markOverride: true,
                          recomputeAnnualTdsFromMonthly: true,
                        })
                      }
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1">PF</td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.deductionPf}
                      overridden={slip.manualOverrides?.deductionPf}
                      onChange={(v) =>
                        updateNumericAndRecalc('deductionPf', v, { markOverride: true })
                      }
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1">HRA</td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.earningsHra}
                      overridden={slip.manualOverrides?.earningsHra}
                      onChange={(v) =>
                        updateNumericAndRecalc('earningsHra', v, {
                          markOverride: true,
                          recomputeAnnualTdsFromMonthly: true,
                        })
                      }
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1">PROF TAX</td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.deductionProfTax}
                      overridden={slip.manualOverrides?.deductionProfTax}
                      onChange={(v) =>
                        updateNumericAndRecalc('deductionProfTax', v, { markOverride: true })
                      }
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1">
                    INTERNET AND TELEPHONE ALLOWANCE
                  </td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.earningsInternetTelephone}
                      onChange={(v) =>
                        updateNumericAndRecalc('earningsInternetTelephone', v, {
                          recomputeAnnualTdsFromMonthly: true,
                        })
                      }
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1">INCOME TAX</td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.deductionIncomeTax}
                      overridden={slip.manualOverrides?.deductionIncomeTax}
                      onChange={(v) =>
                        updateNumericAndRecalc('deductionIncomeTax', v, { markOverride: true })
                      }
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1">LTA</td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.earningsLta}
                      onChange={(v) =>
                        updateNumericAndRecalc('earningsLta', v, {
                          recomputeAnnualTdsFromMonthly: true,
                        })
                      }
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1">ESIC</td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.deductionEsic}
                      overridden={slip.manualOverrides?.deductionEsic}
                      onChange={(v) =>
                        updateNumericAndRecalc('deductionEsic', v, { markOverride: true })
                      }
                    />
                  </td>
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1">
                    SPECIAL ALLOWANCE
                  </td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.earningsSpecialAllowance}
                      overridden={slip.manualOverrides?.earningsSpecialAllowance}
                      onChange={(v) =>
                        updateNumericAndRecalc('earningsSpecialAllowance', v, {
                          markOverride: true,
                          recomputeAnnualTdsFromMonthly: true,
                        })
                      }
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1" />
                  <td className="border border-neutral-800 px-2 py-1" />
                </tr>
                <tr>
                  <td className="border border-neutral-800 px-2 py-1">
                    PROFESSIONAL EDUCATION
                  </td>
                  <td className="border border-neutral-800 px-1 py-0.5">
                    <EditableNumberCell
                      value={slip.earningsProfessionalEducation}
                      onChange={(v) =>
                        updateNumericAndRecalc('earningsProfessionalEducation', v, {
                          recomputeAnnualTdsFromMonthly: true,
                        })
                      }
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1" />
                  <td className="border border-neutral-800 px-2 py-1" />
                </tr>
                <tr className="bg-neutral-50 font-bold">
                  <td className="border border-neutral-800 px-2 py-1.5">
                    Total Earnings
                  </td>
                  <td className="border border-neutral-800 px-1 py-1">
                    <EditableNumberCell
                      value={slip.totalEarnings}
                      overridden={slip.manualOverrides?.totalEarnings}
                      bold
                      onChange={(v) =>
                        updateNumericAndRecalc('totalEarnings', v, { markOverride: true })
                      }
                    />
                  </td>
                  <td className="border border-neutral-800 px-2 py-1.5">
                    Total Deduction
                  </td>
                  <td className="border border-neutral-800 px-1 py-1">
                    <EditableNumberCell
                      value={slip.totalDeduction}
                      overridden={slip.manualOverrides?.totalDeduction}
                      bold
                      onChange={(v) =>
                        updateNumericAndRecalc('totalDeduction', v, { markOverride: true })
                      }
                    />
                  </td>
                </tr>
                <tr className="bg-sky-50/60">
                  <td
                    colSpan={4}
                    className="border border-neutral-800 px-2 py-1.5 font-bold"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Net Pay for the Month :</span>
                      <div className="w-32">
                        <EditableNumberCell
                          value={slip.netPay}
                          overridden={slip.manualOverrides?.netPay}
                          bold
                          align="left"
                          onChange={(v) =>
                            updateNumericAndRecalc('netPay', v, { markOverride: true })
                          }
                        />
                      </div>
                    </div>
                    <EditableTextCell
                      value={slip.netPayInWords}
                      onChange={(v) => updateField('netPayInWords', v, true)}
                      bold
                      className="mt-0.5 text-neutral-800"
                    />
                  </td>
                </tr>
              </tbody>
            </table>

            {/* SECTION 3: TDS Details (Exact Two-Panel Structure) */}
            <div className="border border-neutral-800">
              <div className="bg-slate-100 border-b border-neutral-800 px-2 py-1.5 text-xs font-extrabold">
                TDS Details
              </div>

              <div className="grid grid-cols-12">
                {/* LEFT PANEL (6 cols): Description / Gross / Exempt / Taxable + Chapter VI-A */}
                <div className="col-span-6 border-r border-neutral-800">
                  <table className="w-full border-collapse text-[10.5px]">
                    <thead>
                      <tr className="bg-neutral-100">
                        <th className="border-b border-r border-neutral-800 px-1.5 py-1 text-left font-bold w-[38%]">
                          Description
                        </th>
                        <th className="border-b border-r border-neutral-800 px-1.5 py-1 text-right font-bold w-[21%]">
                          Gross
                        </th>
                        <th className="border-b border-r border-neutral-800 px-1.5 py-1 text-right font-bold w-[19%]">
                          Exempt
                        </th>
                        <th className="border-b border-neutral-800 px-1.5 py-1 text-right font-bold w-[22%]">
                          Taxable
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          { key: 'tdsBasic', label: 'BASIC' },
                          { key: 'tdsHra', label: 'HRA' },
                          {
                            key: 'tdsInternetTelephone',
                            label: 'INTERNET AND TELEPHONE',
                          },
                          { key: 'tdsLta', label: 'LTA' },
                          { key: 'tdsSpecialAllowance', label: 'SPECIAL ALLOWANCE' },
                          {
                            key: 'tdsProfessionalEducation',
                            label: 'PROFESSIONAL EDUCATION',
                          },
                          { key: 'tdsVariablePay', label: 'VARIABLE PAY' },
                        ] as const
                      ).map((row) => (
                        <tr key={row.key}>
                          <td className="border-b border-r border-neutral-800 px-1.5 py-0.5 font-medium">
                            {row.label}
                          </td>
                          <td className="border-b border-r border-neutral-800 px-0.5 py-0.5">
                            <EditableNumberCell
                              value={slip[row.key].gross}
                              overridden={slip.manualOverrides?.[`${row.key}.gross`]}
                              onChange={(v) => updateTdsRowField(row.key, 'gross', v)}
                            />
                          </td>
                          <td className="border-b border-r border-neutral-800 px-0.5 py-0.5">
                            <EditableNumberCell
                              value={slip[row.key].exempt}
                              onChange={(v) => updateTdsRowField(row.key, 'exempt', v)}
                            />
                          </td>
                          <td className="border-b border-neutral-800 px-0.5 py-0.5">
                            <EditableNumberCell
                              value={slip[row.key].taxable}
                              overridden={slip.manualOverrides?.[`${row.key}.taxable`]}
                              onChange={(v) => updateTdsRowField(row.key, 'taxable', v)}
                            />
                          </td>
                        </tr>
                      ))}

                      {/* Deduction Under Chapter VI-A */}
                      <tr className="bg-neutral-100">
                        <td
                          colSpan={4}
                          className="border-b border-neutral-800 px-1.5 py-1 font-bold"
                        >
                          Deduction Under Chapter VI-A
                        </td>
                      </tr>
                      <tr>
                        <td
                          colSpan={3}
                          className="border-b border-r border-neutral-800 px-1.5 py-1"
                        >
                          LIC (Provisional)
                        </td>
                        <td className="border-b border-neutral-800 px-0.5 py-0.5">
                          <EditableNumberCell
                            value={slip.viaLicProvisional}
                            onChange={(v) =>
                              updateNumericAndRecalc('viaLicProvisional', v)
                            }
                          />
                        </td>
                      </tr>
                      <tr>
                        <td
                          colSpan={3}
                          className="border-b border-r border-neutral-800 px-1.5 py-1"
                        >
                          Public Provident Fund (Provisional)
                        </td>
                        <td className="border-b border-neutral-800 px-0.5 py-0.5">
                          <EditableNumberCell
                            value={slip.viaPpfProvisional}
                            onChange={(v) =>
                              updateNumericAndRecalc('viaPpfProvisional', v)
                            }
                          />
                        </td>
                      </tr>
                      <tr>
                        <td
                          colSpan={3}
                          className="border-b border-r border-neutral-800 px-1.5 py-1"
                        >
                          Interest on Education Loan (Provisional)
                        </td>
                        <td className="border-b border-neutral-800 px-0.5 py-0.5">
                          <EditableNumberCell
                            value={slip.viaEducationLoanInterest}
                            onChange={(v) =>
                              updateNumericAndRecalc('viaEducationLoanInterest', v)
                            }
                          />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* RIGHT PANEL (6 cols): Income Tax Deduction + Tax Paid Details (APR-MAR) */}
                <div className="col-span-6 flex flex-col justify-between">
                  <table className="w-full border-collapse text-[10.5px]">
                    <thead>
                      <tr className="bg-neutral-100">
                        <th
                          colSpan={2}
                          className="border-b border-neutral-800 px-1.5 py-1 text-left font-bold"
                        >
                          Income Tax Deduction
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          {
                            key: 'incomeAfterSec10Exemption',
                            label: 'Income after Section 10 Exemption',
                          },
                          { key: 'annualProfessionTax', label: 'Profession Tax' },
                          { key: 'standardDeduction', label: 'Standard Deduction' },
                          { key: 'totalViaDeduction', label: 'Total VI A Deduction' },
                          { key: 'taxableIncome', label: 'Taxable Income', bold: true },
                          {
                            key: 'calculatedTax',
                            label: 'Total Tax (Calculated Tax)',
                          },
                          { key: 'educationCess', label: 'Education Cess (4%)' },
                          {
                            key: 'totalTaxIncludingCess',
                            label: 'Total Tax Including Cess',
                            bold: true,
                          },
                          {
                            key: 'taxDeductedPrevEmployer',
                            label: 'Tax Deducted (Previous Employer)',
                          },
                          {
                            key: 'taxDeductedTillDate',
                            label: 'Tax Deducted Till Date (TDS Paid/Payable)',
                          },
                          {
                            key: 'balanceTaxPayable',
                            label: 'Tax to be Deducted (Balance Tax Payable)',
                            bold: true,
                          },
                          {
                            key: 'monthlyProjectedTax',
                            label: 'Monthly Projected Tax',
                            bold: true,
                          },
                        ] as const
                      ).map((item) => (
                        <tr key={item.key}>
                          <td
                            className={`border-b border-r border-neutral-800 px-1.5 py-0.5 w-[68%] ${
                              'bold' in item && item.bold ? 'font-bold bg-neutral-50' : ''
                            }`}
                          >
                            {item.label}
                          </td>
                          <td
                            className={`border-b border-neutral-800 px-0.5 py-0.5 w-[32%] ${
                              'bold' in item && item.bold ? 'bg-neutral-50' : ''
                            }`}
                          >
                            <EditableNumberCell
                              value={slip[item.key]}
                              overridden={slip.manualOverrides?.[item.key]}
                              bold={'bold' in item && item.bold}
                              onChange={(v) =>
                                updateNumericAndRecalc(item.key, v, {
                                  markOverride: true,
                                })
                              }
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Tax Paid Details (APR-SEP, OCT-MAR) */}
                  <table className="w-full border-collapse text-[10px]">
                    <thead>
                      <tr className="bg-neutral-100">
                        <th
                          colSpan={6}
                          className="border-b border-neutral-800 px-1.5 py-1 text-left font-bold"
                        >
                          Tax Paid Details
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="bg-neutral-50 font-bold text-center">
                        {(['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP'] as const).map(
                          (m, idx) => (
                            <td
                              key={m}
                              className={`border-b border-neutral-800 py-0.5 ${
                                idx < 5 ? 'border-r' : ''
                              }`}
                            >
                              {m}
                            </td>
                          )
                        )}
                      </tr>
                      <tr>
                        {(['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP'] as const).map(
                          (m, idx) => (
                            <td
                              key={m}
                              className={`border-b border-neutral-800 px-0.5 py-0.5 ${
                                idx < 5 ? 'border-r' : ''
                              }`}
                            >
                              <EditableNumberCell
                                value={slip.taxPaidByMonth[m]}
                                align="center"
                                onChange={(v) => updateTaxPaidMonth(m, v)}
                              />
                            </td>
                          )
                        )}
                      </tr>
                      <tr className="bg-neutral-50 font-bold text-center">
                        {(['OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'] as const).map(
                          (m, idx) => (
                            <td
                              key={m}
                              className={`border-b border-neutral-800 py-0.5 ${
                                idx < 5 ? 'border-r' : ''
                              }`}
                            >
                              {m}
                            </td>
                          )
                        )}
                      </tr>
                      <tr>
                        {(['OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'] as const).map(
                          (m, idx) => (
                            <td
                              key={m}
                              className={`px-0.5 py-0.5 ${
                                idx < 5 ? 'border-r border-neutral-800' : ''
                              }`}
                            >
                              <EditableNumberCell
                                value={slip.taxPaidByMonth[m]}
                                align="center"
                                onChange={(v) => updateTaxPaidMonth(m, v)}
                              />
                            </td>
                          )
                        )}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer (Remarks, Computer Generated Note, Print Date — all editable) */}
            <div className="mt-3 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="font-bold shrink-0">Remarks:</span>
                <EditableTextCell
                  value={slip.remarks}
                  onChange={(v) => updateField('remarks', v)}
                  placeholder="Optional remarks..."
                />
              </div>
              <div className="text-center">
                <EditableTextCell
                  value={slip.computerGeneratedNote}
                  onChange={(v) => updateField('computerGeneratedNote', v)}
                  align="center"
                  className="italic text-neutral-600"
                />
              </div>
              <div className="flex items-center justify-end gap-1.5 text-neutral-600">
                <span className="font-semibold">Print Date:</span>
                <div className="w-48">
                  <EditableTextCell
                    value={slip.printDate}
                    onChange={(v) => updateField('printDate', v)}
                    align="right"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SAVED SALARY SLIPS ARCHIVE & REVISION MANAGEMENT */}
      <Card
        title="Saved Salary Slips Registry (Admin Confidential)"
        subtitle="View, edit, revise, or download previously generated salary slips across employees and financial years."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="Search employee / month..."
                className="pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
              />
            </div>
            <select
              value={archiveFyFilter}
              onChange={(e) => setArchiveFyFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
            >
              <option value="ALL">All Financial Years</option>
              {FINANCIAL_YEARS.map((fy) => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>
          </div>
        }
      >
        {filteredArchiveSlips.length === 0 ? (
          <EmptyState
            title="No Saved Salary Slips Yet"
            description="Generate a salary slip above and click 'Save Salary Slip' to store it securely in the central database."
          />
        ) : (
          <Table
            headers={[
              'Employee',
              'Period & FY',
              'Total Earnings',
              'Total Deductions',
              'Net Pay',
              'Balance Tax',
              'Revision',
              'Actions',
            ]}
          >
            {filteredArchiveSlips.map((rec) => (
              <tr key={rec.id} className="hover:bg-neutral-50">
                <td className="px-3 py-2.5">
                  <div className="text-xs font-bold text-neutral-900">
                    {rec.employeeName} ({rec.employeeNo})
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    {rec.designation} • {rec.department}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-xs font-mono">
                  <div className="font-bold text-neutral-900">
                    {rec.salaryMonth} {rec.salaryYear}
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    FY {rec.financialYear} ({rec.taxRegime})
                  </div>
                </td>
                <td className="px-3 py-2.5 text-xs font-mono text-right">
                  ₹{formatINR(rec.totalEarnings)}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono text-right text-rose-700">
                  ₹{formatINR(rec.totalDeduction)}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono font-extrabold text-right text-emerald-700">
                  ₹{formatINR(rec.netPay)}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono text-right text-sky-800">
                  ₹{formatINR(rec.balanceTaxPayable)}
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <Badge variant="info">v{rec.version || 1}</Badge>
                  <div className="text-[10px] text-neutral-500 mt-0.5">
                    {new Date(rec.updatedAt).toLocaleDateString()}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="primary"
                      icon={<Edit3 className="w-3 h-3" />}
                      onClick={() => {
                        setSelectedEmployeeId(rec.employeeId);
                        setSelectedFinancialYear(rec.financialYear);
                        setSelectedMonth(rec.salaryMonth);
                        setSlip({
                          ...rec,
                          manualOverrides: { ...(rec.manualOverrides || {}) },
                          taxPaidByMonth: { ...rec.taxPaidByMonth },
                        });
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Edit
                    </Button>
                    {canDownloadSlips && (
                      <>
                        <Button
                          size="xs"
                          variant="secondary"
                          icon={<Download className="w-3 h-3" />}
                          onClick={() => handleDownloadDocx(rec)}
                        >
                          Word
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          icon={<Download className="w-3 h-3" />}
                          onClick={() => handleDownloadPdf(rec)}
                        >
                          PDF
                        </Button>
                      </>
                    )}
                    {(rec.revisionHistory || []).length > 0 && (
                      <Button
                        size="xs"
                        variant="outline"
                        icon={<History className="w-3 h-3" />}
                        onClick={() => setHistorySlip(rec)}
                      >
                        History
                      </Button>
                    )}
                    {canDeleteSlips && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSlip(rec)}
                        title="Delete Salary Slip"
                        className="p-1 text-rose-600 hover:text-rose-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {/* REVISION HISTORY MODAL */}
      <Modal
        isOpen={Boolean(historySlip)}
        onClose={() => setHistorySlip(null)}
        size="lg"
        title={
          historySlip
            ? `Revision History — ${historySlip.employeeName} (${historySlip.salaryMonth} ${historySlip.salaryYear})`
            : 'Revision History'
        }
        subtitle="Audit trail of previous versions saved for this salary slip."
      >
        {historySlip && (
          <div className="space-y-3">
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs">
              <span className="font-bold text-emerald-900">
                Current Active Version: v{historySlip.version}
              </span>{' '}
              — Net Pay: <strong>₹{formatINR(historySlip.netPay)}</strong> (Updated by{' '}
              {historySlip.updatedBy} on{' '}
              {new Date(historySlip.updatedAt).toLocaleString()})
            </div>
            <Table
              headers={[
                'Version',
                'Saved At',
                'Saved By',
                'Total Earnings',
                'Total Deductions',
                'Net Pay',
              ]}
            >
              {[...(historySlip.revisionHistory || [])]
                .reverse()
                .map((rev, idx) => (
                  <tr key={`${rev.version}_${idx}`}>
                    <td className="px-3 py-2 text-xs font-bold">v{rev.version}</td>
                    <td className="px-3 py-2 text-xs font-mono">
                      {new Date(rev.savedAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-xs">{rev.savedBy}</td>
                    <td className="px-3 py-2 text-xs font-mono text-right">
                      ₹{formatINR(rev.totalEarnings)}
                    </td>
                    <td className="px-3 py-2 text-xs font-mono text-right">
                      ₹{formatINR(rev.totalDeduction)}
                    </td>
                    <td className="px-3 py-2 text-xs font-mono font-bold text-right">
                      ₹{formatINR(rev.netPay)}
                    </td>
                  </tr>
                ))}
            </Table>
          </div>
        )}
      </Modal>
    </div>
  );
};
