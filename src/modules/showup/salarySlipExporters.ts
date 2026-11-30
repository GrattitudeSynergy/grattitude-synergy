import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import type { SalarySlipRecord } from '../../core/types';
import { formatINR } from './salarySlipEngine';

async function loadLogoBytes(): Promise<{
  bytes: Uint8Array | null;
  dataUrl: string | null;
}> {
  try {
    const res = await fetch('/logo.png');
    if (!res.ok) return { bytes: null, dataUrl: null };
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const dataUrl = `data:image/png;base64,${btoa(binary)}`;
    return { bytes, dataUrl };
  } catch {
    return { bytes: null, dataUrl: null };
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function sanitizeFileSegment(str: string): string {
  return (str || 'Employee').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
}

// ============================================================================
// 1. NATIVE MICROSOFT WORD (.docx) GENERATOR — EXACT REFERENCE TEMPLATE FORMAT
// ============================================================================

const THIN_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: '333333',
};

const CELL_BORDERS = {
  top: THIN_BORDER,
  bottom: THIN_BORDER,
  left: THIN_BORDER,
  right: THIN_BORDER,
};

const CELL_MARGINS = {
  top: 45,
  bottom: 45,
  left: 80,
  right: 80,
};

function makeCell(
  text: string | string[],
  opts?: {
    bold?: boolean;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    colSpan?: number;
    rowSpan?: number;
    widthPct?: number;
    shading?: string;
    fontSize?: number;
    color?: string;
  }
): TableCell {
  const lines = Array.isArray(text) ? text : [text];
  const size = opts?.fontSize ?? 16; // 8pt in half-points
  return new TableCell({
    columnSpan: opts?.colSpan,
    rowSpan: opts?.rowSpan,
    verticalAlign: VerticalAlign.CENTER,
    width: opts?.widthPct
      ? { size: opts.widthPct, type: WidthType.PERCENTAGE }
      : undefined,
    shading: opts?.shading
      ? { type: ShadingType.CLEAR, fill: opts.shading, color: 'auto' }
      : undefined,
    borders: CELL_BORDERS,
    margins: CELL_MARGINS,
    children: lines.map(
      (line) =>
        new Paragraph({
          alignment: opts?.align ?? AlignmentType.LEFT,
          spacing: { before: 10, after: 10 },
          children: [
            new TextRun({
              text: line,
              bold: Boolean(opts?.bold),
              size,
              font: 'Calibri',
              color: opts?.color ?? '111111',
            }),
          ],
        })
    ),
  });
}

export async function downloadSalarySlipDocx(slip: SalarySlipRecord): Promise<void> {
  const { bytes: logoBytes } = await loadLogoBytes();

  const headerParagraphs: Paragraph[] = [];
  if (logoBytes) {
    headerParagraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 60 },
        children: [
          new ImageRun({
            data: logoBytes,
            transformation: { width: 165, height: 46 },
            type: 'png',
          }),
        ],
      })
    );
  }

  headerParagraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 20 },
      children: [
        new TextRun({
          text: slip.companyName,
          bold: true,
          size: 24, // 12pt
          font: 'Calibri',
          color: '111111',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: slip.companyAddress,
          size: 17, // 8.5pt
          font: 'Calibri',
          color: '333333',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 30, after: 100 },
      children: [
        new TextRun({
          text: slip.payslipTitle,
          bold: true,
          size: 20, // 10pt
          font: 'Calibri',
          color: '111111',
        }),
      ],
    })
  );

  // SECTION 1: Employee & Employment Details (4-column bordered table matching reference)
  const employeeTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeCell(['Name:', 'Designation:'], { bold: true, widthPct: 20 }),
          makeCell([slip.employeeName || '-', slip.designation || '-'], { widthPct: 30 }),
          makeCell(['Employee No:', 'Bank Name:'], { bold: true, widthPct: 22 }),
          makeCell([slip.employeeNo || '-', slip.bankName || '-'], { widthPct: 28 }),
        ],
      }),
      new TableRow({
        children: [
          makeCell('Department:', { bold: true }),
          makeCell(slip.department || '-'),
          makeCell('Bank Account No.:', { bold: true }),
          makeCell(slip.bankAccountNo || '-'),
        ],
      }),
      new TableRow({
        children: [
          makeCell('Location:', { bold: true }),
          makeCell(slip.location || '-'),
          makeCell('PAN:', { bold: true }),
          makeCell(slip.pan || '-'),
        ],
      }),
      new TableRow({
        children: [
          makeCell('Effective Work Days:', { bold: true }),
          makeCell(String(slip.effectiveWorkDays ?? 0)),
          makeCell('Last Working Date:', { bold: true }),
          makeCell(slip.lastWorkingDate || ''),
        ],
      }),
      new TableRow({
        children: [
          makeCell(['LOP:', 'Joining Date:'], { bold: true }),
          makeCell([String(slip.lop ?? 0), slip.joiningDate || '-']),
          makeCell('', { bold: true }),
          makeCell(''),
        ],
      }),
    ],
  });

  // SECTION 2: Earnings & Deductions + Net Pay Row
  const earningsDeductionsTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          makeCell('Earnings', { bold: true, widthPct: 34, shading: 'EFEFEF' }),
          makeCell('Amount', {
            bold: true,
            widthPct: 16,
            align: AlignmentType.RIGHT,
            shading: 'EFEFEF',
          }),
          makeCell('Deductions', { bold: true, widthPct: 34, shading: 'EFEFEF' }),
          makeCell('Amount', {
            bold: true,
            widthPct: 16,
            align: AlignmentType.RIGHT,
            shading: 'EFEFEF',
          }),
        ],
      }),
      new TableRow({
        children: [
          makeCell('BASIC'),
          makeCell(formatINR(slip.earningsBasic), { align: AlignmentType.RIGHT }),
          makeCell('PF'),
          makeCell(formatINR(slip.deductionPf, true), { align: AlignmentType.RIGHT }),
        ],
      }),
      new TableRow({
        children: [
          makeCell('HRA'),
          makeCell(formatINR(slip.earningsHra), { align: AlignmentType.RIGHT }),
          makeCell('PROF TAX'),
          makeCell(formatINR(slip.deductionProfTax, true), { align: AlignmentType.RIGHT }),
        ],
      }),
      new TableRow({
        children: [
          makeCell('INTERNET AND TELEPHONE ALLOWANCE'),
          makeCell(formatINR(slip.earningsInternetTelephone), {
            align: AlignmentType.RIGHT,
          }),
          makeCell('INCOME TAX'),
          makeCell(formatINR(slip.deductionIncomeTax, true), {
            align: AlignmentType.RIGHT,
          }),
        ],
      }),
      new TableRow({
        children: [
          makeCell('LTA'),
          makeCell(formatINR(slip.earningsLta), { align: AlignmentType.RIGHT }),
          makeCell(slip.deductionEsic > 0 ? 'ESIC' : ''),
          makeCell(
            slip.deductionEsic > 0 ? formatINR(slip.deductionEsic, true) : '',
            { align: AlignmentType.RIGHT }
          ),
        ],
      }),
      new TableRow({
        children: [
          makeCell('SPECIAL ALLOWANCE'),
          makeCell(formatINR(slip.earningsSpecialAllowance), {
            align: AlignmentType.RIGHT,
          }),
          makeCell(''),
          makeCell(''),
        ],
      }),
      new TableRow({
        children: [
          makeCell('PROFESSIONAL EDUCATION'),
          makeCell(formatINR(slip.earningsProfessionalEducation), {
            align: AlignmentType.RIGHT,
          }),
          makeCell(''),
          makeCell(''),
        ],
      }),
      new TableRow({
        children: [
          makeCell('Total Earnings', { bold: true, shading: 'F7F7F7' }),
          makeCell(formatINR(slip.totalEarnings), {
            bold: true,
            align: AlignmentType.RIGHT,
            shading: 'F7F7F7',
          }),
          makeCell('Total Deduction', { bold: true, shading: 'F7F7F7' }),
          makeCell(formatINR(slip.totalDeduction), {
            bold: true,
            align: AlignmentType.RIGHT,
            shading: 'F7F7F7',
          }),
        ],
      }),
      new TableRow({
        children: [
          makeCell(
            [
              `Net Pay for the Month :   ${formatINR(slip.netPay)}`,
              slip.netPayInWords,
            ],
            {
              bold: true,
              colSpan: 4,
              shading: 'F3F6FA',
              fontSize: 17,
            }
          ),
        ],
      }),
    ],
  });

  // SECTION 3: TDS Details (10-column unified table: Left 4 cols + Right 6 cols)
  const tdsRows: TableRow[] = [
    new TableRow({
      children: [
        makeCell('TDS Details', {
          bold: true,
          colSpan: 10,
          shading: 'E6EBF2',
          fontSize: 17,
        }),
      ],
    }),
    // Header row: Left (Description | Gross | Exempt | Taxable) + Right (Income Tax Deduction)
    new TableRow({
      children: [
        makeCell('Description', { bold: true, widthPct: 20, shading: 'F3F4F6', fontSize: 15 }),
        makeCell('Gross', { bold: true, widthPct: 10, align: AlignmentType.RIGHT, shading: 'F3F4F6', fontSize: 15 }),
        makeCell('Exempt', { bold: true, widthPct: 9, align: AlignmentType.RIGHT, shading: 'F3F4F6', fontSize: 15 }),
        makeCell('Taxable', { bold: true, widthPct: 11, align: AlignmentType.RIGHT, shading: 'F3F4F6', fontSize: 15 }),
        makeCell('Income Tax Deduction', { bold: true, colSpan: 6, widthPct: 50, shading: 'F3F4F6', fontSize: 15 }),
      ],
    }),
  ];

  // Pair left-hand rows (12 rows) with right-hand Income Tax Deduction rows (12 rows)
  const leftSideRows: Array<
    | { kind: 'tds'; label: string; gross: number; exempt: number; taxable: number }
    | { kind: 'header'; label: string }
    | { kind: 'via'; label: string; amount: number }
    | { kind: 'blank' }
  > = [
    { kind: 'tds', label: 'BASIC', ...slip.tdsBasic },
    { kind: 'tds', label: 'HRA', ...slip.tdsHra },
    { kind: 'tds', label: 'INTERNET AND TELEPHONE', ...slip.tdsInternetTelephone },
    { kind: 'tds', label: 'LTA', ...slip.tdsLta },
    { kind: 'tds', label: 'SPECIAL ALLOWANCE', ...slip.tdsSpecialAllowance },
    { kind: 'tds', label: 'PROFESSIONAL EDUCATION', ...slip.tdsProfessionalEducation },
    { kind: 'tds', label: 'VARIABLE PAY', ...slip.tdsVariablePay },
    { kind: 'header', label: 'Deduction Under Chapter VI-A' },
    { kind: 'via', label: 'LIC (Provisional)', amount: slip.viaLicProvisional },
    { kind: 'via', label: 'Public Provident Fund (Provisional)', amount: slip.viaPpfProvisional },
    { kind: 'via', label: 'Interest on Education Loan (Provisional)', amount: slip.viaEducationLoanInterest },
    { kind: 'blank' },
  ];

  const rightSideRows: Array<{ label: string; value: number; bold?: boolean }> = [
    { label: 'Income after Section 10 Exemption', value: slip.incomeAfterSec10Exemption },
    { label: 'Profession Tax', value: slip.annualProfessionTax },
    { label: 'Standard Deduction', value: slip.standardDeduction },
    { label: 'Total VI A Deduction', value: slip.totalViaDeduction },
    { label: 'Taxable Income', value: slip.taxableIncome, bold: true },
    { label: 'Total Tax (Calculated Tax)', value: slip.calculatedTax },
    { label: 'Education Cess (4%)', value: slip.educationCess },
    { label: 'Total Tax Including Cess', value: slip.totalTaxIncludingCess, bold: true },
    { label: 'Tax Deducted (Previous Employer)', value: slip.taxDeductedPrevEmployer },
    { label: 'Tax Deducted Till Date (TDS Paid/Payable)', value: slip.taxDeductedTillDate },
    { label: 'Tax to be Deducted (Balance Tax Payable)', value: slip.balanceTaxPayable, bold: true },
    { label: 'Monthly Projected Tax', value: slip.monthlyProjectedTax, bold: true },
  ];

  for (let i = 0; i < Math.max(leftSideRows.length, rightSideRows.length); i++) {
    const left = leftSideRows[i] || { kind: 'blank' as const };
    const right = rightSideRows[i];
    const rowCells: TableCell[] = [];

    if (left.kind === 'tds') {
      rowCells.push(
        makeCell(left.label, { fontSize: 14 }),
        makeCell(formatINR(left.gross), { align: AlignmentType.RIGHT, fontSize: 14 }),
        makeCell(left.exempt ? formatINR(left.exempt) : '', { align: AlignmentType.RIGHT, fontSize: 14 }),
        makeCell(formatINR(left.taxable), { align: AlignmentType.RIGHT, fontSize: 14 })
      );
    } else if (left.kind === 'header') {
      rowCells.push(
        makeCell(left.label, { bold: true, colSpan: 4, shading: 'F3F4F6', fontSize: 15 })
      );
    } else if (left.kind === 'via') {
      rowCells.push(
        makeCell(left.label, { colSpan: 3, fontSize: 14 }),
        makeCell(formatINR(left.amount), { align: AlignmentType.RIGHT, fontSize: 14 })
      );
    } else {
      rowCells.push(makeCell('', { colSpan: 4, fontSize: 14 }));
    }

    if (right) {
      rowCells.push(
        makeCell(right.label, { bold: right.bold, colSpan: 4, fontSize: 14 }),
        makeCell(formatINR(right.value), {
          bold: right.bold,
          colSpan: 2,
          align: AlignmentType.RIGHT,
          fontSize: 14,
        })
      );
    } else {
      rowCells.push(makeCell('', { colSpan: 6, fontSize: 14 }));
    }

    tdsRows.push(new TableRow({ children: rowCells }));
  }

  // Tax Paid Details (APR-SEP & OCT-MAR) on right 6 columns
  const tp = slip.taxPaidByMonth;
  tdsRows.push(
    new TableRow({
      children: [
        makeCell('', { colSpan: 4, rowSpan: 5 }),
        makeCell('Tax Paid Details', { bold: true, colSpan: 6, shading: 'F3F4F6', fontSize: 15 }),
      ],
    }),
    new TableRow({
      children: (['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP'] as const).map((m) =>
        makeCell(m, { bold: true, align: AlignmentType.CENTER, fontSize: 14, shading: 'FAFAFA' })
      ),
    }),
    new TableRow({
      children: (['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP'] as const).map((m) =>
        makeCell(formatINR(tp[m], true), { align: AlignmentType.CENTER, fontSize: 14 })
      ),
    }),
    new TableRow({
      children: (['OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'] as const).map((m) =>
        makeCell(m, { bold: true, align: AlignmentType.CENTER, fontSize: 14, shading: 'FAFAFA' })
      ),
    }),
    new TableRow({
      children: (['OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'] as const).map((m) =>
        makeCell(formatINR(tp[m], true), { align: AlignmentType.CENTER, fontSize: 14 })
      ),
    })
  );

  const tdsTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: tdsRows,
  });

  const footerParagraphs: Paragraph[] = [
    new Paragraph({
      spacing: { before: 120, after: 40 },
      children: [
        new TextRun({ text: 'Remarks: ', bold: true, size: 16, font: 'Calibri' }),
        new TextRun({ text: slip.remarks || '', size: 16, font: 'Calibri' }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 60, after: 30 },
      children: [
        new TextRun({
          text: slip.computerGeneratedNote,
          italics: true,
          size: 15,
          font: 'Calibri',
          color: '444444',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 20 },
      children: [
        new TextRun({
          text: `Print Date: ${slip.printDate}`,
          size: 15,
          font: 'Calibri',
          color: '555555',
        }),
      ],
    }),
  ];

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 540, // ~0.38 in
              bottom: 540,
              left: 600,
              right: 600,
            },
          },
        },
        children: [
          ...headerParagraphs,
          employeeTable,
          new Paragraph({ spacing: { before: 60, after: 60 } }),
          earningsDeductionsTable,
          new Paragraph({ spacing: { before: 60, after: 60 } }),
          tdsTable,
          ...footerParagraphs,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const fileName = `Salary_Slip_${sanitizeFileSegment(slip.employeeNo)}_${sanitizeFileSegment(
    slip.employeeName
  )}_${slip.salaryMonth}_${slip.salaryYear}.docx`;
  triggerBlobDownload(blob, fileName);
}

// ============================================================================
// 2. NATIVE VECTOR PDF (.pdf) GENERATOR — EXACT A4 SINGLE-PAGE LAYOUT
// ============================================================================

export async function downloadSalarySlipPdf(slip: SalarySlipRecord): Promise<void> {
  const { dataUrl: logoDataUrl } = await loadLogoBytes();
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const pageW = 210;
  const margin = 10;
  const contentW = pageW - margin * 2; // 190mm
  let y = 10;

  pdf.setDrawColor(60, 60, 60);
  pdf.setLineWidth(0.2);

  // Logo
  if (logoDataUrl) {
    try {
      const logoW = 46;
      const logoH = 12.5;
      pdf.addImage(logoDataUrl, 'PNG', (pageW - logoW) / 2, y, logoW, logoH);
      y += logoH + 2;
    } catch {
      // Fallback without logo
    }
  }

  // Company Header
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.setTextColor(17, 17, 17);
  pdf.text(slip.companyName, pageW / 2, y + 3, { align: 'center' });
  y += 6.5;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(55, 55, 55);
  pdf.text(slip.companyAddress, pageW / 2, y + 1.5, { align: 'center' });
  y += 5.5;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(17, 17, 17);
  pdf.text(slip.payslipTitle, pageW / 2, y + 2, { align: 'center' });
  y += 6;

  // Helper for bordered table cells
  const drawCell = (
    x: number,
    topY: number,
    w: number,
    h: number,
    text: string | string[],
    opts?: {
      bold?: boolean;
      align?: 'left' | 'right' | 'center';
      fontSize?: number;
      fill?: [number, number, number];
    }
  ) => {
    if (opts?.fill) {
      pdf.setFillColor(opts.fill[0], opts.fill[1], opts.fill[2]);
      pdf.rect(x, topY, w, h, 'FD');
    } else {
      pdf.rect(x, topY, w, h, 'S');
    }

    const lines = Array.isArray(text) ? text : [text];
    const fs = opts?.fontSize ?? 7.5;
    pdf.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    pdf.setFontSize(fs);
    pdf.setTextColor(20, 20, 20);

    const lineHeight = fs * 0.44;
    const totalTextH = lines.length * lineHeight;
    let startY = topY + (h - totalTextH) / 2 + lineHeight * 0.78;

    for (const line of lines) {
      const safe = String(line ?? '');
      if (opts?.align === 'right') {
        pdf.text(safe, x + w - 1.5, startY, { align: 'right', maxWidth: w - 3 });
      } else if (opts?.align === 'center') {
        pdf.text(safe, x + w / 2, startY, { align: 'center', maxWidth: w - 2 });
      } else {
        pdf.text(safe, x + 1.5, startY, { maxWidth: w - 3 });
      }
      startY += lineHeight;
    }
  };

  // SECTION 1: Employee & Employment Details Table
  const c1 = 38;
  const c2 = 57;
  const c3 = 42;
  const c4 = contentW - c1 - c2 - c3; // 53mm

  const empRows: Array<{
    h: number;
    cells: [string | string[], string | string[], string | string[], string | string[]];
  }> = [
    {
      h: 9.5,
      cells: [
        ['Name:', 'Designation:'],
        [slip.employeeName || '-', slip.designation || '-'],
        ['Employee No:', 'Bank Name:'],
        [slip.employeeNo || '-', slip.bankName || '-'],
      ],
    },
    {
      h: 6,
      cells: ['Department:', slip.department || '-', 'Bank Account No.:', slip.bankAccountNo || '-'],
    },
    {
      h: 6,
      cells: ['Location:', slip.location || '-', 'PAN:', slip.pan || '-'],
    },
    {
      h: 6,
      cells: [
        'Effective Work Days:',
        String(slip.effectiveWorkDays ?? 0),
        'Last Working Date:',
        slip.lastWorkingDate || '',
      ],
    },
    {
      h: 9.5,
      cells: [
        ['LOP:', 'Joining Date:'],
        [String(slip.lop ?? 0), slip.joiningDate || '-'],
        '',
        '',
      ],
    },
  ];

  for (const row of empRows) {
    drawCell(margin, y, c1, row.h, row.cells[0], { bold: true });
    drawCell(margin + c1, y, c2, row.h, row.cells[1]);
    drawCell(margin + c1 + c2, y, c3, row.h, row.cells[2], { bold: true });
    drawCell(margin + c1 + c2 + c3, y, c4, row.h, row.cells[3]);
    y += row.h;
  }

  y += 3;

  // SECTION 2: Earnings & Deductions Table
  const eCol1 = 65;
  const eCol2 = 30;
  const dCol1 = 65;
  const dCol2 = contentW - eCol1 - eCol2 - dCol1; // 30mm

  const rowH = 5.8;
  drawCell(margin, y, eCol1, rowH, 'Earnings', { bold: true, fill: [239, 239, 239] });
  drawCell(margin + eCol1, y, eCol2, rowH, 'Amount', {
    bold: true,
    align: 'right',
    fill: [239, 239, 239],
  });
  drawCell(margin + eCol1 + eCol2, y, dCol1, rowH, 'Deductions', {
    bold: true,
    fill: [239, 239, 239],
  });
  drawCell(margin + eCol1 + eCol2 + dCol1, y, dCol2, rowH, 'Amount', {
    bold: true,
    align: 'right',
    fill: [239, 239, 239],
  });
  y += rowH;

  const edRows: Array<[string, string, string, string]> = [
    ['BASIC', formatINR(slip.earningsBasic), 'PF', formatINR(slip.deductionPf, true)],
    ['HRA', formatINR(slip.earningsHra), 'PROF TAX', formatINR(slip.deductionProfTax, true)],
    [
      'INTERNET AND TELEPHONE ALLOWANCE',
      formatINR(slip.earningsInternetTelephone),
      'INCOME TAX',
      formatINR(slip.deductionIncomeTax, true),
    ],
    [
      'LTA',
      formatINR(slip.earningsLta),
      slip.deductionEsic > 0 ? 'ESIC' : '',
      slip.deductionEsic > 0 ? formatINR(slip.deductionEsic, true) : '',
    ],
    ['SPECIAL ALLOWANCE', formatINR(slip.earningsSpecialAllowance), '', ''],
    ['PROFESSIONAL EDUCATION', formatINR(slip.earningsProfessionalEducation), '', ''],
  ];

  for (const r of edRows) {
    drawCell(margin, y, eCol1, rowH, r[0], { fontSize: 7.2 });
    drawCell(margin + eCol1, y, eCol2, rowH, r[1], { align: 'right', fontSize: 7.2 });
    drawCell(margin + eCol1 + eCol2, y, dCol1, rowH, r[2], { fontSize: 7.2 });
    drawCell(margin + eCol1 + eCol2 + dCol1, y, dCol2, rowH, r[3], {
      align: 'right',
      fontSize: 7.2,
    });
    y += rowH;
  }

  // Totals row
  drawCell(margin, y, eCol1, rowH, 'Total Earnings', { bold: true, fill: [247, 247, 247] });
  drawCell(margin + eCol1, y, eCol2, rowH, formatINR(slip.totalEarnings), {
    bold: true,
    align: 'right',
    fill: [247, 247, 247],
  });
  drawCell(margin + eCol1 + eCol2, y, dCol1, rowH, 'Total Deduction', {
    bold: true,
    fill: [247, 247, 247],
  });
  drawCell(margin + eCol1 + eCol2 + dCol1, y, dCol2, rowH, formatINR(slip.totalDeduction), {
    bold: true,
    align: 'right',
    fill: [247, 247, 247],
  });
  y += rowH;

  // Net Pay Banner Row
  drawCell(
    margin,
    y,
    contentW,
    9.5,
    [
      `Net Pay for the Month :   ${formatINR(slip.netPay)}`,
      slip.netPayInWords,
    ],
    { bold: true, fontSize: 8.2, fill: [243, 246, 250] }
  );
  y += 12.5;

  // SECTION 3: TDS Details
  const tdsH = 5.4;
  drawCell(margin, y, contentW, 6, 'TDS Details', {
    bold: true,
    fontSize: 8.2,
    fill: [230, 235, 242],
  });
  y += 6;

  const leftW = 95;
  const rightW = contentW - leftW; // 95mm
  const lDesc = 39;
  const lGross = 19;
  const lExempt = 17;
  const lTax = leftW - lDesc - lGross - lExempt; // 20mm
  const rLabel = 67;
  const rVal = rightW - rLabel; // 28mm

  // Sub-headers
  drawCell(margin, y, lDesc, tdsH, 'Description', { bold: true, fontSize: 7, fill: [243, 244, 246] });
  drawCell(margin + lDesc, y, lGross, tdsH, 'Gross', { bold: true, align: 'right', fontSize: 7, fill: [243, 244, 246] });
  drawCell(margin + lDesc + lGross, y, lExempt, tdsH, 'Exempt', { bold: true, align: 'right', fontSize: 7, fill: [243, 244, 246] });
  drawCell(margin + lDesc + lGross + lExempt, y, lTax, tdsH, 'Taxable', { bold: true, align: 'right', fontSize: 7, fill: [243, 244, 246] });
  drawCell(margin + leftW, y, rightW, tdsH, 'Income Tax Deduction', { bold: true, fontSize: 7, fill: [243, 244, 246] });
  y += tdsH;

  const leftRows: Array<
    | { kind: 'tds'; label: string; gross: number; exempt: number; taxable: number }
    | { kind: 'header'; label: string }
    | { kind: 'via'; label: string; amount: number }
    | { kind: 'blank' }
  > = [
    { kind: 'tds', label: 'BASIC', ...slip.tdsBasic },
    { kind: 'tds', label: 'HRA', ...slip.tdsHra },
    { kind: 'tds', label: 'INTERNET AND TELEPHONE', ...slip.tdsInternetTelephone },
    { kind: 'tds', label: 'LTA', ...slip.tdsLta },
    { kind: 'tds', label: 'SPECIAL ALLOWANCE', ...slip.tdsSpecialAllowance },
    { kind: 'tds', label: 'PROFESSIONAL EDUCATION', ...slip.tdsProfessionalEducation },
    { kind: 'tds', label: 'VARIABLE PAY', ...slip.tdsVariablePay },
    { kind: 'header', label: 'Deduction Under Chapter VI-A' },
    { kind: 'via', label: 'LIC (Provisional)', amount: slip.viaLicProvisional },
    { kind: 'via', label: 'Public Provident Fund (Provisional)', amount: slip.viaPpfProvisional },
    { kind: 'via', label: 'Interest on Education Loan (Provisional)', amount: slip.viaEducationLoanInterest },
    { kind: 'blank' },
  ];

  const rightRows: Array<{ label: string; value: number; bold?: boolean }> = [
    { label: 'Income after Section 10 Exemption', value: slip.incomeAfterSec10Exemption },
    { label: 'Profession Tax', value: slip.annualProfessionTax },
    { label: 'Standard Deduction', value: slip.standardDeduction },
    { label: 'Total VI A Deduction', value: slip.totalViaDeduction },
    { label: 'Taxable Income', value: slip.taxableIncome, bold: true },
    { label: 'Total Tax (Calculated Tax)', value: slip.calculatedTax },
    { label: 'Education Cess (4%)', value: slip.educationCess },
    { label: 'Total Tax Including Cess', value: slip.totalTaxIncludingCess, bold: true },
    { label: 'Tax Deducted (Previous Employer)', value: slip.taxDeductedPrevEmployer },
    { label: 'Tax Deducted Till Date (TDS Paid/Payable)', value: slip.taxDeductedTillDate },
    { label: 'Tax to be Deducted (Balance Tax Payable)', value: slip.balanceTaxPayable, bold: true },
    { label: 'Monthly Projected Tax', value: slip.monthlyProjectedTax, bold: true },
  ];

  for (let i = 0; i < 12; i++) {
    const l = leftRows[i];
    const r = rightRows[i];

    if (l.kind === 'tds') {
      drawCell(margin, y, lDesc, tdsH, l.label, { fontSize: 6.7 });
      drawCell(margin + lDesc, y, lGross, tdsH, formatINR(l.gross), { align: 'right', fontSize: 6.7 });
      drawCell(margin + lDesc + lGross, y, lExempt, tdsH, l.exempt ? formatINR(l.exempt) : '', { align: 'right', fontSize: 6.7 });
      drawCell(margin + lDesc + lGross + lExempt, y, lTax, tdsH, formatINR(l.taxable), { align: 'right', fontSize: 6.7 });
    } else if (l.kind === 'header') {
      drawCell(margin, y, leftW, tdsH, l.label, { bold: true, fontSize: 7, fill: [243, 244, 246] });
    } else if (l.kind === 'via') {
      drawCell(margin, y, leftW - lTax, tdsH, l.label, { fontSize: 6.7 });
      drawCell(margin + leftW - lTax, y, lTax, tdsH, formatINR(l.amount), { align: 'right', fontSize: 6.7 });
    } else {
      drawCell(margin, y, leftW, tdsH, '', { fontSize: 6.7 });
    }

    drawCell(margin + leftW, y, rLabel, tdsH, r.label, { bold: r.bold, fontSize: 6.8 });
    drawCell(margin + leftW + rLabel, y, rVal, tdsH, formatINR(r.value), {
      bold: r.bold,
      align: 'right',
      fontSize: 6.8,
    });
    y += tdsH;
  }

  // Tax Paid Details block (bottom-right 6-col grid, empty left box)
  const tpH = 5.2;
  drawCell(margin, y, leftW, tpH * 5, '');
  drawCell(margin + leftW, y, rightW, tpH, 'Tax Paid Details', {
    bold: true,
    fontSize: 7,
    fill: [243, 244, 246],
  });
  const mColW = rightW / 6;
  const tp = slip.taxPaidByMonth;

  const row1Months = ['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP'] as const;
  const row2Months = ['OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'] as const;

  row1Months.forEach((m, idx) => {
    drawCell(margin + leftW + idx * mColW, y + tpH, mColW, tpH, m, {
      bold: true,
      align: 'center',
      fontSize: 6.6,
      fill: [250, 250, 250],
    });
    drawCell(margin + leftW + idx * mColW, y + tpH * 2, mColW, tpH, formatINR(tp[m], true), {
      align: 'center',
      fontSize: 6.6,
    });
  });

  row2Months.forEach((m, idx) => {
    drawCell(margin + leftW + idx * mColW, y + tpH * 3, mColW, tpH, m, {
      bold: true,
      align: 'center',
      fontSize: 6.6,
      fill: [250, 250, 250],
    });
    drawCell(margin + leftW + idx * mColW, y + tpH * 4, mColW, tpH, formatINR(tp[m], true), {
      align: 'center',
      fontSize: 6.6,
    });
  });

  y += tpH * 5 + 4;

  // Footer
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.8);
  pdf.setTextColor(25, 25, 25);
  pdf.text(`Remarks: ${slip.remarks || ''}`, margin, y);
  y += 5;

  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(7.5);
  pdf.setTextColor(80, 80, 80);
  pdf.text(slip.computerGeneratedNote, pageW / 2, y, { align: 'center' });
  y += 4.5;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.2);
  pdf.text(`Print Date: ${slip.printDate}`, pageW - margin, y, { align: 'right' });

  const fileName = `Salary_Slip_${sanitizeFileSegment(slip.employeeNo)}_${sanitizeFileSegment(
    slip.employeeName
  )}_${slip.salaryMonth}_${slip.salaryYear}.pdf`;
  pdf.save(fileName);
}
