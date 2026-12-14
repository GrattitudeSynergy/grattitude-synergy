import { jsPDF } from 'jspdf';
import { PermissionsService } from '../../core/services/permissionsService';
import {
  extractAttendanceSessions,
  formatDurationMsToHHMM,
  getRecordNetDurationMs,
} from './policyEngine';
import { normalizeLocationStatus } from './locationEngine';
import type {
  Employee,
  ShowupAttendanceRecord,
  AttendanceGeoLocation,
} from '../../core/types';

// ============================================================================
// ATTENDANCE PDF EXPORTER (Timestamps, Locations, GPS & Multi-Session Details)
// ============================================================================

interface PdfSessionRow {
  date: string;
  sessionLabel: string;
  checkInTime: string;
  checkInLocation: string;
  checkOutTime: string;
  checkOutLocation: string;
  sessionDuration: string;
  dayTotalDuration: string;
  status: string;
}

function formatClockTimestamp(iso?: string): string {
  if (!iso) return '--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function formatLocationDetail(
  statusRaw?: string,
  gps?: AttendanceGeoLocation,
  distanceMeters?: number,
  unavailableReason?: string
): string {
  const norm = normalizeLocationStatus(statusRaw || gps?.locationStatus);
  const parts: string[] = [norm];
  const dist =
    typeof distanceMeters === 'number' && Number.isFinite(distanceMeters)
      ? distanceMeters
      : typeof gps?.distanceFromOfficeMeters === 'number' &&
        Number.isFinite(gps.distanceFromOfficeMeters)
      ? gps.distanceFromOfficeMeters
      : undefined;

  if (dist !== undefined) {
    parts.push(
      dist >= 1000 ? `${(dist / 1000).toFixed(2)} km` : `${Math.round(dist)} m`
    );
  }
  if (
    gps &&
    typeof gps.latitude === 'number' &&
    typeof gps.longitude === 'number' &&
    Number.isFinite(gps.latitude) &&
    Number.isFinite(gps.longitude)
  ) {
    parts.push(`(${gps.latitude.toFixed(4)}, ${gps.longitude.toFixed(4)})`);
  } else if (norm === 'Location Unavailable' && unavailableReason) {
    parts.push(`(${unavailableReason.slice(0, 28)})`);
  }
  return parts.join(' ');
}

function filterRecordsForEmployee(
  emp: Employee,
  allRecords: ShowupAttendanceRecord[],
  monthKey?: string // YYYY-MM or 'ALL'
): ShowupAttendanceRecord[] {
  const empIdNorm = PermissionsService.normalizeEmpId(emp.id);
  const empEcodeNorm = PermissionsService.normalizeEmpId(emp.ecode);

  return allRecords
    .filter((rec) => {
      const recIdNorm = PermissionsService.normalizeEmpId(rec.employeeId);
      const recEcodeNorm = PermissionsService.normalizeEmpId(rec.employeeEcode);
      const matchesEmp =
        (recIdNorm !== '' &&
          (recIdNorm === empIdNorm || recIdNorm === empEcodeNorm)) ||
        (recEcodeNorm !== '' &&
          (recEcodeNorm === empIdNorm || recEcodeNorm === empEcodeNorm));
      if (!matchesEmp) return false;
      if (monthKey && monthKey !== 'ALL') {
        return Boolean(rec.date?.startsWith(monthKey));
      }
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

function buildSessionRows(records: ShowupAttendanceRecord[]): {
  rows: PdfSessionRow[];
  totalWorkMs: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
} {
  const rows: PdfSessionRow[] = [];
  let totalWorkMs = 0;
  let presentDays = 0;
  let lateDays = 0;
  let halfDays = 0;

  for (const rec of records) {
    const dayMs = getRecordNetDurationMs(rec);
    totalWorkMs += dayMs;
    const dayTotalHHMM = formatDurationMsToHHMM(dayMs);

    if (rec.isLate || rec.status === 'Late') lateDays++;
    if (rec.isHalfDay || rec.status === 'Half-Day') halfDays++;
    if (
      rec.status === 'Present' ||
      rec.status === 'Late' ||
      rec.status === 'Half-Day' ||
      rec.status === 'WFH' ||
      rec.punches?.length > 0
    ) {
      presentDays++;
    }

    const { sessions } = extractAttendanceSessions(rec.punches);

    if (sessions.length > 0) {
      sessions.forEach((sess, idx) => {
        const inLoc = formatLocationDetail(
          sess.checkInPunch.locationStatus ||
            sess.checkInPunch.locationNote ||
            sess.checkInPunch.gpsLocation?.locationStatus ||
            rec.checkInLocationStatus ||
            rec.locationStatus,
          sess.checkInPunch.gpsLocation ||
            (idx === 0 ? rec.checkInLocation : undefined),
          sess.checkInPunch.distanceFromOfficeMeters ??
            (idx === 0 ? rec.checkInDistanceFromOfficeMeters : undefined),
          idx === 0 ? rec.checkInLocationUnavailableReason : undefined
        );

        const outLoc = sess.checkOutPunch
          ? formatLocationDetail(
              sess.checkOutPunch.locationStatus ||
                sess.checkOutPunch.locationNote ||
                sess.checkOutPunch.gpsLocation?.locationStatus ||
                rec.checkOutLocationStatus,
              sess.checkOutPunch.gpsLocation ||
                (idx === sessions.length - 1 ? rec.checkOutLocation : undefined),
              sess.checkOutPunch.distanceFromOfficeMeters ??
                (idx === sessions.length - 1
                  ? rec.checkOutDistanceFromOfficeMeters
                  : undefined),
              idx === sessions.length - 1
                ? rec.checkOutLocationUnavailableReason
                : undefined
            )
          : 'Active / No Punch Out';

        rows.push({
          date: idx === 0 ? rec.date : '',
          sessionLabel:
            sessions.length > 1 ? `S${sess.sessionNumber}/${sessions.length}` : 'S1',
          checkInTime: formatClockTimestamp(sess.checkInPunch.timestamp),
          checkInLocation: inLoc,
          checkOutTime: sess.checkOutPunch
            ? formatClockTimestamp(sess.checkOutPunch.timestamp)
            : 'Active',
          checkOutLocation: outLoc,
          sessionDuration: formatDurationMsToHHMM(sess.durationMs),
          dayTotalDuration: idx === 0 ? dayTotalHHMM : '',
          status:
            idx === 0
              ? rec.isLate && rec.status === 'Present'
                ? 'Present (Late)'
                : rec.status
              : '',
        });
      });
    } else {
      const inLoc = formatLocationDetail(
        rec.checkInLocationStatus || rec.locationStatus,
        rec.checkInLocation,
        rec.checkInDistanceFromOfficeMeters,
        rec.checkInLocationUnavailableReason
      );
      const outLoc = rec.checkOutTimestamp
        ? formatLocationDetail(
            rec.checkOutLocationStatus,
            rec.checkOutLocation,
            rec.checkOutDistanceFromOfficeMeters,
            rec.checkOutLocationUnavailableReason
          )
        : '--';

      rows.push({
        date: rec.date,
        sessionLabel: 'S1',
        checkInTime: formatClockTimestamp(rec.checkInTimestamp),
        checkInLocation: inLoc,
        checkOutTime: formatClockTimestamp(rec.checkOutTimestamp),
        checkOutLocation: outLoc,
        sessionDuration: dayTotalHHMM,
        dayTotalDuration: dayTotalHHMM,
        status: rec.status,
      });
    }
  }

  return { rows, totalWorkMs, presentDays, lateDays, halfDays };
}

function sanitizeFilename(input: string): string {
  return input
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

const COL_SPEC = [
  { key: 'date', label: 'Date', width: 22 },
  { key: 'sessionLabel', label: 'Sess', width: 13 },
  { key: 'checkInTime', label: 'Check-In Time', width: 25 },
  { key: 'checkInLocation', label: 'Check-In Location & GPS', width: 64 },
  { key: 'checkOutTime', label: 'Check-Out Time', width: 25 },
  { key: 'checkOutLocation', label: 'Check-Out Location & GPS', width: 64 },
  { key: 'sessionDuration', label: 'Sess Hrs', width: 17 },
  { key: 'dayTotalDuration', label: 'Day Total', width: 18 },
  { key: 'status', label: 'Status', width: 25 },
] as const;

const MARGIN_X = 12;
const PAGE_W = 297; // A4 Landscape width (mm)
const PAGE_H = 210; // A4 Landscape height (mm)
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 273 mm (matches sum of COL_SPEC widths = 273)

function drawReportHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  generatedAt: string
): number {
  // Top corporate banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, PAGE_W, 22, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('GRATTITUDE SYNERGY', MARGIN_X, 9.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(186, 230, 253); // sky-200
  doc.text(title, MARGIN_X, 15.5);

  doc.setTextColor(226, 232, 240);
  doc.setFontSize(8);
  doc.text(subtitle, PAGE_W - MARGIN_X, 9.5, { align: 'right' });
  doc.text(`Generated: ${generatedAt}`, PAGE_W - MARGIN_X, 15.5, {
    align: 'right',
  });

  doc.setTextColor(15, 23, 42);
  return 28;
}

function drawTableHeader(doc: jsPDF, y: number): number {
  doc.setFillColor(241, 245, 249); // slate-100
  doc.setDrawColor(203, 213, 225);
  doc.rect(MARGIN_X, y, CONTENT_W, 7.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);

  let x = MARGIN_X;
  for (const col of COL_SPEC) {
    doc.text(col.label, x + 1.5, y + 5);
    x += col.width;
  }
  return y + 7.5;
}

function drawEmployeeSectionBlock(
  doc: jsPDF,
  emp: Employee,
  records: ShowupAttendanceRecord[],
  startY: number,
  reportTitle: string,
  reportSubtitle: string,
  generatedAt: string
): number {
  const { rows, totalWorkMs, presentDays, lateDays, halfDays } =
    buildSessionRows(records);
  let y = startY;

  // Ensure enough space for employee banner + table header + at least 1 row
  if (y + 28 > PAGE_H - 14) {
    doc.addPage();
    y = drawReportHeader(doc, reportTitle, reportSubtitle, generatedAt);
  }

  // Employee Identity & Summary Bar
  doc.setFillColor(224, 242, 254); // sky-100
  doc.setDrawColor(125, 211, 252);
  doc.roundedRect(MARGIN_X, y, CONTENT_W, 11, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(12, 74, 110);
  doc.text(
    `${emp.name} (${emp.ecode})  |  ${emp.department}  |  ${emp.designation}`,
    MARGIN_X + 3,
    y + 4.8
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Present Days: ${presentDays}   |   Late Marks: ${lateDays}   |   Half Days: ${halfDays}   |   Sessions: ${rows.length}   |   Total Work Duration: ${formatDurationMsToHHMM(
      totalWorkMs
    )}`,
    MARGIN_X + 3,
    y + 9.2
  );

  y += 13;

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No attendance punches recorded for this period.', MARGIN_X + 2, y + 4);
    return y + 10;
  }

  y = drawTableHeader(doc, y);

  rows.forEach((row, rIdx) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);

    // Wrap long location strings neatly
    const inLocLines = doc.splitTextToSize(row.checkInLocation, COL_SPEC[3].width - 3);
    const outLocLines = doc.splitTextToSize(row.checkOutLocation, COL_SPEC[5].width - 3);
    const maxLines = Math.max(1, inLocLines.length, outLocLines.length);
    const rowH = Math.max(6.5, maxLines * 3.6 + 2.6);

    if (y + rowH > PAGE_H - 14) {
      doc.addPage();
      y = drawReportHeader(doc, reportTitle, reportSubtitle, generatedAt);
      // Mini continuation banner
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(12, 74, 110);
      doc.text(
        `${emp.name} (${emp.ecode}) — Continued`,
        MARGIN_X,
        y + 3
      );
      y += 5;
      y = drawTableHeader(doc, y);
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(MARGIN_X, y, CONTENT_W, rowH, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(MARGIN_X, y + rowH, MARGIN_X + CONTENT_W, y + rowH);

    doc.setTextColor(15, 23, 42);
    let x = MARGIN_X;
    for (const col of COL_SPEC) {
      const val = row[col.key];
      if (col.key === 'checkInLocation') {
        doc.text(inLocLines, x + 1.5, y + 4);
      } else if (col.key === 'checkOutLocation') {
        doc.text(outLocLines, x + 1.5, y + 4);
      } else {
        if (col.key === 'dayTotalDuration' || col.key === 'date') {
          doc.setFont('helvetica', 'bold');
        } else {
          doc.setFont('helvetica', 'normal');
        }
        doc.text(String(val || ''), x + 1.5, y + 4);
      }
      x += col.width;
    }
    y += rowH;
  });

  return y + 7;
}

function addPageFooters(doc: jsPDF): void {
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(MARGIN_X, PAGE_H - 10, PAGE_W - MARGIN_X, PAGE_H - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Grattitude Synergy ShowUp Portal — Official Attendance Log (Timestamps & GPS Locations)',
      MARGIN_X,
      PAGE_H - 5.5
    );
    doc.text(`Page ${p} of ${totalPages}`, PAGE_W - MARGIN_X, PAGE_H - 5.5, {
      align: 'right',
    });
  }
}

/**
 * Exports a single employee's attendance log (timestamps, locations, GPS, multi-session HH:MM durations) as PDF.
 */
export function exportSingleEmployeeAttendancePdf(params: {
  employee: Employee;
  attendanceRecords: ShowupAttendanceRecord[];
  monthKey: string; // 'YYYY-MM' or 'ALL'
  monthLabel: string;
}): number {
  const { employee, attendanceRecords, monthKey, monthLabel } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const generatedAt = new Date().toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const reportTitle = `Employee Attendance Report — ${employee.name} (${employee.ecode})`;
  const reportSubtitle = `Period: ${monthLabel}`;

  const empRecords = filterRecordsForEmployee(
    employee,
    attendanceRecords,
    monthKey
  );

  let y = drawReportHeader(doc, reportTitle, reportSubtitle, generatedAt);
  drawEmployeeSectionBlock(
    doc,
    employee,
    empRecords,
    y,
    reportTitle,
    reportSubtitle,
    generatedAt
  );

  addPageFooters(doc);

  const fileName = `Attendance_${sanitizeFilename(employee.name)}_${sanitizeFilename(
    employee.ecode
  )}_${sanitizeFilename(monthKey)}.pdf`;
  doc.save(fileName);
  return empRecords.length;
}

/**
 * Exports ALL employees' attendance logs (timestamps, locations, GPS, multi-session HH:MM durations) into a single organized PDF.
 */
export function exportAllEmployeesAttendancePdf(params: {
  employees: Employee[];
  attendanceRecords: ShowupAttendanceRecord[];
  monthKey: string; // 'YYYY-MM' or 'ALL'
  monthLabel: string;
}): { employeeCount: number; recordCount: number } {
  const { employees, attendanceRecords, monthKey, monthLabel } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const generatedAt = new Date().toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const reportTitle = `All Employees Attendance Report (${employees.length} Employees)`;
  const reportSubtitle = `Period: ${monthLabel}`;

  let y = drawReportHeader(doc, reportTitle, reportSubtitle, generatedAt);
  let totalRecords = 0;

  employees.forEach((emp) => {
    const empRecords = filterRecordsForEmployee(emp, attendanceRecords, monthKey);
    totalRecords += empRecords.length;
    y = drawEmployeeSectionBlock(
      doc,
      emp,
      empRecords,
      y,
      reportTitle,
      reportSubtitle,
      generatedAt
    );
  });

  addPageFooters(doc);

  const fileName = `Attendance_All_Employees_${sanitizeFilename(monthKey)}.pdf`;
  doc.save(fileName);
  return { employeeCount: employees.length, recordCount: totalRecords };
}
