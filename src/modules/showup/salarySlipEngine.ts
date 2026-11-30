import type {
  Employee,
  SalarySlipRecord,
  SalarySlipTaxPaidByMonth,
  ShowupSalaryStructure,
  TaxRegimeType,
} from '../../core/types';

export const FINANCIAL_YEARS = [
  '2024-25',
  '2025-26',
  '2026-27',
  '2027-28',
  '2028-29',
];

export const FY_MONTHS: Array<{
  name: string;
  short: keyof SalarySlipTaxPaidByMonth;
  calendarMonth: number; // 1-12
  fyOrder: number; // 1 (Apr) to 12 (Mar)
}> = [
  { name: 'April', short: 'APR', calendarMonth: 4, fyOrder: 1 },
  { name: 'May', short: 'MAY', calendarMonth: 5, fyOrder: 2 },
  { name: 'June', short: 'JUN', calendarMonth: 6, fyOrder: 3 },
  { name: 'July', short: 'JUL', calendarMonth: 7, fyOrder: 4 },
  { name: 'August', short: 'AUG', calendarMonth: 8, fyOrder: 5 },
  { name: 'September', short: 'SEP', calendarMonth: 9, fyOrder: 6 },
  { name: 'October', short: 'OCT', calendarMonth: 10, fyOrder: 7 },
  { name: 'November', short: 'NOV', calendarMonth: 11, fyOrder: 8 },
  { name: 'December', short: 'DEC', calendarMonth: 12, fyOrder: 9 },
  { name: 'January', short: 'JAN', calendarMonth: 1, fyOrder: 10 },
  { name: 'February', short: 'FEB', calendarMonth: 2, fyOrder: 11 },
  { name: 'March', short: 'MAR', calendarMonth: 3, fyOrder: 12 },
];

export const DEFAULT_COMPANY_NAME = 'GRATTITUDE SYNERGY LLP';
export const DEFAULT_COMPANY_ADDRESS =
  'Office 301, 3rd Floor, Anandi Complex, Off Aundh Wakad Road, Vishal Nagar, Pune 411027';
export const DEFAULT_COMPUTER_NOTE =
  'This is a computer-generated pay slip and does not require a signature';

export function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatINR(val: number, dashIfZero = false): string {
  const num = Number.isFinite(val) ? val : 0;
  if (dashIfZero && Math.abs(num) < 0.005) return '-';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function getCalendarYearForFyMonth(
  financialYear: string,
  monthName: string
): number {
  const startYear = parseInt(financialYear.split('-')[0], 10) || new Date().getFullYear();
  const meta = FY_MONTHS.find((m) => m.name === monthName) || FY_MONTHS[0];
  return meta.calendarMonth >= 4 ? startYear : startYear + 1;
}

export function getMonthKeyForFyMonth(
  financialYear: string,
  monthName: string
): string {
  const year = getCalendarYearForFyMonth(financialYear, monthName);
  const meta = FY_MONTHS.find((m) => m.name === monthName) || FY_MONTHS[0];
  return `${year}-${String(meta.calendarMonth).padStart(2, '0')}`;
}

export function getDaysInMonth(year: number, calendarMonth: number): number {
  return new Date(year, calendarMonth, 0).getDate();
}

export function getCurrentFinancialYear(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const startYear = m >= 4 ? y : y - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

export function formatReadableDate(isoDate?: string): string {
  if (!isoDate) return '';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatPrintTimestamp(date = new Date()): string {
  const month = date.toLocaleString('en-US', { month: 'long' });
  const day = date.getDate();
  const year = date.getFullYear();
  const time = date.toLocaleString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${month} ${day}, ${year} ${time}`;
}

/**
 * Converts a number into Indian Rupee words matching the payslip format:
 * e.g. 52000 -> "(Rupees Fifty-Two Thousand Only)"
 */
export function numberToIndianWords(amount: number): string {
  const rounded = Math.round(Math.max(0, Number.isFinite(amount) ? amount : 0));
  if (rounded === 0) return '(Rupees Zero Only)';

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  const twoDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return o > 0 ? `${tens[t]}-${ones[o]}` : tens[t];
  };

  const threeDigits = (n: number): string => {
    const h = Math.floor(n / 100);
    const rem = n % 100;
    const parts: string[] = [];
    if (h > 0) parts.push(`${ones[h]} Hundred`);
    if (rem > 0) parts.push(twoDigits(rem));
    return parts.join(' ');
  };

  let n = rounded;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const rest = n;

  const words: string[] = [];
  if (crore > 0) words.push(`${twoDigits(crore)} Crore`);
  if (lakh > 0) words.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) words.push(`${twoDigits(thousand)} Thousand`);
  if (rest > 0) words.push(threeDigits(rest));

  return `(Rupees ${words.join(' ')} Only)`;
}

/**
 * Income Tax Slab & Section 87A Rebate Calculation
 * Based directly on the uploaded Reference Images (India Income Tax Act, 1961):
 * - New Tax Regime u/s 115BAC:
 *     0 - 4,00,000: Nil
 *     4,00,001 - 8,00,000: 5%
 *     8,00,001 - 12,00,000: 10%
 *     12,00,001 - 16,00,000: 15%
 *     16,00,001 - 20,00,000: 20%
 *     20,00,001 - 24,00,000: 25%
 *     Above 24,00,000: 30%
 *     Rebate u/s 87A: Up to ₹60,000 if Taxable Income <= ₹12,00,000
 * - Old Tax Regime:
 *     0 - 2,50,000: Nil
 *     2,50,001 - 5,00,000: 5%
 *     5,00,001 - 10,00,000: 20%
 *     Above 10,00,000: 30%
 *     Rebate u/s 87A: Up to ₹12,500 if Taxable Income <= ₹5,00,000
 */
export function computeIncomeTaxFromSlabs(
  taxableIncome: number,
  regime: TaxRegimeType
): {
  grossSlabTax: number;
  rebate87A: number;
  calculatedTax: number;
  educationCess: number;
  totalTaxIncludingCess: number;
} {
  const income = Math.max(0, round2(taxableIncome));
  let slabTax = 0;

  if (regime === 'NEW') {
    if (income <= 400000) {
      slabTax = 0;
    } else if (income <= 800000) {
      slabTax = (income - 400000) * 0.05;
    } else if (income <= 1200000) {
      slabTax = 20000 + (income - 800000) * 0.10;
    } else if (income <= 1600000) {
      slabTax = 60000 + (income - 1200000) * 0.15;
    } else if (income <= 2000000) {
      slabTax = 120000 + (income - 1600000) * 0.20;
    } else if (income <= 2400000) {
      slabTax = 200000 + (income - 2000000) * 0.25;
    } else {
      slabTax = 300000 + (income - 2400000) * 0.30;
    }
  } else {
    // OLD TAX REGIME
    if (income <= 250000) {
      slabTax = 0;
    } else if (income <= 500000) {
      slabTax = (income - 250000) * 0.05;
    } else if (income <= 1000000) {
      slabTax = 12500 + (income - 500000) * 0.20;
    } else {
      slabTax = 112500 + (income - 1000000) * 0.30;
    }
  }

  slabTax = round2(slabTax);

  // Rebate u/s 87A
  let rebate87A = 0;
  if (regime === 'NEW' && income <= 1200000) {
    rebate87A = Math.min(slabTax, 60000);
  } else if (regime === 'OLD' && income <= 500000) {
    rebate87A = Math.min(slabTax, 12500);
  }
  rebate87A = round2(rebate87A);

  // Step 1: Calculated Tax
  const calculatedTax = Math.max(0, round2(slabTax - rebate87A));
  // Step 2: 4% Health & Education Cess
  const educationCess = round2(calculatedTax * 0.04);
  // Step 3: Total Tax Including Cess
  const totalTaxIncludingCess = round2(calculatedTax + educationCess);

  return {
    grossSlabTax: slabTax,
    rebate87A,
    calculatedTax,
    educationCess,
    totalTaxIncludingCess,
  };
}

/**
 * Default Profession Tax (Maharashtra / Pune slab from Excel sheet):
 * ₹200/month for 11 months, ₹300 in February (₹2,500/year).
 */
export function getDefaultMonthlyProfessionTax(
  monthName: string,
  monthlyGross: number,
  isAssociate?: boolean
): number {
  if (isAssociate || monthlyGross <= 0) return 0;
  return monthName === 'February' ? 300 : 200;
}

export function getDefaultAnnualProfessionTax(
  monthlyGross: number,
  isAssociate?: boolean
): number {
  if (isAssociate || monthlyGross <= 0) return 0;
  return 2500; // 11 * 200 + 300 (Feb)
}

export function createEmptyTaxPaidByMonth(): SalarySlipTaxPaidByMonth {
  return {
    APR: 0,
    MAY: 0,
    JUN: 0,
    JUL: 0,
    AUG: 0,
    SEP: 0,
    OCT: 0,
    NOV: 0,
    DEC: 0,
    JAN: 0,
    FEB: 0,
    MAR: 0,
  };
}

/**
 * Recalculates all dependent fields on a SalarySlipRecord while respecting
 * any field explicitly marked as manually overridden by Admin.
 */
export function recalculateSalarySlip(
  draft: SalarySlipRecord,
  options?: {
    recomputeSplitFromBase?: boolean;
    recomputeAnnualTdsFromMonthly?: boolean;
    isAssociate?: boolean;
  }
): SalarySlipRecord {
  const ov = draft.manualOverrides || {};
  const next: SalarySlipRecord = {
    ...draft,
    tdsBasic: { ...draft.tdsBasic },
    tdsHra: { ...draft.tdsHra },
    tdsInternetTelephone: { ...draft.tdsInternetTelephone },
    tdsLta: { ...draft.tdsLta },
    tdsSpecialAllowance: { ...draft.tdsSpecialAllowance },
    tdsProfessionalEducation: { ...draft.tdsProfessionalEducation },
    tdsVariablePay: { ...draft.tdsVariablePay },
    taxPaidByMonth: { ...draft.taxPaidByMonth },
    manualOverrides: { ...ov },
  };

  // 1. Dynamic Salary Split (Excel formula: Basic 50%, HRA 40%, Special Allowance remaining 10%)
  if (options?.recomputeSplitFromBase) {
    const base = Math.max(0, round2(next.monthlySalaryBase));
    if (!ov.earningsBasic) {
      next.earningsBasic = round2((base * next.basicPercent) / 100);
    }
    if (!ov.earningsHra) {
      next.earningsHra = round2((base * next.hraPercent) / 100);
    }
    if (!ov.earningsSpecialAllowance) {
      const remaining = round2(base - next.earningsBasic - next.earningsHra);
      next.earningsSpecialAllowance = Math.max(0, remaining);
    }
  }

  // 2. Total Monthly Earnings
  if (!ov.totalEarnings) {
    next.totalEarnings = round2(
      next.earningsBasic +
        next.earningsHra +
        next.earningsInternetTelephone +
        next.earningsLta +
        next.earningsSpecialAllowance +
        next.earningsProfessionalEducation
    );
  }

  // 3. Default Profession Tax (₹200, ₹300 in February) unless overridden
  if (!ov.deductionProfTax) {
    next.deductionProfTax = getDefaultMonthlyProfessionTax(
      next.salaryMonth,
      next.totalEarnings,
      options?.isAssociate
    );
  }

  // 4. Annual / Projected TDS Left Table (12 months annual projection by default unless overridden)
  const monthsMultiplier = 12;
  if (options?.recomputeAnnualTdsFromMonthly) {
    if (!ov['tdsBasic.gross']) next.tdsBasic.gross = round2(next.earningsBasic * monthsMultiplier);
    if (!ov['tdsHra.gross']) next.tdsHra.gross = round2(next.earningsHra * monthsMultiplier);
    if (!ov['tdsInternetTelephone.gross'])
      next.tdsInternetTelephone.gross = round2(next.earningsInternetTelephone * monthsMultiplier);
    if (!ov['tdsLta.gross']) next.tdsLta.gross = round2(next.earningsLta * monthsMultiplier);
    if (!ov['tdsSpecialAllowance.gross'])
      next.tdsSpecialAllowance.gross = round2(next.earningsSpecialAllowance * monthsMultiplier);
    if (!ov['tdsProfessionalEducation.gross'])
      next.tdsProfessionalEducation.gross = round2(
        next.earningsProfessionalEducation * monthsMultiplier
      );
  }

  // Compute Taxable = max(0, Gross - Exempt) for each TDS row unless overridden
  const tdsRows: Array<
    keyof Pick<
      SalarySlipRecord,
      | 'tdsBasic'
      | 'tdsHra'
      | 'tdsInternetTelephone'
      | 'tdsLta'
      | 'tdsSpecialAllowance'
      | 'tdsProfessionalEducation'
      | 'tdsVariablePay'
    >
  > = [
    'tdsBasic',
    'tdsHra',
    'tdsInternetTelephone',
    'tdsLta',
    'tdsSpecialAllowance',
    'tdsProfessionalEducation',
    'tdsVariablePay',
  ];

  for (const key of tdsRows) {
    if (!ov[`${key}.taxable`]) {
      next[key].taxable = Math.max(0, round2(next[key].gross - next[key].exempt));
    }
  }

  // 5. Income Tax Deduction — Right Table
  if (!ov.incomeAfterSec10Exemption) {
    next.incomeAfterSec10Exemption = round2(
      next.tdsBasic.taxable +
        next.tdsHra.taxable +
        next.tdsInternetTelephone.taxable +
        next.tdsLta.taxable +
        next.tdsSpecialAllowance.taxable +
        next.tdsProfessionalEducation.taxable +
        next.tdsVariablePay.taxable
    );
  }

  if (!ov.annualProfessionTax) {
    next.annualProfessionTax = getDefaultAnnualProfessionTax(
      next.totalEarnings,
      options?.isAssociate
    );
  }

  if (!ov.standardDeduction) {
    const stdCap = next.taxRegime === 'NEW' ? 75000 : 50000;
    next.standardDeduction = Math.min(stdCap, Math.max(0, next.incomeAfterSec10Exemption));
  }

  if (!ov.totalViaDeduction) {
    const rawVia = round2(
      next.viaLicProvisional + next.viaPpfProvisional + next.viaEducationLoanInterest
    );
    next.totalViaDeduction = next.taxRegime === 'OLD' ? rawVia : 0;
  }

  if (!ov.taxableIncome) {
    // In New Regime, Profession Tax deduction u/s 16(iii) is typically not allowed,
    // while Old Regime allows PT + Standard Deduction + Chapter VI-A.
    // Note: The reference Word doc shows Profession Tax subtracted on the right panel;
    // we deduct annualProfessionTax when present (or Admin can edit to 0 anytime).
    next.taxableIncome = Math.max(
      0,
      round2(
        next.incomeAfterSec10Exemption -
          next.annualProfessionTax -
          next.standardDeduction -
          next.totalViaDeduction
      )
    );
  }

  // 6. Tax & TDS 5-Step Sequence
  const slabResult = computeIncomeTaxFromSlabs(next.taxableIncome, next.taxRegime);

  if (!ov.rebate87A) {
    next.rebate87A = slabResult.rebate87A;
  }
  // Step 1: Calculated Tax
  if (!ov.calculatedTax) {
    next.calculatedTax = slabResult.calculatedTax;
  }
  // Step 2: 4% Education Cess = Calculated Tax × 4%
  if (!ov.educationCess) {
    next.educationCess = round2(next.calculatedTax * 0.04);
  }
  // Step 3: Total Tax Including Cess = Calculated Tax + Education Cess
  if (!ov.totalTaxIncludingCess) {
    next.totalTaxIncludingCess = round2(next.calculatedTax + next.educationCess);
  }
  // Step 4: TDS Paid/Payable Till Date (sum of monthly tax paid table unless manually edited)
  if (!ov.taxDeductedTillDate) {
    const sumPaid = Object.values(next.taxPaidByMonth).reduce(
      (acc, v) => acc + (Number.isFinite(v) ? v : 0),
      0
    );
    next.taxDeductedTillDate = round2(sumPaid);
  }
  // Step 5: Balance Tax Payable = Total Tax Including Cess - Previous Employer TDS - TDS Paid Till Date
  if (!ov.balanceTaxPayable) {
    next.balanceTaxPayable = Math.max(
      0,
      round2(
        next.totalTaxIncludingCess -
          next.taxDeductedPrevEmployer -
          next.taxDeductedTillDate
      )
    );
  }

  // Monthly Projected Tax = Balance Tax Payable / Remaining Months in FY (including current month)
  const monthMeta = FY_MONTHS.find((m) => m.name === next.salaryMonth) || FY_MONTHS[0];
  const remainingMonths = Math.max(1, 13 - monthMeta.fyOrder);
  if (!ov.monthlyProjectedTax) {
    next.monthlyProjectedTax = round2(next.balanceTaxPayable / remainingMonths);
  }

  // Link monthly Income Tax deduction to monthlyProjectedTax unless manually edited
  if (!ov.deductionIncomeTax) {
    next.deductionIncomeTax = next.monthlyProjectedTax;
  }

  // 7. Total Monthly Deductions & Net Pay
  if (!ov.totalDeduction) {
    next.totalDeduction = round2(
      next.deductionPf +
        next.deductionProfTax +
        next.deductionIncomeTax +
        next.deductionEsic
    );
  }

  if (!ov.netPay) {
    next.netPay = Math.max(0, round2(next.totalEarnings - next.totalDeduction));
  }

  if (!ov.netPayInWords) {
    next.netPayInWords = numberToIndianWords(next.netPay);
  }

  return next;
}

/**
 * Builds a fresh SalarySlipRecord for an Employee + Month + Financial Year
 * dynamically from their Employee profile, existing ShowupSalaryStructure (if any),
 * and previously saved slips in the same FY (to auto-populate prior months' TDS paid!).
 */
export function buildInitialSalarySlip(params: {
  employee: Employee;
  salaryMonth: string;
  financialYear: string;
  salaryStructure?: ShowupSalaryStructure | null;
  priorSlipsInFy?: SalarySlipRecord[];
  createdBy: string;
}): SalarySlipRecord {
  const {
    employee,
    salaryMonth,
    financialYear,
    salaryStructure,
    priorSlipsInFy = [],
    createdBy,
  } = params;

  const salaryYear = getCalendarYearForFyMonth(financialYear, salaryMonth);
  const monthKey = getMonthKeyForFyMonth(financialYear, salaryMonth);
  const monthMeta = FY_MONTHS.find((m) => m.name === salaryMonth) || FY_MONTHS[0];
  const daysInMonth = getDaysInMonth(salaryYear, monthMeta.calendarMonth);

  // Pull dynamic monthly salary base from ShowupSalaryStructure or latest slip in FY (never hardcoded!)
  const latestPriorSlip = [...priorSlipsInFy].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  )[0];

  const monthlySalaryBase =
    latestPriorSlip?.monthlySalaryBase ??
    salaryStructure?.monthlyGross ??
    0;

  const basicPercent = latestPriorSlip?.basicPercent ?? 50;
  const hraPercent = latestPriorSlip?.hraPercent ?? 40;
  const specialAllowancePercent = latestPriorSlip?.specialAllowancePercent ?? 10;
  const taxRegime: TaxRegimeType = latestPriorSlip?.taxRegime ?? 'NEW';

  // Auto-populate prior months' TDS paid from existing saved slips in this FY
  const taxPaidByMonth = createEmptyTaxPaidByMonth();
  for (const prev of priorSlipsInFy) {
    const prevMeta = FY_MONTHS.find((m) => m.name === prev.salaryMonth);
    if (prevMeta && prevMeta.fyOrder < monthMeta.fyOrder) {
      taxPaidByMonth[prevMeta.short] = round2(prev.deductionIncomeTax || 0);
    }
  }

  const nowIso = new Date().toISOString();
  const slipId = `slip_${employee.id}_${financialYear}_${monthKey}`;

  const rawSlip: SalarySlipRecord = {
    id: slipId,
    employeeId: employee.id,
    financialYear,
    salaryMonth,
    salaryYear,
    monthKey,

    companyName: DEFAULT_COMPANY_NAME,
    companyAddress: DEFAULT_COMPANY_ADDRESS,
    payslipTitle: `Payslip for the month of ${salaryMonth} - ${salaryYear}`,

    employeeName: employee.name,
    designation: employee.designation || '',
    employeeNo: employee.ecode || employee.id,
    bankName: employee.bank?.bankName || '',
    department: employee.department || '',
    bankAccountNo: employee.bank?.accountNumber || '',
    location: employee.employment?.workLocation || 'Pune',
    pan: employee.legalIdentity?.panNumber || '',
    effectiveWorkDays: daysInMonth,
    lastWorkingDate: '',
    lop: 0,
    joiningDate: formatReadableDate(employee.dateOfJoining),

    monthlySalaryBase,
    basicPercent,
    hraPercent,
    specialAllowancePercent,
    taxRegime,

    earningsBasic: 0,
    earningsHra: 0,
    earningsInternetTelephone: latestPriorSlip?.earningsInternetTelephone ?? 0,
    earningsLta: latestPriorSlip?.earningsLta ?? 0,
    earningsSpecialAllowance: 0,
    earningsProfessionalEducation: latestPriorSlip?.earningsProfessionalEducation ?? 0,
    totalEarnings: 0,

    deductionPf: latestPriorSlip?.deductionPf ?? 0,
    deductionProfTax: getDefaultMonthlyProfessionTax(
      salaryMonth,
      monthlySalaryBase,
      employee.isAssociate
    ),
    deductionIncomeTax: 0,
    deductionEsic: latestPriorSlip?.deductionEsic ?? 0,
    totalDeduction: 0,

    netPay: 0,
    netPayInWords: '(Rupees Zero Only)',

    tdsBasic: { gross: 0, exempt: 0, taxable: 0 },
    tdsHra: { gross: 0, exempt: 0, taxable: 0 },
    tdsInternetTelephone: { gross: 0, exempt: 0, taxable: 0 },
    tdsLta: { gross: 0, exempt: 0, taxable: 0 },
    tdsSpecialAllowance: { gross: 0, exempt: 0, taxable: 0 },
    tdsProfessionalEducation: { gross: 0, exempt: 0, taxable: 0 },
    tdsVariablePay: { gross: 0, exempt: 0, taxable: 0 },

    viaLicProvisional: latestPriorSlip?.viaLicProvisional ?? 0,
    viaPpfProvisional: latestPriorSlip?.viaPpfProvisional ?? 0,
    viaEducationLoanInterest: latestPriorSlip?.viaEducationLoanInterest ?? 0,

    incomeAfterSec10Exemption: 0,
    annualProfessionTax: getDefaultAnnualProfessionTax(
      monthlySalaryBase,
      employee.isAssociate
    ),
    standardDeduction: taxRegime === 'NEW' ? 75000 : 50000,
    totalViaDeduction: 0,
    taxableIncome: 0,
    rebate87A: 0,
    calculatedTax: 0,
    educationCess: 0,
    totalTaxIncludingCess: 0,
    taxDeductedPrevEmployer: latestPriorSlip?.taxDeductedPrevEmployer ?? 0,
    taxDeductedTillDate: 0,
    balanceTaxPayable: 0,
    monthlyProjectedTax: 0,

    taxPaidByMonth,

    remarks: '',
    computerGeneratedNote: DEFAULT_COMPUTER_NOTE,
    printDate: formatPrintTimestamp(),

    manualOverrides: {},
    version: 1,
    revisionHistory: [],
    createdBy,
    createdAt: nowIso,
    updatedBy: createdBy,
    updatedAt: nowIso,
  };

  return recalculateSalarySlip(rawSlip, {
    recomputeSplitFromBase: true,
    recomputeAnnualTdsFromMonthly: true,
    isAssociate: employee.isAssociate,
  });
}
