import React, { useState, useEffect, useRef } from 'react';
import {
  Clock,
  LogIn,
  LogOut,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { Card, Button, Badge, useToast } from '../../core/components/DesignSystem';
import { FirestoreEngine } from '../../core/firebase/firebaseConfig';
import {
  PolicyEngine,
  formatTime12Hour,
  extractAttendanceSessions,
  formatDurationMsToHHMM,
} from './policyEngine';
import {
  DEFAULT_OFFICE_LOCATION_CONFIG,
  TARGET_GPS_LOCK_ACCURACY_METERS,
  selectBestGpsFix,
  evaluateAttendanceLocation,
  detectAttendanceDevice,
  normalizeLocationStatus,
  isSecureGeolocationContext,
  type GpsFixSample,
} from './locationEngine';
import type {
  Employee,
  ShowupAttendanceRecord,
  ShowupPolicyConfig,
  ShowupLeaveBalance,
  AttendanceGeoLocation,
  NormalizedLocationStatus,
  AttendanceDeviceInfo,
  OfficeLocationConfig,
  CslDeductionAuditEntry,
} from '../../core/types';

const GEO_PERMISSION_STORAGE_KEY = 'gs_hrms_geo_permission_state_v1';

export const PunchWidget: React.FC<{
  currentEmployee: Employee;
  todayRecord: ShowupAttendanceRecord | null;
  policy: ShowupPolicyConfig;
  leaveBalance: ShowupLeaveBalance | null;
}> = ({ currentEmployee, todayRecord, policy, leaveBalance }) => {
  const { showToast } = useToast();
  const [breakMinutes, setBreakMinutes] = useState<number>(
    todayRecord?.breakMinutes || 0
  );
  const [now, setNow] = useState<Date>(new Date());
  const [officeLocation, setOfficeLocation] =
    useState<OfficeLocationConfig | null>(DEFAULT_OFFICE_LOCATION_CONFIG);
  const [isCapturingGps, setIsCapturingGps] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  // Strict duplicate-click / retry guard — ensures attendance is only recorded on explicit manual clicks
  const punchInFlightRef = useRef<boolean>(false);
  const lastPunchCompletedAtRef = useRef<number>(0);
  const [permissionState, setPermissionState] = useState<
    'granted' | 'prompt' | 'denied'
  >(() => {
    try {
      const cached = localStorage.getItem(GEO_PERMISSION_STORAGE_KEY);
      if (cached === 'granted' || cached === 'denied') return cached;
    } catch {
      // Ignore storage error
    }
    return 'prompt';
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Subscribe to Admin-configured official office location from central database
  useEffect(() => {
    const unsub = FirestoreEngine.subscribeCollection<any>(
      'app_settings',
      (items) => {
        const found = items.find((i) => i.id === 'office_location');
        setOfficeLocation(found || DEFAULT_OFFICE_LOCATION_CONFIG);
      }
    );
    return () => unsub();
  }, []);

  // Silently inspect browser Geolocation permission status without triggering a prompt or background tracking
  useEffect(() => {
    let permStatus: PermissionStatus | null = null;
    const handlePermChange = () => {
      if (!permStatus) return;
      const nextState = permStatus.state as 'granted' | 'prompt' | 'denied';
      setPermissionState(nextState);
      try {
        localStorage.setItem(GEO_PERMISSION_STORAGE_KEY, nextState);
      } catch {
        // Ignore
      }
      if (nextState === 'granted') {
        setGpsError(null);
      }
    };

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          permStatus = status;
          handlePermChange();
          status.onchange = handlePermChange;
        })
        .catch(() => {
          // Permissions API not supported on this browser; standard getCurrentPosition handles it on click
        });
    }

    return () => {
      if (permStatus) {
        permStatus.onchange = null;
      }
    };
  }, []);

  const todayStr = new Date().toISOString().slice(0, 10);
  const punches = todayRecord?.punches || [];
  const lastPunch = punches.length > 0 ? punches[punches.length - 1] : null;
  const isClockedIn = lastPunch?.type === 'IN';

  // Resolve employee's individual shift (e.g. Aditi 11:00–20:00) or company default shift (09:30–18:30)
  const effectiveShift = PolicyEngine.getEffectiveShiftForEmployee(
    currentEmployee,
    policy,
    todayStr
  );

  // Calculate live elapsed duration across ALL check-in/check-out sessions today
  const { sessions: todaySessions, totalDurationMs: rawLiveMs } =
    extractAttendanceSessions(punches, now.getTime());
  const netLiveMs = Math.max(0, rawLiveMs - breakMinutes * 60 * 1000);
  const liveDurationHHMM = formatDurationMsToHHMM(netLiveMs);
  const completedSessionCount = todaySessions.filter((s) => !s.isOngoing).length;

  /**
   * Captures current device location ONE TIME when Check-In or Check-Out is clicked.
   * Supports laptops, desktops (Wi-Fi/IP triangulation fallback), and mobile GPS hardware.
   * Rejects if permission is denied or location services are disabled.
   */
  const captureDeviceLocation = (
    punchType: 'IN' | 'OUT',
    isoTimestamp: string,
    deviceInfo: AttendanceDeviceInfo
  ): Promise<AttendanceGeoLocation> => {
    return new Promise((resolve, reject) => {
      if (!isSecureGeolocationContext()) {
        reject(
          new Error(
            'Geolocation requires a secure HTTPS connection. Your attendance will be marked as "Location Unavailable" until accessed over HTTPS.'
          )
        );
        return;
      }
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        reject(
          new Error(
            'Geolocation is not supported by your browser. Attendance will be recorded as "Location Unavailable".'
          )
        );
        return;
      }

      const handleFinalError = (err: GeolocationPositionError) => {
        if (err.code === err.PERMISSION_DENIED) {
          setPermissionState('denied');
          try {
            localStorage.setItem(GEO_PERMISSION_STORAGE_KEY, 'denied');
          } catch {
            // Ignore
          }
          reject(
            new Error(
              'Location access is blocked. Attendance cannot be recorded without automatic GPS verification. Please click the lock/tune icon in your browser address bar → set "Location" to "Allow", and ensure OS Location Services are turned ON.'
            )
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          reject(
            new Error(
              'Unable to detect device location. Please ensure your device Wi-Fi / GPS Location Services are enabled in your system settings and try again.'
            )
          );
        } else if (err.code === err.TIMEOUT) {
          reject(
            new Error(
              'Location capture timed out. Please verify your network/GPS signal and Location Services, then click Check In / Check Out again.'
            )
          );
        } else {
          reject(
            new Error(
              'Could not verify device location. Please enable browser and system Location Services to submit attendance.'
            )
          );
        }
      };

      const samples: GpsFixSample[] = [];
      let settled = false;
      let watchId: number | null = null;
      let windowTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (watchId !== null) {
          try {
            navigator.geolocation.clearWatch(watchId);
          } catch {
            // Ignore cleanup error
          }
          watchId = null;
        }
        if (windowTimer !== null) {
          clearTimeout(windowTimer);
          windowTimer = null;
        }
      };

      const finishWithSample = (sample: GpsFixSample) => {
        if (settled) return;
        settled = true;
        cleanup();
        setPermissionState('granted');
        try {
          localStorage.setItem(GEO_PERMISSION_STORAGE_KEY, 'granted');
        } catch {
          // Ignore
        }
        resolve({
          latitude: sample.latitude,
          longitude: sample.longitude,
          accuracy: Math.round(sample.accuracy || 0),
          date: todayStr,
          timestamp: isoTimestamp,
          punchType,
          deviceType: deviceInfo.deviceType,
          deviceInfo,
        });
      };

      const finishWithError = (err: GeolocationPositionError) => {
        if (settled) return;
        const bestSoFar = selectBestGpsFix(samples);
        if (bestSoFar) {
          finishWithSample(bestSoFar);
          return;
        }
        settled = true;
        cleanup();
        handleFinalError(err);
      };

      // Hard 6.5s sampling window: accepts immediately if accuracy <= 200m,
      // otherwise waits briefly so coarse 50km IP fixes can refine into Wi-Fi/GPS locks.
      windowTimer = setTimeout(() => {
        if (settled) return;
        const best = selectBestGpsFix(samples);
        if (best) {
          finishWithSample(best);
          return;
        }
        cleanup();
        // Final low-accuracy fallback attempt if watchPosition emitted nothing
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            finishWithSample({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracy: Math.round(pos.coords.accuracy || 0),
            }),
          (err) => {
            if (!settled) {
              settled = true;
              handleFinalError(err);
            }
          },
          {
            enableHighAccuracy: false,
            timeout: 8000,
            maximumAge: 0,
          }
        );
      }, 6500);

      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const sample: GpsFixSample = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 0),
          };
          samples.push(sample);
          if (
            sample.accuracy > 0 &&
            sample.accuracy <= TARGET_GPS_LOCK_ACCURACY_METERS
          ) {
            finishWithSample(sample);
          }
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            settled = true;
            cleanup();
            handleFinalError(err);
            return;
          }
          // Non-fatal GPS error during watch: resolve with best sample if available, else wait for fallback
          const bestSoFar = selectBestGpsFix(samples);
          if (bestSoFar && bestSoFar.accuracy <= TARGET_GPS_LOCK_ACCURACY_METERS) {
            finishWithSample(bestSoFar);
          } else if (err.code === err.POSITION_UNAVAILABLE && samples.length === 0) {
            finishWithError(err);
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        }
      );
    });
  };

  const handleClockIn = async () => {
    // Manual-only & duplicate-click protection
    if (isClockedIn || punchInFlightRef.current) return;
    if (Date.now() - lastPunchCompletedAtRef.current < 3000) return;
    punchInFlightRef.current = true;
    setGpsError(null);
    setIsCapturingGps(true);

    const serverTimestamp = new Date().toISOString();
    const checkInDevice = detectAttendanceDevice();
    let capturedGps: AttendanceGeoLocation | undefined;
    let locationUnavailableReason: string | undefined;

    try {
      capturedGps = await captureDeviceLocation(
        'IN',
        serverTimestamp,
        checkInDevice
      );
    } catch (err: any) {
      const reason =
        err?.message ||
        'Location permission denied or unavailable. Check-In recorded with status "Location Unavailable".';
      locationUnavailableReason = reason;
      setGpsError(reason);
    }

    try {
      const locEval = evaluateAttendanceLocation(capturedGps, officeLocation);
      const locationStatus: NormalizedLocationStatus = locEval.locationStatus;
      if (locEval.isLowAccuracyFallback && locEval.lowAccuracyReason) {
        locationUnavailableReason = locEval.lowAccuracyReason;
        setGpsError(locEval.lowAccuracyReason);
      }
      const enrichedGps: AttendanceGeoLocation | undefined = capturedGps
        ? {
            ...capturedGps,
            locationStatus,
            distanceFromOfficeMeters: locEval.distanceFromOfficeMeters,
            deviceType: checkInDevice.deviceType,
            deviceInfo: checkInDevice,
          }
        : undefined;

      const isFirstPunch = punches.length === 0;
      const isLate = isFirstPunch
        ? PolicyEngine.isPunchInLate(
            serverTimestamp,
            policy,
            currentEmployee,
            todayStr
          )
        : Boolean(todayRecord?.isLate);

      const nextPunches = [
        ...punches,
        {
          type: 'IN' as const,
          timestamp: serverTimestamp,
          locationNote: locationStatus,
          locationStatus,
          distanceFromOfficeMeters: locEval.distanceFromOfficeMeters,
          deviceInfo: checkInDevice,
          ...(enrichedGps ? { gpsLocation: enrichedGps } : {}),
        },
      ];

      const recordId = `${currentEmployee.id}_${todayStr}`;
      // Preserve original Check-In details if already recorded earlier today
      const newRecord: ShowupAttendanceRecord = {
        ...todayRecord,
        id: recordId,
        employeeId: currentEmployee.id,
        employeeName: currentEmployee.name,
        employeeEcode: currentEmployee.ecode,
        department: currentEmployee.department,
        date: todayStr,
        status: isLate ? 'Late' : 'Present',
        punches: nextPunches,
        checkInTimestamp: todayRecord?.checkInTimestamp || serverTimestamp,
        checkInLocation: todayRecord?.checkInLocation || enrichedGps,
        checkInLocationStatus:
          todayRecord?.checkInLocationStatus || locationStatus,
        checkInDistanceFromOfficeMeters:
          todayRecord?.checkInDistanceFromOfficeMeters ??
          locEval.distanceFromOfficeMeters,
        checkInLocationUnavailableReason:
          todayRecord?.checkInLocationUnavailableReason ||
          locationUnavailableReason,
        checkInDevice: todayRecord?.checkInDevice || checkInDevice,
        checkOutTimestamp: todayRecord?.checkOutTimestamp,
        checkOutLocation: todayRecord?.checkOutLocation,
        checkOutLocationStatus: todayRecord?.checkOutLocationStatus,
        checkOutDistanceFromOfficeMeters:
          todayRecord?.checkOutDistanceFromOfficeMeters,
        checkOutLocationUnavailableReason:
          todayRecord?.checkOutLocationUnavailableReason,
        checkOutDevice: todayRecord?.checkOutDevice,
        locationStatus:
          todayRecord?.checkInLocationStatus ||
          todayRecord?.locationStatus ||
          locationStatus,
        distanceFromOfficeMeters:
          todayRecord?.checkInDistanceFromOfficeMeters ??
          todayRecord?.distanceFromOfficeMeters ??
          locEval.distanceFromOfficeMeters,
        locationUnavailableReason:
          todayRecord?.checkInLocationUnavailableReason ||
          todayRecord?.locationUnavailableReason ||
          locationUnavailableReason,
        breakMinutes,
        totalHours: todayRecord?.totalHours || 0,
        isLate,
        isHalfDay: false,
        updatedAt: new Date().toISOString(),
      };

      await FirestoreEngine.setDocument('showup_attendance', recordId, newRecord);
      lastPunchCompletedAtRef.current = Date.now();

      // If first punch of the day is late, increment lateMarksCount & calculate PENDING CSL deduction.
      // CRITICAL: CSL is NEVER deducted automatically — it requires Manager/Admin approval first.
      if (isFirstPunch && isLate) {
        const prevLateMarks = leaveBalance?.lateMarksCount || 0;
        const currentLateMarks = prevLateMarks + 1;
        const prevCalculated = PolicyEngine.calculateLateLeaveDeduction(
          prevLateMarks,
          policy
        );
        const calculatedTotal = PolicyEngine.calculateLateLeaveDeduction(
          currentLateMarks,
          policy
        );
        const isThresholdReached = calculatedTotal > prevCalculated;
        const monthKey = todayStr.slice(0, 7);
        const nextMonthlyLateMarks = {
          ...(leaveBalance?.monthlyLateMarks || {}),
          [monthKey]: ((leaveBalance?.monthlyLateMarks || {})[monthKey] || 0) + 1,
        };

        const existingBalances = leaveBalance?.balances || {
          EL: 1.5,
          CSL: 1.0,
          CL: policy.clQuotaPerYear ?? 12,
          SL: policy.slQuotaPerYear ?? 12,
          Optional: policy.optionalHolidaysPerYear ?? 3,
          Maternity: policy.maternityQuotaDays ?? 180,
          Paternity: policy.paternityQuotaDays ?? 15,
          Bereavement: 5,
          'Comp Off': policy.compOffQuotaDays ?? 4,
          'Special Leave': 5,
          LWP: policy.lwpQuotaDays ?? 365,
        };

        // Keep actual CSL balance & approved deductions UNCHANGED until Manager/Admin approves
        const approvedDeducted =
          leaveBalance?.cslApprovedDeductions ??
          leaveBalance?.lateLeaveDeducted ??
          0;
        const prevPending =
          leaveBalance?.cslPendingDeduction ??
          Math.max(0, Math.round((prevCalculated - approvedDeducted) * 100) / 100);
        const nextPending = Math.max(
          0,
          Math.round((calculatedTotal - approvedDeducted) * 100) / 100
        );
        const nowIso = new Date().toISOString();

        await FirestoreEngine.setDocument(
          'showup_leave_balances',
          currentEmployee.id,
          {
            ...leaveBalance,
            id: currentEmployee.id,
            employeeId: currentEmployee.id,
            balances: existingBalances,
            cslApprovedDeductions: approvedDeducted,
            cslLateDeductions: approvedDeducted,
            cslPendingDeduction: nextPending,
            lateMarksCount: currentLateMarks,
            monthlyLateMarks: nextMonthlyLateMarks,
            lateLeaveDeducted: approvedDeducted,
            updatedAt: nowIso,
          }
        );

        // Record detailed Admin-only CSL & Late-Mark audit log entry
        const auditEntry: CslDeductionAuditEntry = {
          id: `csl_log_${Date.now()}`,
          employeeId: currentEmployee.id,
          employeeName: currentEmployee.name,
          employeeEcode: currentEmployee.ecode,
          eventType: 'LATE_MARK_RECORDED',
          eventDate: todayStr,
          details: `Late Check-In at ${new Date(
            serverTimestamp
          ).toLocaleTimeString()} (grace cutoff ${formatTime12Hour(
            effectiveShift.graceCutoff
          )}). Calculated CSL deduction: ${calculatedTotal} day(s); Pending Manager/Admin approval: ${nextPending} day(s).`,
          previousLateMarks: prevLateMarks,
          updatedLateMarks: currentLateMarks,
          calculatedCsl: calculatedTotal,
          previousApprovedCsl: approvedDeducted,
          updatedApprovedCsl: approvedDeducted,
          previousPendingCsl: prevPending,
          updatedPendingCsl: nextPending,
          cslDelta: 0,
          approvalStatus: nextPending > 0 ? 'Pending Approval' : 'Adjusted',
          createdAt: nowIso,
        };
        await FirestoreEngine.setDocument(
          'showup_csl_audit_logs',
          auditEntry.id,
          auditEntry
        );

        showToast(
          'warning',
          isThresholdReached
            ? `Late Mark #${currentLateMarks} — ${nextPending} CSL Pending Approval`
            : `Checked In (Late • ${locationStatus})`,
          isThresholdReached
            ? `Check-in after ${formatTime12Hour(
                effectiveShift.graceCutoff
              )} recorded as Late #${currentLateMarks}. ${nextPending} CSL day(s) calculated as pending deduction — awaiting Manager/Admin approval (not deducted yet).`
            : `Check-in after ${formatTime12Hour(
                effectiveShift.graceCutoff
              )} marked as Late (${currentLateMarks} late mark(s) total) • Location: ${locationStatus}.`
        );
      } else if (locationStatus === 'Location Unavailable') {
        showToast(
          'warning',
          'Checked In — Location Unavailable',
          `Attendance recorded at ${new Date(serverTimestamp).toLocaleTimeString()}, but GPS permission was denied or unavailable. Marked as "Location Unavailable".`
        );
      } else {
        showToast(
          'success',
          `Checked In Successfully (${locationStatus})`,
          `Attendance recorded at ${new Date(serverTimestamp).toLocaleTimeString()} • Location Status: ${locationStatus}.`
        );
      }
    } finally {
      punchInFlightRef.current = false;
      setIsCapturingGps(false);
    }
  };

  const handleClockOut = async () => {
    // Manual-only & duplicate-click protection
    if (!todayRecord || !isClockedIn || punchInFlightRef.current) return;
    if (Date.now() - lastPunchCompletedAtRef.current < 3000) return;
    punchInFlightRef.current = true;
    setGpsError(null);
    setIsCapturingGps(true);

    const serverTimestamp = new Date().toISOString();
    const checkOutDevice = detectAttendanceDevice();
    let capturedGps: AttendanceGeoLocation | undefined;
    let checkOutUnavailableReason: string | undefined;

    try {
      capturedGps = await captureDeviceLocation(
        'OUT',
        serverTimestamp,
        checkOutDevice
      );
    } catch (err: any) {
      const msg =
        err?.message ||
        'Location permission denied or unavailable during Check-Out.';
      checkOutUnavailableReason = msg;
      setGpsError(msg);
    }

    try {
      const locEval = evaluateAttendanceLocation(capturedGps, officeLocation);
      const checkOutLocationStatus: NormalizedLocationStatus =
        locEval.locationStatus;
      if (locEval.isLowAccuracyFallback && locEval.lowAccuracyReason) {
        checkOutUnavailableReason = locEval.lowAccuracyReason;
        setGpsError(locEval.lowAccuracyReason);
      }
      const enrichedGps: AttendanceGeoLocation | undefined = capturedGps
        ? {
            ...capturedGps,
            locationStatus: checkOutLocationStatus,
            distanceFromOfficeMeters: locEval.distanceFromOfficeMeters,
            deviceType: checkOutDevice.deviceType,
            deviceInfo: checkOutDevice,
          }
        : undefined;

      const nextPunches = [
        ...punches,
        {
          type: 'OUT' as const,
          timestamp: serverTimestamp,
          locationNote: checkOutLocationStatus,
          locationStatus: checkOutLocationStatus,
          distanceFromOfficeMeters: locEval.distanceFromOfficeMeters,
          deviceInfo: checkOutDevice,
          ...(enrichedGps ? { gpsLocation: enrichedGps } : {}),
        },
      ];

      // Compute exact total work duration across ALL IN/OUT sessions recorded today
      const { totalDurationMs } = extractAttendanceSessions(nextPunches);
      const netMs = Math.max(0, totalDurationMs - breakMinutes * 60 * 1000);
      const computedHours = Math.round((netMs / (1000 * 60 * 60)) * 10000) / 10000;
      const computedDurationHHMM = formatDurationMsToHHMM(netMs);

      const evaluation = PolicyEngine.evaluateAttendanceStatus(
        computedHours,
        todayRecord.isLate,
        policy
      );

      // Independently record Check-Out location & device WITHOUT overwriting Check-In details
      const updated: ShowupAttendanceRecord = {
        ...todayRecord,
        employeeId: currentEmployee.id,
        employeeName: currentEmployee.name,
        employeeEcode: currentEmployee.ecode,
        department: currentEmployee.department,
        punches: nextPunches,
        checkOutTimestamp: serverTimestamp,
        checkOutLocation: enrichedGps,
        checkOutLocationStatus,
        checkOutDistanceFromOfficeMeters: locEval.distanceFromOfficeMeters,
        checkOutLocationUnavailableReason: checkOutUnavailableReason,
        checkOutDevice,
        breakMinutes,
        totalHours: computedHours,
        status: evaluation.status,
        isHalfDay: evaluation.isHalfDay,
        updatedAt: new Date().toISOString(),
      };

      await FirestoreEngine.setDocument(
        'showup_attendance',
        todayRecord.id,
        updated
      );
      lastPunchCompletedAtRef.current = Date.now();
      showToast(
        'info',
        'Checked Out Successfully',
        `Total Work Duration: ${computedDurationHHMM} • Status: ${
          evaluation.status === 'Absent' ? 'Under-reported' : evaluation.status
        } • Check-Out: ${checkOutLocationStatus} (${checkOutDevice.deviceType})`
      );
    } finally {
      punchInFlightRef.current = false;
      setIsCapturingGps(false);
    }
  };

  return (
    <Card
      title={
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-sky-600" />
          <span>Virtual Attendance Punch Terminal</span>
        </div>
      }
      subtitle={`Shift: ${formatTime12Hour(effectiveShift.shiftStart)} – ${formatTime12Hour(effectiveShift.shiftEnd)} (${effectiveShift.standardHours}h)${effectiveShift.isCustomShift ? ' [Assigned Individual Shift]' : ''} • Grace Period Until: ${formatTime12Hour(effectiveShift.graceCutoff)}`}
      action={
        <Badge variant={isClockedIn ? 'success' : 'neutral'}>
          {isClockedIn ? 'ACTIVE SHIFT IN PROGRESS' : 'OFF CLOCK'}
        </Badge>
      }
    >
      {/* GPS Error / Permission Denied Banner with Clear Instructions */}
      {(gpsError || permissionState === 'denied') && (
        <div className="mb-4 p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-xs text-rose-900 space-y-1.5">
            <div className="font-bold text-rose-800">
              Location Verification Required to Check In / Check Out
            </div>
            <p className="text-rose-700 leading-relaxed">
              {gpsError ||
                'Browser location access is currently blocked. Attendance submission requires automatic location verification at Check-In and Check-Out.'}
            </p>
            <div className="p-2.5 bg-white/80 border border-rose-200 rounded-lg text-[11px] text-neutral-700 space-y-1">
              <div className="font-bold text-neutral-900">
                How to enable Location Access:
              </div>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>
                  Click the <strong>Lock / Site Settings icon</strong> on the left side of your browser address bar.
                </li>
                <li>
                  Change <strong>Location</strong> permission to <strong>Allow</strong>.
                </li>
                <li>
                  Ensure <strong>Location Services</strong> are turned ON in your computer or mobile device settings, then click <strong>Check In</strong> or <strong>Check Out</strong> again.
                </li>
              </ol>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
        {/* Live Clock & Shift Details */}
        <div className="p-4 bg-neutral-50 border border-neutral-200 text-neutral-900 rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] font-mono uppercase text-sky-700 font-bold">
                {now.toDateString()}
              </div>
              <div className="text-2xl font-mono font-extrabold mt-0.5 text-neutral-900">
                {now.toLocaleTimeString()}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase font-bold text-neutral-500">
                Work Duration (HH:MM)
              </div>
              <div className="font-mono text-lg font-extrabold text-emerald-700">
                {liveDurationHHMM}
              </div>
              {todaySessions.length > 0 && (
                <div className="text-[10px] text-neutral-500 font-mono">
                  {todaySessions.length} session{todaySessions.length === 1 ? '' : 's'} today
                </div>
              )}
            </div>
          </div>

          <div className="pt-2.5 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-neutral-600">
              Shift:{' '}
              <strong>
                {formatTime12Hour(effectiveShift.shiftStart)} –{' '}
                {formatTime12Hour(effectiveShift.shiftEnd)}
              </strong>{' '}
              ({effectiveShift.standardHours}h)
              {effectiveShift.isCustomShift && (
                <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-bold bg-sky-100 text-sky-800 rounded-sm">
                  Individual Shift
                </span>
              )}
            </span>
            <span className="text-amber-800 font-medium">
              Grace Period Until:{' '}
              <strong>{formatTime12Hour(effectiveShift.graceCutoff)}</strong>
            </span>
          </div>
          <div className="pt-2 border-t border-neutral-200/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-600">
            <span>
              Late Marks Recorded:{' '}
              <strong className="text-amber-700">
                {leaveBalance?.lateMarksCount || 0}
              </strong>{' '}
              (Every 3 late marks = 0.5 CSL, requires approval)
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                CSL Pending Deduction:{' '}
                <strong className="text-amber-700">
                  {Math.max(
                    0,
                    leaveBalance?.cslPendingDeduction ??
                      Math.round(
                        (PolicyEngine.calculateLateLeaveDeduction(
                          leaveBalance?.lateMarksCount || 0,
                          policy
                        ) -
                          (leaveBalance?.cslApprovedDeductions ??
                            leaveBalance?.lateLeaveDeducted ??
                            0)) *
                          100
                      ) / 100
                  )}{' '}
                  day(s)
                </strong>
              </span>
              <span>
                CSL Deducted (Approved):{' '}
                <strong className="text-rose-700">
                  {leaveBalance?.cslApprovedDeductions ??
                    leaveBalance?.lateLeaveDeducted ??
                    0}{' '}
                  day(s)
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Check In / Check Out Controls */}
        <div className="p-4 bg-white border border-neutral-200 rounded-xl flex flex-col justify-center gap-3">
          {!isClockedIn ? (
            <Button
              variant="success"
              size="lg"
              disabled={isCapturingGps}
              icon={
                isCapturingGps ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )
              }
              onClick={handleClockIn}
              className="w-full py-3.5 text-sm font-bold shadow-xs cursor-pointer"
            >
              {isCapturingGps
                ? 'Checking In...'
                : completedSessionCount > 0
                ? `Check In Again (Session #${completedSessionCount + 1})`
                : 'Check In Now'}
            </Button>
          ) : (
            <Button
              variant="danger"
              size="lg"
              disabled={isCapturingGps}
              icon={
                isCapturingGps ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )
              }
              onClick={handleClockOut}
              className="w-full py-3.5 text-sm font-bold shadow-xs cursor-pointer"
            >
              {isCapturingGps ? 'Checking Out...' : 'Check Out Now'}
            </Button>
          )}

          <div className="flex items-center justify-between text-xs px-1">
            <span className="text-neutral-500">Today's Attendance Status:</span>
            {todayRecord ? (
              <Badge
                variant={
                  todayRecord.status === 'Present'
                    ? 'success'
                    : todayRecord.status === 'Late' ||
                      todayRecord.status === 'Half-Day'
                    ? 'warning'
                    : 'danger'
                }
              >
                {todayRecord.status === 'Absent'
                  ? 'Under-reported'
                  : todayRecord.status}
              </Badge>
            ) : (
              <span className="text-neutral-400 font-mono text-[11px]">
                Not Clocked In Today
              </span>
            )}
          </div>

          {todayRecord && (
            <div className="space-y-1.5 pt-1 border-t border-neutral-100">
              <div className="flex items-center justify-between text-xs px-1">
                <span className="text-neutral-500">Check-In Location:</span>
                {(() => {
                  const locStatus = normalizeLocationStatus(
                    todayRecord.checkInLocationStatus ||
                      todayRecord.locationStatus ||
                      todayRecord.checkInLocation?.locationStatus ||
                      (todayRecord.checkInLocation
                        ? evaluateAttendanceLocation(
                            todayRecord.checkInLocation,
                            officeLocation
                          ).locationStatus
                        : 'Location Unavailable')
                  );
                  return (
                    <Badge
                      variant={
                        locStatus === 'In Office'
                          ? 'success'
                          : locStatus === 'Outside Office'
                          ? 'warning'
                          : 'danger'
                      }
                    >
                      {locStatus}
                    </Badge>
                  );
                })()}
              </div>

              {(todayRecord.checkOutTimestamp ||
                todayRecord.checkOutLocation ||
                todayRecord.punches?.some((p) => p.type === 'OUT')) && (
                <div className="flex items-center justify-between text-xs px-1">
                  <span className="text-neutral-500">Check-Out Location:</span>
                  {(() => {
                    const outStatus = normalizeLocationStatus(
                      todayRecord.checkOutLocationStatus ||
                        todayRecord.checkOutLocation?.locationStatus ||
                        (todayRecord.checkOutLocation
                          ? evaluateAttendanceLocation(
                              todayRecord.checkOutLocation,
                              officeLocation
                            ).locationStatus
                          : 'Location Unavailable')
                    );
                    return (
                      <Badge
                        variant={
                          outStatus === 'In Office'
                            ? 'success'
                            : outStatus === 'Outside Office'
                            ? 'warning'
                            : 'danger'
                        }
                      >
                        {outStatus}
                      </Badge>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
};
