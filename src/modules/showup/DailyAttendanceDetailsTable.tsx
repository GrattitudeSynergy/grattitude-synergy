import React, { useState, useEffect, useMemo } from 'react';
import { Clock, MapPin, CalendarDays, FileText } from 'lucide-react';
import { Card, Badge, Table, EmptyState, Button } from '../../core/components/DesignSystem';
import {
  extractAttendanceSessions,
  formatDurationMsToHHMM,
  getRecordNetDurationMs,
} from './policyEngine';
import { normalizeLocationStatus } from './locationEngine';
import { exportSingleEmployeeAttendancePdf } from './attendancePdfExporter';
import type { Employee, ShowupAttendanceRecord, NormalizedLocationStatus } from '../../core/types';

interface DailyAttendanceDetailsTableProps {
  records: ShowupAttendanceRecord[];
  employee?: Employee;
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

function getLocationBadgeVariant(
  loc: NormalizedLocationStatus
): 'success' | 'warning' | 'danger' {
  if (loc === 'In Office') return 'success';
  if (loc === 'Outside Office') return 'warning';
  return 'danger';
}

export const DailyAttendanceDetailsTable: React.FC<
  DailyAttendanceDetailsTableProps
> = ({ records, employee }) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const todayStr = new Date().toISOString().slice(0, 10);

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

  // Flatten each day's sessions into table rows while keeping day-level total duration
  const sessionRows = useMemo(() => {
    const rows: Array<{
      key: string;
      date: string;
      sessionNumber: number;
      totalSessionsForDay: number;
      isFirstRowOfDay: boolean;
      checkInTime: string;
      checkOutTime: string;
      isOngoing: boolean;
      checkInLocation: NormalizedLocationStatus;
      checkOutLocation?: NormalizedLocationStatus;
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

      if (sessions.length > 0) {
        sessions.forEach((sess, idx) => {
          const inLoc = normalizeLocationStatus(
            sess.checkInPunch.locationStatus ||
              sess.checkInPunch.locationNote ||
              sess.checkInPunch.gpsLocation?.locationStatus ||
              rec.checkInLocationStatus ||
              rec.locationStatus
          );
          const outLoc = sess.checkOutPunch
            ? normalizeLocationStatus(
                sess.checkOutPunch.locationStatus ||
                  sess.checkOutPunch.locationNote ||
                  sess.checkOutPunch.gpsLocation?.locationStatus ||
                  rec.checkOutLocationStatus
              )
            : undefined;

          rows.push({
            key: `${rec.id}_s${sess.sessionNumber}`,
            date: rec.date,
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
            checkOutLocation: outLoc,
            sessionDurationHHMM: formatDurationMsToHHMM(sess.durationMs),
            dayTotalDurationHHMM: dayTotalHHMM,
            dayStatus: rec.status === 'Absent' ? 'Under-reported' : rec.status,
          });
        });
      } else if (rec.checkInTimestamp || rec.totalHours > 0) {
        // Legacy / regularized record without punches array
        const inLoc = normalizeLocationStatus(
          rec.checkInLocationStatus || rec.locationStatus
        );
        const outLoc = rec.checkOutTimestamp
          ? normalizeLocationStatus(rec.checkOutLocationStatus || rec.locationStatus)
          : undefined;
        rows.push({
          key: `${rec.id}_legacy`,
          date: rec.date,
          sessionNumber: 1,
          totalSessionsForDay: 1,
          isFirstRowOfDay: true,
          checkInTime: formatClockTime(rec.checkInTimestamp),
          checkOutTime: rec.checkOutTimestamp
            ? formatClockTime(rec.checkOutTimestamp)
            : '—',
          isOngoing: false,
          checkInLocation: inLoc,
          checkOutLocation: outLoc,
          sessionDurationHHMM: dayTotalHHMM,
          dayTotalDurationHHMM: dayTotalHHMM,
          dayStatus: rec.status === 'Absent' ? 'Under-reported' : rec.status,
        });
      }
    }

    return rows;
  }, [filteredRecords, todayStr, nowMs]);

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
          ]}
        >
          {sessionRows.map((row) => (
            <tr
              key={row.key}
              className={`hover:bg-neutral-50 ${
                row.isFirstRowOfDay ? 'border-t border-neutral-200' : ''
              }`}
            >
              <td className="px-3 py-2.5 text-xs">
                <div className="font-mono font-bold text-neutral-900">
                  {row.date}
                </div>
                {row.totalSessionsForDay > 1 && (
                  <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-bold rounded bg-sky-50 text-sky-700 border border-sky-200">
                    Session #{row.sessionNumber} of {row.totalSessionsForDay}
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-xs font-mono text-emerald-700 font-semibold">
                {row.checkInTime}
              </td>
              <td className="px-3 py-2.5 text-xs font-mono">
                {row.isOngoing ? (
                  <Badge variant="success">Active (Clocked In)</Badge>
                ) : (
                  <span className="text-neutral-700 font-semibold">
                    {row.checkOutTime}
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-xs">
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
              </td>
              <td className="px-3 py-2.5 text-xs font-mono font-bold text-neutral-900">
                {row.sessionDurationHHMM}
              </td>
              <td className="px-3 py-2.5 text-xs font-mono">
                {row.isFirstRowOfDay ? (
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
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
};
