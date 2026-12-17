import React, { useState, useEffect, useMemo } from 'react';
import { Clock, MapPin, CalendarDays, FileText } from 'lucide-react';
import { Card, Badge, Table, EmptyState, Button } from '../../core/components/DesignSystem';
import { FirestoreEngine } from '../../core/firebase/firebaseConfig';
import { PermissionsService } from '../../core/services/permissionsService';
import {
  extractAttendanceSessions,
  formatDurationMsToHHMM,
  getRecordNetDurationMs,
} from './policyEngine';
import { normalizeLocationStatus, formatDistanceLabel } from './locationEngine';
import { exportSingleEmployeeAttendancePdf } from './attendancePdfExporter';
import type {
  Employee,
  ShowupAttendanceRecord,
  ShowupRegularization,
  NormalizedLocationStatus,
  AttendanceGeoLocation,
  AttendanceDeviceInfo,
} from '../../core/types';

interface DailyAttendanceDetailsTableProps {
  records: ShowupAttendanceRecord[];
  employee?: Employee;
  regularizations?: ShowupRegularization[];
}

function formatClockTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function formatGpsCoords(gps?: AttendanceGeoLocation, distMeters?: number): string {
  const parts: string[] = [];
  if (
    gps &&
    typeof gps.latitude === 'number' &&
    typeof gps.longitude === 'number' &&
    Number.isFinite(gps.latitude) &&
    Number.isFinite(gps.longitude)
  ) {
    parts.push(`${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}`);
    if (typeof gps.accuracy === 'number' && gps.accuracy > 0) {
      parts.push(`±${Math.round(gps.accuracy)}m`);
    }
  }
  const d =
    typeof distMeters === 'number' && Number.isFinite(distMeters)
      ? distMeters
      : gps?.distanceFromOfficeMeters;
  if (typeof d === 'number' && Number.isFinite(d)) {
    parts.push(formatDistanceLabel(d));
  }
  return parts.join(' • ');
}

function formatDeviceLabel(dev?: AttendanceDeviceInfo): string {
  if (!dev) return 'Not recorded';
  const parts = [dev.deviceType, dev.os, dev.browser].filter(
    (p) => p && p !== 'Unknown'
  );
  return parts.length > 0 ? parts.join(' • ') : dev.deviceType || 'Unknown';
}

function getLocationBadgeVariant(
  loc: NormalizedLocationStatus
): 'success' | 'warning' | 'danger' {
  if (loc === 'In Office') return 'success';
  if (loc === 'Outside Office') return 'warning';
  return 'danger';
}

export const DailyAttendanceDetailsTable: React.FC<
  DailyAttendanceDetailsTableProps
> = ({ records, employee, regularizations: regularizationsProp }) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [liveRegularizations, setLiveRegularizations] = useState<
    ShowupRegularization[]
  >([]);

  const todayStr = new Date().toISOString().slice(0, 10);

  // Subscribe to showup_regularizations if not passed via prop so Pending/Rejected/Approved status always appears
  useEffect(() => {
    if (regularizationsProp) return;
    const unsub = FirestoreEngine.subscribeCollection<ShowupRegularization>(
      'showup_regularizations',
      setLiveRegularizations
    );
    return () => unsub();
  }, [regularizationsProp]);

  const allRegularizations = regularizationsProp || liveRegularizations;

  // Tick every 30s so any ongoing session today updates its HH:MM live
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([new Date().toISOString().slice(0, 7)]);
    records.forEach((r) => {
      if (r.date && r.date.length >= 7) {
        set.add(r.date.slice(0, 7));
      }
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [records]);

  const filteredRecords = useMemo(() => {
    return [...records]
      .filter((r) =>
        selectedMonth === 'ALL' ? true : r.date?.startsWith(selectedMonth)
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [records, selectedMonth]);

  // Flatten each day's sessions into table rows.
  // For regularized days, show the approved FINAL entry AND keep the PREVIOUS (Original) entry visible in the table.
  const sessionRows = useMemo(() => {
    const rows: Array<{
      key: string;
      date: string;
      rowKind: 'normal' | 'final-regularized' | 'previous-original';
      regApplied: boolean;
      regRequestedRange?: string;
      regStatus?: 'Approved' | 'Pending' | 'Rejected';
      regApprovedBy?: string;
      prevInTime?: string;
      prevOutTime?: string;
      prevInLocation?: NormalizedLocationStatus;
      prevInGpsText?: string;
      prevOutLocation?: NormalizedLocationStatus;
      prevOutGpsText?: string;
      prevInDevice?: string;
      prevOutDevice?: string;
      sessionNumber: number;
      totalSessionsForDay: number;
      isFirstRowOfDay: boolean;
      checkInTime: string;
      checkOutTime: string;
      isOngoing: boolean;
      checkInLocation: NormalizedLocationStatus;
      checkInGpsText?: string;
      checkOutLocation?: NormalizedLocationStatus;
      checkOutGpsText?: string;
      sessionDurationHHMM: string;
      dayTotalDurationHHMM: string;
      dayStatus: string;
    }> = [];

    for (const rec of filteredRecords) {
      const isToday = rec.date === todayStr;
      const liveTs = isToday ? nowMs : undefined;
      const { sessions } = extractAttendanceSessions(rec.punches, liveTs);
      const dayTotalMs = getRecordNetDurationMs(rec, liveTs);
      const dayTotalHHMM = formatDurationMsToHHMM(dayTotalMs);
      const hasApprovedReg = Boolean(rec.regularization);

      // Look up latest regularization request for this employee & date (covers Pending / Rejected / Approved)
      const recEmpNorm = PermissionsService.normalizeEmpId(rec.employeeId);
      const matchingRegs = allRegularizations
        .filter(
          (r) =>
            r.date === rec.date &&
            PermissionsService.normalizeEmpId(r.employeeId) === recEmpNorm
        )
        .sort((a, b) =>
          (b.reviewedAt || b.createdAt || '').localeCompare(
            a.reviewedAt || a.createdAt || ''
          )
        );
      const latestReg = matchingRegs[0];
      const regApplied = hasApprovedReg || Boolean(latestReg);
      const regStatus: 'Approved' | 'Pending' | 'Rejected' | undefined = hasApprovedReg
        ? 'Approved'
        : latestReg?.status;
      const regApprovedBy =
        rec.regularization?.approvedBy || latestReg?.reviewedBy;
      const regRequestedRange = rec.regularization
        ? `${rec.regularization.requestedPunchIn} – ${rec.regularization.requestedPunchOut}`
        : latestReg
        ? `${latestReg.requestedPunchIn} – ${latestReg.requestedPunchOut}`
        : undefined;

      // Original (previous) details snapshot for approved regularizations
      const origPunches = rec.originalPunches || [];
      const origInPunch = origPunches.find((p) => p.type === 'IN');
      const origOutPunch = [...origPunches]
        .reverse()
        .find((p) => p.type === 'OUT');
      const origInTs = rec.originalCheckInTimestamp || origInPunch?.timestamp;
      const origOutTs = rec.originalCheckOutTimestamp || origOutPunch?.timestamp;
      const origInLoc = normalizeLocationStatus(
        rec.checkInLocationStatus ||
          origInPunch?.locationStatus ||
          rec.locationStatus
      );
      const origOutLoc = origOutTs || rec.checkOutLocationStatus
        ? normalizeLocationStatus(
            rec.checkOutLocationStatus || origOutPunch?.locationStatus
          )
        : undefined;
      const origInGpsText = formatGpsCoords(
        rec.checkInLocation || origInPunch?.gpsLocation,
        rec.checkInDistanceFromOfficeMeters ??
          origInPunch?.distanceFromOfficeMeters
      );
      const origOutGpsText = formatGpsCoords(
        rec.checkOutLocation || origOutPunch?.gpsLocation,
        rec.checkOutDistanceFromOfficeMeters ??
          origOutPunch?.distanceFromOfficeMeters
      );
      const origInDev = formatDeviceLabel(
        rec.checkInDevice || origInPunch?.deviceInfo
      );
      const origOutDev = formatDeviceLabel(
        rec.checkOutDevice || origOutPunch?.deviceInfo
      );

      const approvedPrevMeta = hasApprovedReg
        ? {
            prevInTime: origInTs ? formatClockTime(origInTs) : 'Not recorded',
            prevOutTime: origOutTs ? formatClockTime(origOutTs) : 'Not recorded',
            prevInLocation: origInLoc,
            prevInGpsText: origInGpsText,
            prevOutLocation: origOutLoc,
            prevOutGpsText: origOutGpsText,
            prevInDevice: origInDev,
            prevOutDevice: origOutDev,
          }
        : {};

      const hasReg = hasApprovedReg;

      if (sessions.length > 0) {
        sessions.forEach((sess, idx) => {
          const inLoc = normalizeLocationStatus(
            sess.checkInPunch.locationStatus ||
              sess.checkInPunch.locationNote ||
              sess.checkInPunch.gpsLocation?.locationStatus ||
              rec.checkInLocationStatus ||
              rec.locationStatus
          );
          const inGps =
            sess.checkInPunch.gpsLocation ||
            (idx === 0 ? rec.checkInLocation : undefined);
          const inDist =
            sess.checkInPunch.distanceFromOfficeMeters ??
            (idx === 0 ? rec.checkInDistanceFromOfficeMeters : undefined);

          const outLoc = sess.checkOutPunch
            ? normalizeLocationStatus(
                sess.checkOutPunch.locationStatus ||
                  sess.checkOutPunch.locationNote ||
                  sess.checkOutPunch.gpsLocation?.locationStatus ||
                  rec.checkOutLocationStatus
              )
            : undefined;
          const outGps = sess.checkOutPunch
            ? sess.checkOutPunch.gpsLocation ||
              (idx === sessions.length - 1 ? rec.checkOutLocation : undefined)
            : undefined;
          const outDist = sess.checkOutPunch
            ? sess.checkOutPunch.distanceFromOfficeMeters ??
              (idx === sessions.length - 1
                ? rec.checkOutDistanceFromOfficeMeters
                : undefined)
            : undefined;

          rows.push({
            key: `${rec.id}_s${sess.sessionNumber}`,
            date: rec.date,
            rowKind: hasReg ? 'final-regularized' : 'normal',
            regApplied,
            regRequestedRange,
            regStatus,
            regApprovedBy,
            ...approvedPrevMeta,
            sessionNumber: sess.sessionNumber,
            totalSessionsForDay: sessions.length,
            isFirstRowOfDay: idx === 0,
            checkInTime: formatClockTime(sess.checkInPunch.timestamp),
            checkOutTime: sess.checkOutPunch
              ? formatClockTime(sess.checkOutPunch.timestamp)
              : sess.isOngoing
              ? 'Active (Clocked In)'
              : 'Not Checked Out',
            isOngoing: sess.isOngoing,
            checkInLocation: inLoc,
            checkInGpsText: formatGpsCoords(inGps, inDist),
            checkOutLocation: outLoc,
            checkOutGpsText: formatGpsCoords(outGps, outDist),
            sessionDurationHHMM: formatDurationMsToHHMM(sess.durationMs),
            dayTotalDurationHHMM: dayTotalHHMM,
            dayStatus: rec.status === 'Absent' ? 'Under-reported' : rec.status,
          });
        });
      } else if (rec.checkInTimestamp || rec.totalHours > 0) {
        const inLoc = normalizeLocationStatus(
          rec.checkInLocationStatus || rec.locationStatus
        );
        const outLoc = rec.checkOutTimestamp
          ? normalizeLocationStatus(rec.checkOutLocationStatus || rec.locationStatus)
          : undefined;
        rows.push({
          key: `${rec.id}_legacy`,
          date: rec.date,
          rowKind: hasReg ? 'final-regularized' : 'normal',
          regApplied,
          regRequestedRange,
          regStatus,
          regApprovedBy,
          ...approvedPrevMeta,
          sessionNumber: 1,
          totalSessionsForDay: 1,
          isFirstRowOfDay: true,
          checkInTime: formatClockTime(rec.checkInTimestamp),
          checkOutTime: rec.checkOutTimestamp
            ? formatClockTime(rec.checkOutTimestamp)
            : '—',
          isOngoing: false,
          checkInLocation: inLoc,
          checkInGpsText: formatGpsCoords(
            rec.checkInLocation,
            rec.checkInDistanceFromOfficeMeters
          ),
          checkOutLocation: outLoc,
          checkOutGpsText: formatGpsCoords(
            rec.checkOutLocation,
            rec.checkOutDistanceFromOfficeMeters
          ),
          sessionDurationHHMM: dayTotalHHMM,
          dayTotalDurationHHMM: dayTotalHHMM,
          dayStatus: rec.status === 'Absent' ? 'Under-reported' : rec.status,
        });
      }

      // If regularized, ALSO show the previous (original) attendance entry right below the final row
      if (hasReg) {
        const origPunches = rec.originalPunches || [];
        const origInPunch = origPunches.find((p) => p.type === 'IN');
        const origOutPunch = [...origPunches]
          .reverse()
          .find((p) => p.type === 'OUT');
        const origInTs = rec.originalCheckInTimestamp || origInPunch?.timestamp;
        const origOutTs = rec.originalCheckOutTimestamp || origOutPunch?.timestamp;
        const origInLoc = normalizeLocationStatus(
          rec.checkInLocationStatus ||
            origInPunch?.locationStatus ||
            rec.locationStatus
        );
        const origOutLoc = origOutTs
          ? normalizeLocationStatus(
              rec.checkOutLocationStatus || origOutPunch?.locationStatus
            )
          : undefined;
        const origMs =
          origInTs && origOutTs
            ? Math.max(0, new Date(origOutTs).getTime() - new Date(origInTs).getTime())
            : (rec.originalTotalHours ?? 0) * 3600 * 1000;

        rows.push({
          key: `${rec.id}_original`,
          date: rec.date,
          rowKind: 'previous-original',
          regApplied: true,
          regStatus: 'Approved',
          sessionNumber: 1,
          totalSessionsForDay: 1,
          isFirstRowOfDay: false,
          checkInTime: origInTs ? formatClockTime(origInTs) : 'Not recorded',
          checkOutTime: origOutTs ? formatClockTime(origOutTs) : 'Not recorded',
          isOngoing: false,
          checkInLocation: origInLoc,
          checkInGpsText: formatGpsCoords(
            rec.checkInLocation || origInPunch?.gpsLocation,
            rec.checkInDistanceFromOfficeMeters ??
              origInPunch?.distanceFromOfficeMeters
          ),
          checkOutLocation: origOutLoc,
          checkOutGpsText: formatGpsCoords(
            rec.checkOutLocation || origOutPunch?.gpsLocation,
            rec.checkOutDistanceFromOfficeMeters ??
              origOutPunch?.distanceFromOfficeMeters
          ),
          sessionDurationHHMM: origMs > 0 ? formatDurationMsToHHMM(origMs) : '—',
          dayTotalDurationHHMM: 'Superseded',
          dayStatus: rec.originalStatus || 'Original',
        });
      }
    }

    return rows;
  }, [filteredRecords, todayStr, nowMs, allRegularizations]);

  return (
    <Card
      title={
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-sky-600" />
          <span>Daily Attendance Details (Sessions &amp; Work Duration)</span>
        </div>
      }
      subtitle="Every check-in and check-out session recorded separately with location and exact HH:MM work duration."
      action={
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="w-3.5 h-3.5 text-neutral-500" />
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
          >
            <option value="ALL">All Months</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          {employee && (
            <Button
              size="sm"
              variant="outline"
              icon={<FileText className="w-3.5 h-3.5" />}
              onClick={() =>
                exportSingleEmployeeAttendancePdf({
                  employee,
                  attendanceRecords: records,
                  monthKey: selectedMonth,
                  monthLabel:
                    selectedMonth === 'ALL' ? 'All Recorded Months' : selectedMonth,
                })
              }
            >
              Download PDF
            </Button>
          )}
        </div>
      }
    >
      {sessionRows.length === 0 ? (
        <EmptyState
          title="No Attendance Sessions Recorded"
          description="Your daily check-in and check-out sessions, locations, and HH:MM work durations will appear here."
        />
      ) : (
        <Table
          headers={[
            'Date',
            'Check-in Time',
            'Check-out Time',
            'Location',
            'Duration (HH:MM)',
            'Total Work Duration (Day)',
            'Reg. Applied',
            'Approval Status',
            'Previous Time',
            'Previous Location',
            'Previous Device',
          ]}
        >
          {sessionRows.map((row) => {
            const isPrevOrig = row.rowKind === 'previous-original';
            const isFinalReg = row.rowKind === 'final-regularized';
            return (
              <tr
                key={row.key}
                className={`${
                  isPrevOrig
                    ? 'bg-neutral-50/90 text-neutral-500'
                    : isFinalReg
                    ? 'bg-sky-50/30 hover:bg-sky-50/60'
                    : 'hover:bg-neutral-50'
                } ${row.isFirstRowOfDay ? 'border-t border-neutral-200' : ''}`}
              >
                <td className="px-3 py-2.5 text-xs">
                  <div
                    className={`font-mono font-bold ${
                      isPrevOrig ? 'text-neutral-500' : 'text-neutral-900'
                    }`}
                  >
                    {row.date}
                  </div>
                  {isFinalReg && (
                    <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Final • Regularized
                    </span>
                  )}
                  {isFinalReg && row.regApprovedBy && (
                    <div className="text-[10px] text-neutral-500 mt-0.5">
                      Approved by {row.regApprovedBy}
                    </div>
                  )}
                  {isPrevOrig && (
                    <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-neutral-200/80 text-neutral-700 border border-neutral-300">
                      Previous • Original
                    </span>
                  )}
                  {!isPrevOrig && row.totalSessionsForDay > 1 && (
                    <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-sky-50 text-sky-700 border border-sky-200">
                      Session #{row.sessionNumber} of {row.totalSessionsForDay}
                    </span>
                  )}
                </td>
                <td
                  className={`px-3 py-2.5 text-xs font-mono font-semibold ${
                    isPrevOrig ? 'text-neutral-500 italic' : 'text-emerald-700'
                  }`}
                >
                  {row.checkInTime}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono">
                  {row.isOngoing ? (
                    <Badge variant="success">Active (Clocked In)</Badge>
                  ) : (
                    <span
                      className={`font-semibold ${
                        isPrevOrig
                          ? 'text-neutral-500 italic'
                          : 'text-neutral-700'
                      }`}
                    >
                      {row.checkOutTime}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={getLocationBadgeVariant(row.checkInLocation)}>
                      <MapPin className="w-3 h-3" />
                      In: {row.checkInLocation}
                    </Badge>
                    {row.checkOutLocation && (
                      <Badge
                        variant={getLocationBadgeVariant(row.checkOutLocation)}
                      >
                        Out: {row.checkOutLocation}
                      </Badge>
                    )}
                  </div>
                  {row.checkInGpsText && (
                    <div className="text-[10px] font-mono text-neutral-500">
                      In GPS: {row.checkInGpsText}
                    </div>
                  )}
                  {row.checkOutGpsText && (
                    <div className="text-[10px] font-mono text-neutral-500">
                      Out GPS: {row.checkOutGpsText}
                    </div>
                  )}
                </td>
                <td
                  className={`px-3 py-2.5 text-xs font-mono font-bold ${
                    isPrevOrig ? 'text-neutral-500 italic' : 'text-neutral-900'
                  }`}
                >
                  {row.sessionDurationHHMM}
                </td>
                <td className="px-3 py-2.5 text-xs font-mono">
                  {isPrevOrig ? (
                    <span className="text-[10px] font-semibold text-neutral-400 italic">
                      Previous entry (superseded)
                    </span>
                  ) : row.isFirstRowOfDay ? (
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-sky-800">
                        {row.dayTotalDurationHHMM}
                      </span>
                      <Badge
                        variant={
                          row.dayStatus === 'Present'
                            ? 'success'
                            : row.dayStatus === 'Late' ||
                              row.dayStatus === 'Half-Day'
                            ? 'warning'
                            : 'neutral'
                        }
                      >
                        {row.dayStatus}
                      </Badge>
                    </div>
                  ) : (
                    <span className="text-[11px] text-neutral-400">
                      Day Total: {row.dayTotalDurationHHMM}
                    </span>
                  )}
                </td>
                {/* Reg. Applied */}
                <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                  {isPrevOrig ? (
                    <span className="text-neutral-400">—</span>
                  ) : row.isFirstRowOfDay ? (
                    row.regApplied ? (
                      <div>
                        <Badge variant="info">Yes</Badge>
                        {row.regRequestedRange && (
                          <div className="text-[10px] font-mono text-neutral-500 mt-0.5">
                            {row.regRequestedRange}
                          </div>
                        )}
                      </div>
                    ) : (
                      <Badge variant="neutral">No</Badge>
                    )
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
                {/* Approval Status */}
                <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                  {isPrevOrig ? (
                    <span className="text-neutral-400">—</span>
                  ) : row.isFirstRowOfDay && row.regStatus ? (
                    <div>
                      <Badge
                        variant={
                          row.regStatus === 'Approved'
                            ? 'success'
                            : row.regStatus === 'Pending'
                            ? 'warning'
                            : 'danger'
                        }
                      >
                        {row.regStatus}
                      </Badge>
                      {row.regApprovedBy && row.regStatus !== 'Pending' && (
                        <div className="text-[10px] text-neutral-500 mt-0.5">
                          by {row.regApprovedBy}
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
                {/* Previous Time (If Approved) */}
                <td className="px-3 py-2.5 text-xs font-mono whitespace-nowrap">
                  {!isPrevOrig && row.isFirstRowOfDay && row.regStatus === 'Approved' ? (
                    <div className="space-y-0.5 text-[11px] text-neutral-600">
                      <div>In: {row.prevInTime || 'Not recorded'}</div>
                      <div>Out: {row.prevOutTime || 'Not recorded'}</div>
                    </div>
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
                {/* Previous Location (If Approved) */}
                <td className="px-3 py-2.5 text-xs min-w-[170px]">
                  {!isPrevOrig && row.isFirstRowOfDay && row.regStatus === 'Approved' ? (
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-semibold text-neutral-700">
                        In: {row.prevInLocation || 'Location Unavailable'}
                      </div>
                      {row.prevInGpsText && (
                        <div className="text-[10px] font-mono text-neutral-500">
                          {row.prevInGpsText}
                        </div>
                      )}
                      {row.prevOutLocation && (
                        <>
                          <div className="text-[11px] font-semibold text-neutral-700 mt-0.5">
                            Out: {row.prevOutLocation}
                          </div>
                          {row.prevOutGpsText && (
                            <div className="text-[10px] font-mono text-neutral-500">
                              {row.prevOutGpsText}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
                {/* Previous Device Details (If Approved) */}
                <td className="px-3 py-2.5 text-xs min-w-[160px]">
                  {!isPrevOrig && row.isFirstRowOfDay && row.regStatus === 'Approved' ? (
                    <div className="space-y-0.5 text-[11px] text-neutral-600">
                      <div>In: {row.prevInDevice || 'Not recorded'}</div>
                      <div>Out: {row.prevOutDevice || 'Not recorded'}</div>
                    </div>
                  ) : (
                    <span className="text-neutral-400">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
    </Card>
  );
};
