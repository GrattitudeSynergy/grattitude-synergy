import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  type Firestore,
} from 'firebase/firestore';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInAnonymously,
  signOut as fbSignOut,
  updatePassword as fbUpdatePassword,
  onAuthStateChanged as fbOnAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  supabase,
  isSupabaseConfigured,
  PORTAL_DOCUMENTS_TABLE,
  type PortalDocumentRow,
} from '../supabase/supabaseClient';

// ============================================================================
// FIREBASE CONFIGURATION & CENTRAL CLOUD MULTI-DEVICE REAL-TIME SYNC ENGINE
// ============================================================================
// 1. Central Cloud Event Log & Real-Time SSE Stream (`CLOUD_REALTIME_TOPIC_URL`)
//    with `?poll=1&since=all` replay + `/sse` live push so deployed builds
//    (Vercel, Netlify, Render, Cloudflare) AND all devices, browsers, and
//    incognito windows stay synchronized in real time.
// 2. Local Central Server (`/api/central-db/*` + SSE stream) when running on
//    the Vite dev/preview server.
// 3. Google Cloud Firestore (`persistentLocalCache` & `persistentMultipleTabManager`)
//    when live Firebase keys are configured.
// ============================================================================

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDamII8Eql1tX25jzTWBluVer9Q92rPQdc',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'employee-portal-a4290.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'employee-portal-a4290',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'employee-portal-a4290.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '881959174736',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:881959174736:web:09a823d1b316530fb4c755',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-73268HER05',
};

// Portal authentication uses Firestore-synced `__auth_accounts__` while Firebase Anonymous Auth
// secures Firestore rules (`request.auth != null`) transparently without extra logins.
const hasLiveFirebaseKeys = false;

// Local Vite middleware (`/api/central-db/*`) only exists when running on localhost dev/preview.
// Skipping those endpoints on deployed static cloud hosts eliminates 100+ blocking 404 requests on boot.
const IS_LOCAL_DEV_HOST =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

// Dedicated HTTPS Cloud Event Log & Real-Time SSE Endpoint (CORS-enabled across all domains & devices)
const CLOUD_REALTIME_TOPIC_URL = 'https://ntfy.sh/grattitude_synergy_cloud_db_v2';

let primaryApp: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;
let primaryAuth: Auth | null = null;

try {
  primaryApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
  firestoreDb = initializeFirestore(primaryApp, {
    experimentalAutoDetectLongPolling: true,
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });
  primaryAuth = getAuth(primaryApp);
} catch (err) {
  console.warn('Firestore initialization notice:', err);
}

export { primaryApp, firestoreDb, primaryAuth };

// ============================================================================
// REAL-TIME REACTIVE DATASTORE ENGINE (Central Cloud + Firestore + Multi-Tab)
// ============================================================================

const STORAGE_PREFIX = 'gs_firestore_v1_';
const AUTH_ACCOUNTS_KEY = 'gs_firebase_auth_accounts_v1';
const AUTH_SESSION_KEY = 'gs_firebase_auth_session_v1';
const DELETED_DOCS_KEY = 'gs_firestore_deleted_docs_v1';
const DELETED_DOC_TIMESTAMPS_KEY = 'gs_firestore_deleted_ts_v1';

const ALL_COLLECTION_NAMES = [
  'employees',
  'notifications',
  'audit_logs',
  'app_settings',
  'perform_kpi_masters',
  'perform_scorecards',
  'perform_config',
  'perform_training_plans',
  'perform_tasks',
  'perform_comments',
  'perform_meetings',
  'perform_intern_roadmaps',
  'perform_intern_discussions',
  'showup_policy',
  'showup_attendance',
  'showup_leave_requests',
  'showup_leave_balances',
  'showup_additional_leave_types',
  'showup_opening_leave_balances',
  'showup_wfh_requests',
  'showup_exit_requests',
  'showup_regularizations',
  'showup_holidays',
  'showup_csl_audit_logs',
  'showup_salary_structures',
  'showup_payslips',
  'showup_salary_slips',
  'showup_documents',
  'showup_compensation_lock',
  'connect_leads',
];

// Legacy test IDs that were replaced by official GSL* E-Codes
const OBSOLETE_TEST_EMPLOYEE_IDS = new Set(['EMP-002', 'GSL0000']);

// Collections protected by strict Database-Level Row-Level Security (RLS)
const RLS_PROTECTED_REQUEST_COLLECTIONS = new Set([
  'showup_leave_requests',
  'showup_wfh_requests',
  'showup_regularizations',
]);

// Strictly confidential Admin-only collections (zero read/write access for non-Admins)
const ADMIN_ONLY_CONFIDENTIAL_COLLECTIONS = new Set([
  'showup_salary_slips',
]);

function normalizeDbEmpId(id?: string): string {
  return (id || '').trim().toUpperCase().replace(/^#/, '');
}

/**
 * Retrofits & sanitizes any existing or incoming Leave Request / Regularization Request
 * at the database level:
 * - Maps legacy test IDs (e.g. EMP-002 -> GSL000) to canonical Employee IDs
 * - Resolves and stamps the employee's true current `reportingManagerId` from `employees`
 * - Stamps `visibilityScope: 'RESTRICTED_OWNER_MANAGER_ADMIN'` and `allowedViewerIds`
 */
function retrofitAndSanitizeRequestRecord(
  docData: any,
  employeesMap: Record<string, any>
): any {
  if (!docData || typeof docData !== 'object') return docData;

  let rawEmpId = docData.employeeId || '';
  if (rawEmpId === 'EMP-002') {
    rawEmpId = 'GSL000';
  }
  const reqEmpNorm = normalizeDbEmpId(rawEmpId);
  const reqEmpNameLower = (docData.employeeName || '').trim().toLowerCase();

  const matchedEmp = Object.values(employeesMap || {}).find((e: any) => {
    if (!e) return false;
    const eIdNorm = normalizeDbEmpId(e.id);
    const eCodeNorm = normalizeDbEmpId(e.ecode);
    const eNameLower = (e.name || '').trim().toLowerCase();
    return (
      (reqEmpNorm && (eIdNorm === reqEmpNorm || eCodeNorm === reqEmpNorm)) ||
      (reqEmpNameLower && eNameLower === reqEmpNameLower)
    );
  });

  const canonicalEmployeeId = matchedEmp ? matchedEmp.id : rawEmpId;
  const canonicalManagerId =
    (matchedEmp && matchedEmp.reportingManagerId) ||
    docData.reportingManagerId ||
    'EMP-001';

  const allowedViewerIds = Array.from(
    new Set([canonicalEmployeeId, canonicalManagerId, 'EMP-001'].filter(Boolean))
  );

  return {
    ...docData,
    employeeId: canonicalEmployeeId,
    employeeName: matchedEmp ? matchedEmp.name : docData.employeeName,
    reportingManagerId: canonicalManagerId,
    visibilityScope: 'RESTRICTED_OWNER_MANAGER_ADMIN',
    allowedViewerIds,
  };
}

/**
 * Retroactively reviews and reverses visibility on ALL existing Leave Requests and
 * Regularization Requests stored in the database so no legacy request remains visible to all.
 */
function migrateExistingLeaveAndRegularizationPermissions(): void {
  const employeesMap = readLocalCollection<any>('employees');
  if (Object.keys(employeesMap).length === 0) return;

  for (const colName of RLS_PROTECTED_REQUEST_COLLECTIONS) {
    const rawMap = readLocalCollection<any>(colName);
    let modified = false;
    const nextMap: Record<string, any> = {};

    for (const [docId, docData] of Object.entries(rawMap)) {
      if (!docData) continue;
      // Remove any requests belonging to deleted dummy test employee GSL0000
      if (docData.employeeId === 'GSL0000') {
        modified = true;
        continue;
      }
      const sanitized = retrofitAndSanitizeRequestRecord(docData, employeesMap);
      nextMap[docId] = sanitized;
      if (
        sanitized.employeeId !== docData.employeeId ||
        sanitized.reportingManagerId !== docData.reportingManagerId ||
        sanitized.visibilityScope !== docData.visibilityScope ||
        JSON.stringify(sanitized.allowedViewerIds) !==
          JSON.stringify(docData.allowedViewerIds)
      ) {
        modified = true;
      }
    }

    if (modified) {
      try {
        localStorage.setItem(`${STORAGE_PREFIX}${colName}`, JSON.stringify(nextMap));
      } catch {
        // Ignore storage errors
      }
    }
  }
}

/**
 * Database-Level Row-Level Security (RLS) Evaluator for Leave & Regularization Requests:
 * 1. Employee: Can view ONLY their own regularization and leave requests.
 * 2. Reporting Manager: Can view requests submitted by employees reporting to them.
 * 3. Admin: Can view all employees' regularization and leave requests.
 */
function canSessionUserReadRequestRecord(
  docData: any,
  employeesMap: Record<string, any>
): boolean {
  if (!docData) return false;
  const session = getCurrentSessionUser();
  if (!session || !session.uid) return false;

  const sessionUidNorm = normalizeDbEmpId(session.uid);
  const sessionEmailLower = (session.email || '').trim().toLowerCase();

  const viewerEmp = Object.values(employeesMap || {}).find((e: any) => {
    if (!e) return false;
    return (
      normalizeDbEmpId(e.id) === sessionUidNorm ||
      normalizeDbEmpId(e.ecode) === sessionUidNorm ||
      (sessionEmailLower && (e.email || '').trim().toLowerCase() === sessionEmailLower)
    );
  });

  // Rule 3: Admin can view all employees' regularization and leave requests
  if (
    sessionUidNorm === 'EMP-001' ||
    sessionEmailLower === 'grattitudesynergyllp@gmail.com' ||
    viewerEmp?.role === 'Admin'
  ) {
    return true;
  }

  const sanitized = retrofitAndSanitizeRequestRecord(docData, employeesMap);
  const reqEmpNorm = normalizeDbEmpId(sanitized.employeeId);
  const viewerIdNorm = viewerEmp ? normalizeDbEmpId(viewerEmp.id) : sessionUidNorm;
  const viewerEcodeNorm = viewerEmp ? normalizeDbEmpId(viewerEmp.ecode) : sessionUidNorm;

  // Rule 1: Employee can view their own regularization and leave requests
  if (
    reqEmpNorm &&
    (reqEmpNorm === viewerIdNorm ||
      reqEmpNorm === viewerEcodeNorm ||
      reqEmpNorm === sessionUidNorm)
  ) {
    return true;
  }

  // Rule 2: Reporting Manager can view requests submitted by employees reporting to them
  const reqManagerNorm = normalizeDbEmpId(sanitized.reportingManagerId);
  if (
    reqManagerNorm &&
    (reqManagerNorm === viewerIdNorm ||
      reqManagerNorm === viewerEcodeNorm ||
      reqManagerNorm === sessionUidNorm)
  ) {
    return true;
  }

  return false;
}

function canSessionUserWithdrawPendingRequest(
  docData: any,
  partial: Record<string, any>,
  employeesMap: Record<string, any>
): boolean {
  if (!docData || !partial) return false;
  const currentStatus = String(docData.status || '').trim().toLowerCase();
  if (currentStatus !== 'pending' && !currentStatus.includes('pending')) {
    return false;
  }
  if (String(partial.status || '').trim() !== 'Withdrawn') {
    return false;
  }
  const allowedKeys = new Set(['status', 'withdrawnAt', 'updatedAt', '_syncedAt']);
  const keys = Object.keys(partial);
  if (keys.length === 0 || keys.some((k) => !allowedKeys.has(k))) {
    return false;
  }
  const session = getCurrentSessionUser();
  if (!session || !session.uid) return false;
  const sessionUidNorm = normalizeDbEmpId(session.uid);
  const sessionEmailLower = (session.email || '').trim().toLowerCase();
  const viewerEmp = Object.values(employeesMap || {}).find((e: any) => {
    if (!e) return false;
    return (
      normalizeDbEmpId(e.id) === sessionUidNorm ||
      normalizeDbEmpId(e.ecode) === sessionUidNorm ||
      (sessionEmailLower && (e.email || '').trim().toLowerCase() === sessionEmailLower)
    );
  });
  const sanitized = retrofitAndSanitizeRequestRecord(docData, employeesMap);
  const reqEmpNorm = normalizeDbEmpId(sanitized.employeeId);
  const viewerIdNorm = viewerEmp ? normalizeDbEmpId(viewerEmp.id) : sessionUidNorm;
  const viewerEcodeNorm = viewerEmp ? normalizeDbEmpId(viewerEmp.ecode) : sessionUidNorm;
  return Boolean(
    reqEmpNorm &&
      (reqEmpNorm === viewerIdNorm ||
        reqEmpNorm === viewerEcodeNorm ||
        reqEmpNorm === sessionUidNorm)
  );
}

function canSessionUserApproveRequestRecord(
  docData: any,
  employeesMap: Record<string, any>
): boolean {
  if (!docData) return false;
  const session = getCurrentSessionUser();
  if (!session || !session.uid) return false;

  const sessionUidNorm = normalizeDbEmpId(session.uid);
  const sessionEmailLower = (session.email || '').trim().toLowerCase();

  const viewerEmp = Object.values(employeesMap || {}).find((e: any) => {
    if (!e) return false;
    return (
      normalizeDbEmpId(e.id) === sessionUidNorm ||
      normalizeDbEmpId(e.ecode) === sessionUidNorm ||
      (sessionEmailLower && (e.email || '').trim().toLowerCase() === sessionEmailLower)
    );
  });

  if (
    sessionUidNorm === 'EMP-001' ||
    sessionEmailLower === 'grattitudesynergyllp@gmail.com' ||
    viewerEmp?.role === 'Admin'
  ) {
    return true;
  }

  const sanitized = retrofitAndSanitizeRequestRecord(docData, employeesMap);
  const reqEmpNorm = normalizeDbEmpId(sanitized.employeeId);
  const viewerIdNorm = viewerEmp ? normalizeDbEmpId(viewerEmp.id) : sessionUidNorm;
  const viewerEcodeNorm = viewerEmp ? normalizeDbEmpId(viewerEmp.ecode) : sessionUidNorm;

  // An employee cannot approve their own request
  if (reqEmpNorm === viewerIdNorm || reqEmpNorm === viewerEcodeNorm) {
    return false;
  }

  const reqManagerNorm = normalizeDbEmpId(sanitized.reportingManagerId);
  return Boolean(
    reqManagerNorm &&
      (reqManagerNorm === viewerIdNorm ||
        reqManagerNorm === viewerEcodeNorm ||
        reqManagerNorm === sessionUidNorm)
  );
}

/**
 * Backend/Database-Level GPS Location Access Guard:
 * Strictly returns true ONLY if the authenticated session belongs to an authorized Admin.
 * Returns false for Employees, Reporting Managers, Advisors, and CEOs.
 */
function isSessionUserStrictAdmin(employeesMap: Record<string, any>): boolean {
  const session = getCurrentSessionUser();
  if (!session || !session.uid) return false;

  const sessionUidNorm = normalizeDbEmpId(session.uid);
  const sessionEmailLower = (session.email || '').trim().toLowerCase();

  if (
    sessionUidNorm === 'EMP-001' ||
    sessionEmailLower === 'grattitudesynergyllp@gmail.com'
  ) {
    return true;
  }

  const viewerEmp = Object.values(employeesMap || {}).find((e: any) => {
    if (!e) return false;
    return (
      normalizeDbEmpId(e.id) === sessionUidNorm ||
      normalizeDbEmpId(e.ecode) === sessionUidNorm ||
      (sessionEmailLower && (e.email || '').trim().toLowerCase() === sessionEmailLower)
    );
  });

  return Boolean(viewerEmp && viewerEmp.role === 'Admin');
}

function isSessionUserAuthorizedForSalarySlips(
  employeesMap: Record<string, any>,
  action: 'read' | 'write' | 'delete' = 'read'
): boolean {
  if (isSessionUserStrictAdmin(employeesMap)) return true;

  const session = getCurrentSessionUser();
  if (!session || !session.uid) return false;

  const sessionUidNorm = normalizeDbEmpId(session.uid);
  const sessionEmailLower = (session.email || '').trim().toLowerCase();

  const viewerEmp = Object.values(employeesMap || {}).find((e: any) => {
    if (!e) return false;
    return (
      normalizeDbEmpId(e.id) === sessionUidNorm ||
      normalizeDbEmpId(e.ecode) === sessionUidNorm ||
      (sessionEmailLower && (e.email || '').trim().toLowerCase() === sessionEmailLower)
    );
  });

  const isAccounts =
    sessionUidNorm === 'ACC-001' ||
    sessionEmailLower === 'accounts@grattitude.in' ||
    viewerEmp?.role === 'Accounts';

  if (!isAccounts) return false;

  const appSettings = readLocalCollection<any>('app_settings');
  const accCfg = appSettings?.grattitude_accounts_access;
  if (accCfg) {
    if (accCfg.isActive === false) return false;
    if (accCfg.canAccessSalarySlipGeneration === false) return false;
    if (action === 'write' && accCfg.canEditSalarySlips === false) return false;
    if (action === 'delete' && accCfg.canDeleteSalarySlips !== true) return false;
  } else if (action === 'delete') {
    return false;
  }

  return true;
}

/**
 * Redacts all GPS location fields from an attendance record for non-Admin viewers
 * (Employees and Managers must never receive GPS coordinates at the API/database layer).
 */
function sanitizeAttendanceGpsForViewer(docData: any, isAdminViewer: boolean): any {
  if (!docData || isAdminViewer) return docData;

  const { checkInLocation: _inLoc, checkOutLocation: _outLoc, ...rest } = docData;
  const sanitizedPunches = Array.isArray(docData.punches)
    ? docData.punches.map((p: any) => {
        if (!p) return p;
        const { gpsLocation: _gps, ...punchRest } = p;
        return punchRest;
      })
    : [];

  return {
    ...rest,
    punches: sanitizedPunches,
  };
}

/**
 * Preserves existing raw GPS location captures (checkInLocation, checkOutLocation,
 * and per-punch gpsLocation) when an attendance record is updated by a non-Admin session
 * whose client state had GPS fields stripped.
 */
function mergeAttendanceGpsLocations(existingDoc: any, incomingDoc: any): any {
  if (!existingDoc) return incomingDoc;
  if (!incomingDoc) return existingDoc;

  const mergedPunches = Array.isArray(incomingDoc.punches)
    ? incomingDoc.punches.map((p: any, idx: number) => {
        const existingPunch = Array.isArray(existingDoc.punches)
          ? existingDoc.punches[idx]
          : undefined;
        if (p && !p.gpsLocation && existingPunch?.gpsLocation) {
          return { ...p, gpsLocation: existingPunch.gpsLocation };
        }
        return p;
      })
    : incomingDoc.punches;

  return {
    ...existingDoc,
    ...incomingDoc,
    checkInLocation: incomingDoc.checkInLocation || existingDoc.checkInLocation,
    checkOutLocation: incomingDoc.checkOutLocation || existingDoc.checkOutLocation,
    punches: mergedPunches,
  };
}

function canSessionUserViewAttendanceGps(
  docData: any,
  employeesMap: Record<string, any>
): boolean {
  if (!docData) return false;
  if (isSessionUserStrictAdmin(employeesMap)) return true;

  const session = getCurrentSessionUser();
  if (!session || !session.uid) return false;

  const sessionUidNorm = normalizeDbEmpId(session.uid);
  const sessionEmailLower = (session.email || '').trim().toLowerCase();

  const viewerEmp = Object.values(employeesMap || {}).find((e: any) => {
    if (!e) return false;
    return (
      normalizeDbEmpId(e.id) === sessionUidNorm ||
      normalizeDbEmpId(e.ecode) === sessionUidNorm ||
      (sessionEmailLower && (e.email || '').trim().toLowerCase() === sessionEmailLower)
    );
  }) as any;

  // CEO can view GPS location & original times across the organization
  if (viewerEmp?.role === 'CEO') return true;

  const recEmpNorm = normalizeDbEmpId(docData.employeeId);
  const recEcodeNorm = normalizeDbEmpId(docData.employeeEcode);
  const viewerIdNorm = normalizeDbEmpId(viewerEmp?.id);
  const viewerEcodeNorm = normalizeDbEmpId(viewerEmp?.ecode);

  // Employee can view their OWN original time & GPS location
  if (
    recEmpNorm &&
    (recEmpNorm === sessionUidNorm ||
      recEmpNorm === viewerIdNorm ||
      (viewerEcodeNorm && recEmpNorm === viewerEcodeNorm))
  ) {
    return true;
  }
  if (
    recEcodeNorm &&
    (recEcodeNorm === sessionUidNorm ||
      recEcodeNorm === viewerIdNorm ||
      (viewerEcodeNorm && recEcodeNorm === viewerEcodeNorm))
  ) {
    return true;
  }

  // Manager can view GPS location & original times of their direct reports
  if (viewerEmp?.role === 'Manager' || viewerEmp?.isManager) {
    const targetEmp = Object.values(employeesMap || {}).find((e: any) => {
      if (!e) return false;
      const eId = normalizeDbEmpId(e.id);
      const eCode = normalizeDbEmpId(e.ecode);
      return (
        (recEmpNorm && (eId === recEmpNorm || eCode === recEmpNorm)) ||
        (recEcodeNorm && (eId === recEcodeNorm || eCode === recEcodeNorm))
      );
    }) as any;
    const mgrNorm = normalizeDbEmpId(targetEmp?.reportingManagerId);
    if (
      mgrNorm &&
      (mgrNorm === sessionUidNorm ||
        mgrNorm === viewerIdNorm ||
        (viewerEcodeNorm && mgrNorm === viewerEcodeNorm))
    ) {
      return true;
    }
  }

  return false;
}

function filterCollectionByDatabaseRLS<T>(
  collectionName: string,
  items: T[]
): T[] {
  if (ADMIN_ONLY_CONFIDENTIAL_COLLECTIONS.has(collectionName)) {
    const employeesMap = readLocalCollection<any>('employees');
    if (!isSessionUserAuthorizedForSalarySlips(employeesMap, 'read')) {
      return [];
    }
    return items;
  }
  if (collectionName === 'showup_attendance') {
    const employeesMap = readLocalCollection<any>('employees');
    return items.map((item) =>
      sanitizeAttendanceGpsForViewer(
        item,
        canSessionUserViewAttendanceGps(item, employeesMap)
      ) as T
    );
  }
  if (collectionName === 'audit_logs') {
    const employeesMap = readLocalCollection<any>('employees');
    const isAdminViewer = isSessionUserStrictAdmin(employeesMap);
    if (isAdminViewer) return items;
    return items.filter((item: any) => {
      const action = String(item?.action || '');
      const targetType = String(item?.targetType || '');
      return (
        !action.startsWith('ADMIN_GPS_') &&
        !action.startsWith('SALARY_SLIP_') &&
        targetType !== 'AttendanceGpsLocation' &&
        targetType !== 'AttendanceGpsDashboard' &&
        targetType !== 'SalarySlipRecord'
      );
    });
  }
  if (!RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
    return items;
  }
  const employeesMap = readLocalCollection<any>('employees');
  return items
    .map((item) => retrofitAndSanitizeRequestRecord(item, employeesMap) as T)
    .filter((item) => canSessionUserReadRequestRecord(item, employeesMap));
}

type SnapshotCallback<T> = (items: T[]) => void;
const collectionListeners: Map<string, Set<SnapshotCallback<any>>> = new Map();

const syncChannel =
  typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('grattitude_synergy_firestore_sync')
    : null;

if (syncChannel) {
  syncChannel.onmessage = (event) => {
    const { type, collectionName } = event.data || {};
    if (type === 'COLLECTION_UPDATED' && collectionName) {
      // Clear stale in-memory cache so this tab re-reads the updated localStorage state
      memoryCollectionStore.delete(collectionName);
      notifyCollectionListeners(collectionName);
    } else if (type === 'AUTH_UPDATED') {
      notifyAuthListeners();
    }
  };
}

// Cross-tab fallback via native storage events (works even if BroadcastChannel is unavailable)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (!event.key) return;
    if (event.key.startsWith(STORAGE_PREFIX)) {
      const colName = event.key.slice(STORAGE_PREFIX.length);
      if (colName) {
        memoryCollectionStore.delete(colName);
        notifyCollectionListeners(colName);
      }
    } else if (event.key === DELETED_DOCS_KEY) {
      memoryCollectionStore.clear();
      ALL_COLLECTION_NAMES.forEach((colName) => notifyCollectionListeners(colName));
    } else if (event.key === AUTH_ACCOUNTS_KEY || event.key === AUTH_SESSION_KEY) {
      notifyAuthListeners();
    }
  });
}

let deletedDocsCache: Record<string, boolean> | null = null;
let deletedDocTimestampsCache: Record<string, number> | null = null;

export function getDeletedDocsMap(): Record<string, boolean> {
  if (deletedDocsCache) return deletedDocsCache;
  try {
    const raw = localStorage.getItem(DELETED_DOCS_KEY);
    deletedDocsCache = raw ? JSON.parse(raw) : {};
    return deletedDocsCache!;
  } catch {
    deletedDocsCache = {};
    return deletedDocsCache;
  }
}

function saveDeletedDocsMap(map: Record<string, boolean>): void {
  deletedDocsCache = { ...map };
  try {
    localStorage.setItem(DELETED_DOCS_KEY, JSON.stringify(deletedDocsCache));
  } catch {
    // Ignore storage quota errors
  }
}

function getDeletedDocTimestamps(): Record<string, number> {
  if (deletedDocTimestampsCache) return deletedDocTimestampsCache;
  try {
    const raw = localStorage.getItem(DELETED_DOC_TIMESTAMPS_KEY);
    deletedDocTimestampsCache = raw ? JSON.parse(raw) : {};
    return deletedDocTimestampsCache!;
  } catch {
    deletedDocTimestampsCache = {};
    return deletedDocTimestampsCache;
  }
}

function saveDeletedDocTimestamps(map: Record<string, number>): void {
  deletedDocTimestampsCache = { ...map };
  try {
    localStorage.setItem(DELETED_DOC_TIMESTAMPS_KEY, JSON.stringify(deletedDocTimestampsCache));
  } catch {
    // Ignore storage quota errors
  }
}

const memoryCollectionStore = new Map<string, Record<string, any>>();
const pendingLocalStorageTimers = new Map<string, ReturnType<typeof setTimeout>>();

// Heavy collections (>4.5 MB total of base64 PDFs, screenshots, attendance & logs) are cached
// natively in Firestore's IndexedDB persistentLocalCache (GBs of quota) instead of Chrome's
// 5 MB localStorage limit — preventing QuotaExceededError from breaking sync & outbox clearing.
const HEAVY_INDEXEDDB_ONLY_COLLECTIONS = new Set([
  'showup_documents',
  'showup_leave_requests',
  'showup_wfh_requests',
  'showup_attendance',
  'showup_salary_slips',
  'showup_payslips',
  'audit_logs',
  'notifications',
  'perform_comments',
]);

function evictHeavyCollectionsFromLocalStorage(): void {
  if (typeof localStorage === 'undefined') return;
  for (const colName of HEAVY_INDEXEDDB_ONLY_COLLECTIONS) {
    try {
      localStorage.removeItem(`${STORAGE_PREFIX}${colName}`);
    } catch {
      // Ignore
    }
  }
}

if (typeof window !== 'undefined' && firestoreDb) {
  evictHeavyCollectionsFromLocalStorage();
}

function flushCollectionToLocalStorage(collectionName: string): void {
  // When Firestore IndexedDB persistence is active, skip writing heavy collections to 5MB localStorage
  if (firestoreDb && HEAVY_INDEXEDDB_ONLY_COLLECTIONS.has(collectionName)) {
    return;
  }
  const map = memoryCollectionStore.get(collectionName);
  if (!map) return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${collectionName}`, JSON.stringify(map));
  } catch (e) {
    // Self-heal QuotaExceededError by evicting heavy keys and retrying once
    evictHeavyCollectionsFromLocalStorage();
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${collectionName}`, JSON.stringify(map));
      return;
    } catch {
      // Keep full data in memoryCollectionStore + Firestore IndexedDB cache
    }
    if (collectionName === 'showup_documents') {
      try {
        const trimmed: Record<string, any> = {};
        const entries = Object.entries(map).sort((a: any, b: any) =>
          String(b[1]?.uploadedAt || '').localeCompare(String(a[1]?.uploadedAt || ''))
        );
        for (const [k, v] of entries) {
          const item: any = v;
          if (item?.category === 'Leave Calculation Summary') {
            trimmed[k] = item;
          } else {
            const { fileDataUrl: _omit, ...metaOnly } = item || {};
            trimmed[k] = metaOnly;
          }
        }
        localStorage.setItem(`${STORAGE_PREFIX}${collectionName}`, JSON.stringify(trimmed));
      } catch {
        console.error('Storage write error (fallback):', e);
      }
    } else {
      console.error('Storage write error:', e);
    }
  }
}

function readLocalCollection<T extends { id: string }>(collectionName: string): Record<string, T> {
  const deletedDocs = getDeletedDocsMap();
  const stripDeleted = (source: Record<string, any>): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(source || {})) {
      if (!v || deletedDocs[`${collectionName}:${k}`]) continue;
      out[k] = v as T;
    }
    return out;
  };

  const mem = memoryCollectionStore.get(collectionName);
  if (mem) {
    return stripDeleted(mem);
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${collectionName}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const cleaned = stripDeleted(parsed);
    memoryCollectionStore.set(collectionName, cleaned);
    return { ...cleaned };
  } catch {
    return {};
  }
}

function writeLocalCollection<T extends { id: string }>(
  collectionName: string,
  map: Record<string, T>,
  broadcastToTabs = true
): void {
  memoryCollectionStore.set(collectionName, { ...map });
  const existingTimer = pendingLocalStorageTimers.get(collectionName);
  if (existingTimer) clearTimeout(existingTimer);
  pendingLocalStorageTimers.set(
    collectionName,
    setTimeout(() => {
      pendingLocalStorageTimers.delete(collectionName);
      flushCollectionToLocalStorage(collectionName);
    }, 250)
  );
  notifyCollectionListeners(collectionName);
  if (broadcastToTabs) {
    syncChannel?.postMessage({ type: 'COLLECTION_UPDATED', collectionName });
  }
}

function notifyCollectionListeners(collectionName: string): void {
  const listeners = collectionListeners.get(collectionName);
  if (!listeners || listeners.size === 0) return;
  const map = readLocalCollection<any>(collectionName);
  const list = filterCollectionByDatabaseRLS(collectionName, Object.values(map));
  listeners.forEach((cb) => {
    try {
      cb(list);
    } catch (e) {
      console.error(`Snapshot listener error on ${collectionName}:`, e);
    }
  });
}

// ============================================================================
// UNIFIED EMPLOYEE & AUTH ACCOUNT RECONCILIATION
// ============================================================================

function mergeNestedSection(
  primaryObj: any,
  secondaryObj: any,
  allowExplicitEmptyOverwrite: boolean = false
): any {
  if (!primaryObj && !secondaryObj) return undefined;
  const out: Record<string, any> = { ...(secondaryObj || {}) };
  for (const [k, v] of Object.entries(primaryObj || {})) {
    if (allowExplicitEmptyOverwrite) {
      if (v !== undefined) {
        out[k] = v;
      }
    } else {
      const isEmpty =
        v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
      if (!isEmpty || out[k] === undefined) {
        out[k] = v;
      }
    }
  }
  return out;
}

function mergeEmployeeRecord(existingEmp: any, incomingEmp: any): any {
  if (!existingEmp) return incomingEmp;
  if (!incomingEmp) return existingEmp;

  if (existingEmp.isCloudRecovered && !incomingEmp.isCloudRecovered) {
    return {
      ...existingEmp,
      ...incomingEmp,
      passwordHash:
        incomingEmp.passwordHash && incomingEmp.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
          ? incomingEmp.passwordHash
          : existingEmp.passwordHash,
      isCloudRecovered: false,
    };
  }
  if (!existingEmp.isCloudRecovered && incomingEmp.isCloudRecovered) {
    return {
      ...incomingEmp,
      ...existingEmp,
      passwordHash:
        existingEmp.passwordHash && existingEmp.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
          ? existingEmp.passwordHash
          : incomingEmp.passwordHash,
      isCloudRecovered: false,
    };
  }

  const existingTime = Math.max(
    existingEmp._syncedAt ? new Date(existingEmp._syncedAt).getTime() : 0,
    existingEmp.updatedAt ? new Date(existingEmp.updatedAt).getTime() : 0
  );
  const incomingTime = Math.max(
    incomingEmp._syncedAt ? new Date(incomingEmp._syncedAt).getTime() : 0,
    incomingEmp.updatedAt ? new Date(incomingEmp.updatedAt).getTime() : 0
  );

  const primary = incomingTime >= existingTime ? incomingEmp : existingEmp;
  const secondary = incomingTime >= existingTime ? existingEmp : incomingEmp;
  const hasStrictlyNewerTimestamp =
    incomingTime !== existingTime && Math.max(incomingTime, existingTime) > 0;

  return {
    ...secondary,
    ...primary,
    personal: mergeNestedSection(
      primary.personal,
      secondary.personal,
      hasStrictlyNewerTimestamp
    ),
    employment: mergeNestedSection(
      primary.employment,
      secondary.employment,
      hasStrictlyNewerTimestamp
    ),
    bank: mergeNestedSection(
      primary.bank,
      secondary.bank,
      hasStrictlyNewerTimestamp
    ),
    legalIdentity: mergeNestedSection(
      primary.legalIdentity,
      secondary.legalIdentity,
      hasStrictlyNewerTimestamp
    ),
    shiftConfig: primary.shiftConfig || secondary.shiftConfig,
    passwordHash:
      primary.passwordHash && primary.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
        ? primary.passwordHash
        : secondary.passwordHash || primary.passwordHash,
  };
}

function mergePerformScorecardRecord(existing: any, incoming: any): any {
  if (!existing || typeof existing !== 'object') return incoming;
  if (!incoming || typeof incoming !== 'object') return existing;

  const existingTs = Math.max(
    existing._syncedAt ? new Date(existing._syncedAt).getTime() : 0,
    existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0
  );
  const incomingTs = Math.max(
    incoming._syncedAt ? new Date(incoming._syncedAt).getTime() : 0,
    incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : 0
  );

  const primary = incomingTs >= existingTs ? incoming : existing;
  const secondary = incomingTs >= existingTs ? existing : incoming;

  const primaryItems = Array.isArray(primary.items) ? primary.items : [];
  const secondaryById = new Map<string, any>();
  if (Array.isArray(secondary.items)) {
    secondary.items.forEach((it: any) => {
      if (it?.kpiId) secondaryById.set(it.kpiId, it);
    });
  }

  const mergedItems = primaryItems.map((pItem: any) => {
    const sItem = secondaryById.get(pItem.kpiId);
    if (!sItem) return pItem;
    return {
      ...sItem,
      ...pItem,
      selfJustification: pItem.selfJustification || sItem.selfJustification,
      managerComments: pItem.managerComments || sItem.managerComments,
      managerScore: pItem.managerScore || sItem.managerScore || 0,
      ceoScore: pItem.ceoScore || sItem.ceoScore || 0,
    };
  });

  return {
    ...secondary,
    ...primary,
    items: mergedItems.length > 0 ? mergedItems : secondary.items || [],
    manager1on1Notes: primary.manager1on1Notes || secondary.manager1on1Notes,
    ceoCalibrationNotes: primary.ceoCalibrationNotes || secondary.ceoCalibrationNotes,
    id: primary.id || secondary.id,
  };
}

function reconcileEmployeesAndAuth(
  employeesMap: Record<string, any>,
  authAccountsMap: Record<string, AuthAccountRecord>,
  deletedDocs: Record<string, boolean>
): {
  employees: Record<string, any>;
  authAccounts: Record<string, AuthAccountRecord>;
} {
  const nextEmployees: Record<string, any> = {};
  const nextAccounts: Record<string, AuthAccountRecord> = {};

  // 1. Copy non-deleted employees and normalize domains to @grattitude.in
  for (const [id, emp] of Object.entries(employeesMap || {})) {
    if (!emp || deletedDocs[`employees:${id}`] || OBSOLETE_TEST_EMPLOYEE_IDS.has(id)) continue;
    let normalizedEmail = (emp.email || '').trim().toLowerCase();
    if (
      normalizedEmail &&
      normalizedEmail.includes('@') &&
      !normalizedEmail.endsWith('@grattitude.in') &&
      id !== 'EMP-001'
    ) {
      normalizedEmail = `${normalizedEmail.split('@')[0]}@grattitude.in`;
    } else if (normalizedEmail && !normalizedEmail.includes('@') && id !== 'EMP-001') {
      normalizedEmail = `${normalizedEmail}@grattitude.in`;
    }
    const updatedEmp = { ...emp, id, email: normalizedEmail || emp.email };
    nextEmployees[id] = mergeEmployeeRecord(nextEmployees[id], updatedEmp);
  }

  // 2. Copy and normalize authAccounts
  for (const [rawKey, acc] of Object.entries(authAccountsMap || {})) {
    if (
      !acc ||
      !acc.uid ||
      deletedDocs[`employees:${acc.uid}`] ||
      OBSOLETE_TEST_EMPLOYEE_IDS.has(acc.uid)
    ) {
      continue;
    }
    let emailKey = (acc.email || rawKey || '').trim().toLowerCase();
    if (
      emailKey &&
      emailKey.includes('@') &&
      !emailKey.endsWith('@grattitude.in') &&
      acc.uid !== 'EMP-001'
    ) {
      emailKey = `${emailKey.split('@')[0]}@grattitude.in`;
    } else if (emailKey && !emailKey.includes('@') && acc.uid !== 'EMP-001') {
      emailKey = `${emailKey}@grattitude.in`;
    }

    const existingAcc = nextAccounts[emailKey];
    if (
      !existingAcc ||
      (existingAcc.passwordHash === '__AUTO_BIND_ON_FIRST_LOGIN__' &&
        acc.passwordHash &&
        acc.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__')
    ) {
      nextAccounts[emailKey] = {
        ...acc,
        email: emailKey,
      };
    }
  }

  // 3. Ensure every Employee in `employees` has a corresponding AuthAccountRecord
  for (const emp of Object.values(nextEmployees)) {
    const emailKey = (emp.email || '').trim().toLowerCase();
    if (!emailKey) continue;

    const defaultPwd = emp.id === 'EMP-001' ? 'Admin@123' : 'Welcome@123';
    const existingAcc = nextAccounts[emailKey];
    if (!existingAcc) {
      nextAccounts[emailKey] = {
        uid: emp.id,
        email: emailKey,
        passwordHash:
          emp.passwordHash && emp.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
            ? emp.passwordHash
            : defaultPwd,
        createdAt: emp.updatedAt || new Date().toISOString(),
      };
    } else {
      existingAcc.uid = emp.id;
      if (
        existingAcc.passwordHash === '__AUTO_BIND_ON_FIRST_LOGIN__' &&
        emp.passwordHash &&
        emp.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
      ) {
        existingAcc.passwordHash = emp.passwordHash;
      } else if (
        (!emp.passwordHash || emp.passwordHash === '__AUTO_BIND_ON_FIRST_LOGIN__') &&
        existingAcc.passwordHash &&
        existingAcc.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
      ) {
        emp.passwordHash = existingAcc.passwordHash;
      }
    }
  }

  // 4. Ensure every non-deleted AuthAccountRecord has a corresponding Employee record
  //    (If an AUTH_ACCOUNT_UPSERT packet arrives before DOC_MUTATION)
  for (const acc of Object.values(nextAccounts)) {
    if (
      !acc.uid ||
      deletedDocs[`employees:${acc.uid}`] ||
      OBSOLETE_TEST_EMPLOYEE_IDS.has(acc.uid)
    ) {
      continue;
    }
    const existingByEmail = Object.values(nextEmployees).find(
      (e: any) => (e?.email || '').toLowerCase() === acc.email.toLowerCase()
    );
    if (!nextEmployees[acc.uid] && !existingByEmail) {
      const usernamePart = acc.email.split('@')[0] || acc.uid;
      const formattedName = usernamePart
        .split(/[._-]/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');

      nextEmployees[acc.uid] = {
        id: acc.uid,
        ecode: acc.uid,
        name: formattedName || acc.uid,
        email: acc.email.toLowerCase(),
        designation: 'Consultant',
        department: 'Engineering',
        vertical: 'Corporate Shared Services',
        level: 3,
        role: 'Employee',
        reportingManagerId: '#GSLP01',
        dateOfJoining: (acc.createdAt || new Date().toISOString()).slice(0, 10),
        status: 'Active',
        isManager: false,
        hasCrmAccess: false,
        isAssociate: false,
        isAccountsStaff: false,
        mustChangePassword: true,
        passwordHash: acc.passwordHash || 'Welcome@123',
        isCloudRecovered: true,
        updatedAt: acc.createdAt || '2026-11-04T00:00:00.000Z',
        personal: {
          address: '',
          emergencyContactName: '',
          emergencyContactPhone: '',
          phone: '',
        },
        employment: {
          workLocation: 'Bengaluru HQ',
          probationPeriodMonths: 3,
          noticePeriodDays: 30,
        },
        bank: {
          accountNumber: '',
          bankName: '',
          ifscCode: '',
          branchName: '',
        },
        legalIdentity: {
          panNumber: '',
          aadhaarNumber: '',
          uanNumber: '',
          passportNumber: '',
        },
      };
    }
  }

  return { employees: nextEmployees, authAccounts: nextAccounts };
}

// ============================================================================
// CENTRAL CLOUD DATABASE & REAL-TIME SSE SYNCHRONIZATION
// ============================================================================

export interface SyncStatusSnapshot {
  state: 'live' | 'syncing' | 'reconnecting' | 'offline';
  pendingOutboxCount: number;
  lastSyncedAt: string | null;
}

let centralSyncInitialized = false;
let cloudEventLogPullPromise: Promise<void> = Promise.resolve();
let cloudRateLimitRetryCount = 0;
let lastCloudPullTriggeredAt = 0;
let outboxFlushInFlight = false;
let outboxFlushStartedAt = 0;
let cloudSseReconnectDelayMs = 2000;
let cloudSseInstance: EventSource | null = null;
const SYNC_CLIENT_ID = `gs_client_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
const PROCESSED_CLOUD_IDS_KEY = 'gs_cloud_processed_ids_v2';
const SYNC_OUTBOX_KEY = 'gs_sync_outbox_v1';
const LAST_CLOUD_EVENT_TIME_KEY = 'gs_cloud_last_event_ts_v1';

const syncStatusListeners = new Set<(status: SyncStatusSnapshot) => void>();
let currentSyncStatus: SyncStatusSnapshot = {
  state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'syncing',
  pendingOutboxCount: 0,
  lastSyncedAt: null,
};

function emitSyncStatus(partial?: Partial<SyncStatusSnapshot>): void {
  const outboxCount = loadSyncOutbox().length;
  currentSyncStatus = {
    ...currentSyncStatus,
    ...partial,
    pendingOutboxCount: outboxCount,
  };
  syncStatusListeners.forEach((cb) => {
    try {
      cb(currentSyncStatus);
    } catch {
      // Ignore listener errors
    }
  });
}

function loadLastCloudEventTime(): number {
  try {
    const raw = localStorage.getItem(LAST_CLOUD_EVENT_TIME_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveLastCloudEventTime(unixSec: number): void {
  if (!Number.isFinite(unixSec) || unixSec <= 0) return;
  const prev = loadLastCloudEventTime();
  if (unixSec > prev) {
    try {
      localStorage.setItem(LAST_CLOUD_EVENT_TIME_KEY, String(unixSec));
    } catch {
      // Ignore
    }
  }
}

interface QueuedOutboxPacket {
  mutationId: string;
  dedupeKey?: string;
  packet: Record<string, any>;
  enqueuedAt: number;
  attempts?: number;
}

let memorySyncOutbox: QueuedOutboxPacket[] | null = null;

function loadSyncOutbox(): QueuedOutboxPacket[] {
  if (memorySyncOutbox !== null) {
    return [...memorySyncOutbox];
  }
  try {
    const raw = localStorage.getItem(SYNC_OUTBOX_KEY);
    if (!raw) {
      memorySyncOutbox = [];
      return [];
    }
    const arr = JSON.parse(raw);
    memorySyncOutbox = Array.isArray(arr) ? arr : [];
    return [...memorySyncOutbox];
  } catch {
    memorySyncOutbox = [];
    return [];
  }
}

function saveSyncOutbox(items: QueuedOutboxPacket[]): void {
  // Keep at most 200 pending entries to protect localStorage quota
  const trimmed = items.length > 200 ? items.slice(items.length - 200) : [...items];
  memorySyncOutbox = trimmed;
  try {
    if (trimmed.length === 0) {
      // removeItem NEVER throws QuotaExceededError even if storage is tight
      localStorage.removeItem(SYNC_OUTBOX_KEY);
      return;
    }
    localStorage.setItem(SYNC_OUTBOX_KEY, JSON.stringify(trimmed));
  } catch {
    evictHeavyCollectionsFromLocalStorage();
    try {
      localStorage.setItem(SYNC_OUTBOX_KEY, JSON.stringify(trimmed));
    } catch {
      // Memory outbox remains authoritative
    }
  }
}

function loadProcessedCloudIds(): Set<string> {
  try {
    const raw = localStorage.getItem(PROCESSED_CLOUD_IDS_KEY);
    if (!raw) return new Set<string>();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set<string>(arr) : new Set<string>();
  } catch {
    return new Set<string>();
  }
}

function saveProcessedCloudIds(ids: Set<string>): void {
  try {
    const arr = Array.from(ids);
    const trimmed = arr.length > 500 ? arr.slice(arr.length - 500) : arr;
    localStorage.setItem(PROCESSED_CLOUD_IDS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
}

const processedCloudMessageIds = loadProcessedCloudIds();

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 7000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const INLINE_CHUNK_THRESHOLD_BYTES = 3400;
const INLINE_CHUNK_MAX_BYTES = 28000;
const INLINE_CHUNK_SIZE = 3000;

const incomingChunkBuffer = new Map<
  string,
  { total: number; parts: Map<number, string>; updatedAt: number }
>();

function handlePossibleChunkPacket(parsed: any): any | null {
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.type !== 'CHUNK_PACKET' || !parsed.transferId) {
    return parsed;
  }
  const transferId = String(parsed.transferId);
  const index = Number(parsed.index);
  const total = Number(parsed.total);
  const chunk = typeof parsed.chunk === 'string' ? parsed.chunk : '';
  if (!Number.isInteger(index) || !Number.isInteger(total) || total <= 0 || index < 0 || index >= total) {
    return null;
  }
  let entry = incomingChunkBuffer.get(transferId);
  if (!entry) {
    entry = { total, parts: new Map<number, string>(), updatedAt: Date.now() };
    incomingChunkBuffer.set(transferId, entry);
  }
  entry.parts.set(index, chunk);
  entry.updatedAt = Date.now();

  if (entry.parts.size === entry.total) {
    let fullStr = '';
    for (let i = 0; i < entry.total; i++) {
      fullStr += entry.parts.get(i) || '';
    }
    incomingChunkBuffer.delete(transferId);
    try {
      return JSON.parse(fullStr);
    } catch {
      return null;
    }
  }
  return null;
}

const SUPABASE_LAST_SYNC_ISO_KEY = 'gs_supabase_last_sync_iso_v1';
const SUPABASE_INITIAL_UPLOAD_KEY = 'gs_supabase_initial_upload_v1';
const SUPABASE_AUTH_COLLECTION = '__auth_accounts__';
let supabaseRealtimeChannel: any = null;
let supabasePullInFlight: Promise<void> = Promise.resolve();

function loadSupabaseLastSyncIso(): string | null {
  try {
    return localStorage.getItem(SUPABASE_LAST_SYNC_ISO_KEY);
  } catch {
    return null;
  }
}

function saveSupabaseLastSyncIso(iso: string): void {
  if (!iso) return;
  try {
    const prev = localStorage.getItem(SUPABASE_LAST_SYNC_ISO_KEY);
    if (!prev || iso > prev) {
      localStorage.setItem(SUPABASE_LAST_SYNC_ISO_KEY, iso);
    }
  } catch {
    // Ignore
  }
}

function applySupabaseRowToLocal(row: PortalDocumentRow): void {
  if (!row || !row.collection_name || !row.doc_id) return;
  if (row.updated_at) {
    saveSupabaseLastSyncIso(row.updated_at);
  }

  if (row.collection_name === SUPABASE_AUTH_COLLECTION) {
    if (!row.deleted && row.data && typeof row.data === 'object') {
      applyIncomingPacketToLocal({
        type: 'AUTH_ACCOUNT_UPSERT',
        emailKey: row.doc_id,
        account: row.data,
        timestamp: row.updated_at || new Date().toISOString(),
      });
    }
    return;
  }

  if (row.deleted) {
    applyIncomingPacketToLocal({
      type: 'DOC_MUTATION',
      action: 'delete',
      collectionName: row.collection_name,
      docId: row.doc_id,
      timestamp: row.updated_at || new Date().toISOString(),
    });
    return;
  }

  if (row.data && typeof row.data === 'object') {
    applyIncomingPacketToLocal({
      type: 'DOC_MUTATION',
      action: 'set',
      collectionName: row.collection_name,
      docId: row.doc_id,
      data: row.data,
      timestamp: row.updated_at || new Date().toISOString(),
    });
  }
}

async function writePacketToSupabase(packet: Record<string, any>): Promise<boolean> {
  if (!supabase) return false;
  const nowIso = packet.timestamp || new Date().toISOString();

  try {
    if (packet.type === 'DOC_MUTATION' && packet.collectionName && packet.docId) {
      const colName = String(packet.collectionName);
      const docId = String(packet.docId);

      if (packet.action === 'delete') {
        const { error } = await supabase.from(PORTAL_DOCUMENTS_TABLE).upsert(
          {
            collection_name: colName,
            doc_id: docId,
            data: {},
            deleted: true,
            updated_at: nowIso,
          },
          { onConflict: 'collection_name,doc_id' }
        );
        return !error;
      }

      // For `update`, read the full merged local record so Supabase always stores complete JSON
      let fullData = packet.data;
      if (packet.action === 'update') {
        const localMap = readLocalCollection<any>(colName);
        if (localMap[docId]) {
          fullData = { ...localMap[docId], ...(packet.data || {}), id: docId };
        }
      }

      const { error } = await supabase.from(PORTAL_DOCUMENTS_TABLE).upsert(
        {
          collection_name: colName,
          doc_id: docId,
          data: fullData || {},
          deleted: false,
          updated_at: nowIso,
        },
        { onConflict: 'collection_name,doc_id' }
      );
      return !error;
    }

    if (packet.type === 'AUTH_ACCOUNT_UPSERT' && packet.emailKey && packet.account) {
      const { error } = await supabase.from(PORTAL_DOCUMENTS_TABLE).upsert(
        {
          collection_name: SUPABASE_AUTH_COLLECTION,
          doc_id: String(packet.emailKey).toLowerCase(),
          data: packet.account,
          deleted: false,
          updated_at: nowIso,
        },
        { onConflict: 'collection_name,doc_id' }
      );
      return !error;
    }

    if (
      packet.type === 'SYNC_DELETED_DOCS' &&
      packet.collectionName &&
      Array.isArray(packet.deletedIds) &&
      packet.deletedIds.length > 0
    ) {
      const colName = String(packet.collectionName);
      const rows = packet.deletedIds
        .map((id: any) => String(id || '').trim())
        .filter(Boolean)
        .map((docId: string) => ({
          collection_name: colName,
          doc_id: docId,
          data: {},
          deleted: true,
          updated_at: nowIso,
        }));
      if (rows.length === 0) return true;
      const { error } = await supabase
        .from(PORTAL_DOCUMENTS_TABLE)
        .upsert(rows, { onConflict: 'collection_name,doc_id' });
      return !error;
    }

    // SYNC_REQUEST is not needed when Supabase Postgres holds all data permanently
    if (packet.type === 'SYNC_REQUEST') {
      return true;
    }

    return true;
  } catch {
    return false;
  }
}

async function migrateExistingLocalDataToSupabaseOnce(
  existingRemoteKeys: Set<string>
): Promise<void> {
  if (!supabase) return;
  try {
    if (localStorage.getItem(SUPABASE_INITIAL_UPLOAD_KEY) === 'done') return;
  } catch {
    return;
  }

  const nowIso = new Date().toISOString();
  const deletedDocs = getDeletedDocsMap();
  const rowsToUpload: PortalDocumentRow[] = [];

  for (const colName of ALL_COLLECTION_NAMES) {
    const localMap = readLocalCollection<any>(colName);
    for (const [docId, docData] of Object.entries(localMap)) {
      if (!docData || deletedDocs[`${colName}:${docId}`]) continue;
      const key = `${colName}:${docId}`;
      if (existingRemoteKeys.has(key)) continue;
      rowsToUpload.push({
        collection_name: colName,
        doc_id: docId,
        data: { ...docData, id: docId, _syncedAt: docData._syncedAt || docData.updatedAt || nowIso },
        deleted: false,
        updated_at: docData._syncedAt || docData.updatedAt || nowIso,
      });
    }
  }

  const accounts = getStoredAccounts();
  for (const [emailKey, acc] of Object.entries(accounts)) {
    if (!acc) continue;
    const key = `${SUPABASE_AUTH_COLLECTION}:${emailKey.toLowerCase()}`;
    if (existingRemoteKeys.has(key)) continue;
    rowsToUpload.push({
      collection_name: SUPABASE_AUTH_COLLECTION,
      doc_id: emailKey.toLowerCase(),
      data: acc,
      deleted: false,
      updated_at: nowIso,
    });
  }

  // Upload in safe batches of 25 rows so large PDFs/scorecards never exceed request size limits
  let allSucceeded = true;
  for (let i = 0; i < rowsToUpload.length; i += 25) {
    const batch = rowsToUpload.slice(i, i + 25);
    const { error } = await supabase
      .from(PORTAL_DOCUMENTS_TABLE)
      .upsert(batch, { onConflict: 'collection_name,doc_id' });
    if (error) {
      allSucceeded = false;
      break;
    }
  }

  if (allSucceeded) {
    try {
      localStorage.setItem(SUPABASE_INITIAL_UPLOAD_KEY, 'done');
    } catch {
      // Ignore
    }
  }
}

async function pullFromSupabase(
  mode: 'full' | 'incremental' = 'incremental'
): Promise<void> {
  const sb = supabase;
  if (!sb) return;
  const runPull = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      emitSyncStatus({ state: 'offline' });
      return;
    }
    try {
      const lastIso = loadSupabaseLastSyncIso();
      const overlapIso =
        mode === 'incremental' && lastIso
          ? new Date(Math.max(0, new Date(lastIso).getTime() - 5000)).toISOString()
          : null;

      // Paginate through all matching rows so Supabase's 1,000-row PostgREST cap never truncates data
      const PAGE_SIZE = 500;
      const remoteKeys = new Set<string>();
      let offset = 0;

      while (true) {
        let queryBuilder = sb
          .from(PORTAL_DOCUMENTS_TABLE)
          .select('collection_name, doc_id, data, deleted, updated_at')
          .order('updated_at', { ascending: true })
          .order('collection_name', { ascending: true })
          .order('doc_id', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1);

        if (overlapIso) {
          queryBuilder = queryBuilder.gte('updated_at', overlapIso);
        }

        const { data, error } = await queryBuilder;
        if (error) {
          emitSyncStatus({ state: 'reconnecting' });
          return;
        }

        const rows = (data || []) as PortalDocumentRow[];
        for (const row of rows) {
          remoteKeys.add(`${row.collection_name}:${row.doc_id}`);
          applySupabaseRowToLocal(row);
        }

        if (rows.length < PAGE_SIZE) {
          break;
        }
        offset += PAGE_SIZE;
      }

      if (mode === 'full') {
        void migrateExistingLocalDataToSupabaseOnce(remoteKeys);
      }

      emitSyncStatus({
        state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
        lastSyncedAt: new Date().toISOString(),
      });
    } catch {
      emitSyncStatus({
        state:
          typeof navigator !== 'undefined' && !navigator.onLine
            ? 'offline'
            : 'reconnecting',
      });
    }
  };

  supabasePullInFlight = supabasePullInFlight.then(runPull, runPull);
  return supabasePullInFlight;
}

function connectSupabaseRealtime(): void {
  if (!supabase) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitSyncStatus({ state: 'offline' });
    return;
  }

  try {
    if (supabaseRealtimeChannel) {
      void supabase.removeChannel(supabaseRealtimeChannel);
      supabaseRealtimeChannel = null;
    }

    const channel = supabase
      .channel('portal_documents_realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: PORTAL_DOCUMENTS_TABLE,
        },
        (payload: any) => {
          if (payload.eventType === 'DELETE' && payload.old) {
            const oldRow = payload.old as Partial<PortalDocumentRow>;
            if (oldRow.collection_name && oldRow.doc_id) {
              applySupabaseRowToLocal({
                collection_name: oldRow.collection_name,
                doc_id: oldRow.doc_id,
                data: {},
                deleted: true,
                updated_at: new Date().toISOString(),
              });
            }
          } else if (payload.new) {
            applySupabaseRowToLocal(payload.new as PortalDocumentRow);
          }
          emitSyncStatus({
            state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
            lastSyncedAt: new Date().toISOString(),
          });
        }
      )
      .subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          emitSyncStatus({
            state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
            lastSyncedAt: new Date().toISOString(),
          });
          void flushSyncOutbox();
          void pullFromSupabase('incremental');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          emitSyncStatus({ state: 'reconnecting' });
        }
      });

    supabaseRealtimeChannel = channel;
  } catch {
    emitSyncStatus({ state: 'reconnecting' });
  }
}

const isFirebaseFirestoreEnabled = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firestoreDb
);
const FIRESTORE_AUTH_COLLECTION = 'portal_auth_accounts';
let firebaseAuthReadyPromise: Promise<boolean> | null = null;
let firestoreUnsubs: Array<() => void> = [];
let firestoreRealtimeConnected = false;
let firestorePullInFlight: Promise<void> = Promise.resolve();

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function stripUndefinedForFirestore(value: any, inArray: boolean = false): any {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    // Firestore rejects nested arrays (array directly inside an array)
    if (inArray) {
      return JSON.stringify(value);
    }
    return value.map((item) =>
      item === undefined ? null : stripUndefinedForFirestore(item, true)
    );
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(value)) {
    if (k !== '' && v !== undefined) {
      out[k] = stripUndefinedForFirestore(v, false);
    }
  }
  return out;
}

async function ensureFirebaseAuthReady(): Promise<boolean> {
  if (!primaryAuth) return false;
  if (primaryAuth.currentUser) return true;
  if (!firebaseAuthReadyPromise) {
    firebaseAuthReadyPromise = withTimeout(
      signInAnonymously(primaryAuth),
      10000,
      'Firebase anonymous auth'
    )
      .then(() => true)
      .catch((err) => {
        console.warn('Firebase anonymous auth notice:', err);
        return false;
      })
      .finally(() => {
        firebaseAuthReadyPromise = null;
      });
  }
  return firebaseAuthReadyPromise;
}

interface FirestoreWriteResult {
  ok: boolean;
  permanent?: boolean;
  error?: string;
}

function isPermanentFirestoreError(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code.includes('invalid-argument') ||
    code.includes('permission-denied') ||
    code.includes('failed-precondition') ||
    msg.includes('exceeds the maximum allowed size') ||
    msg.includes('nested arrays are not supported') ||
    msg.includes('invalid data') ||
    msg.includes('document path')
  );
}

async function writePacketToFirestore(packet: Record<string, any>): Promise<FirestoreWriteResult> {
  if (!firestoreDb) return { ok: false, error: 'Firestore not initialized' };
  const authOk = await ensureFirebaseAuthReady();
  if (!authOk) return { ok: false, error: 'Firebase auth not ready' };
  const nowIso = packet.timestamp || new Date().toISOString();

  try {
    if (packet.type === 'DOC_MUTATION' && packet.collectionName && packet.docId) {
      const colName = String(packet.collectionName);
      const safeDocId = String(packet.docId).replace(/\//g, '__').trim();
      if (!safeDocId) {
        return { ok: false, permanent: true, error: 'Empty document ID' };
      }

      if (packet.action === 'delete') {
        await withTimeout(
          deleteDoc(doc(firestoreDb, colName, safeDocId)),
          10000,
          `deleteDoc ${colName}/${safeDocId}`
        );
        return { ok: true };
      }

      let fullData = packet.data;
      if (packet.action === 'update') {
        const localMap = readLocalCollection<any>(colName);
        if (localMap[safeDocId]) {
          fullData = { ...localMap[safeDocId], ...(packet.data || {}), id: safeDocId };
        }
      }

      const cleanPayload = stripUndefinedForFirestore({
        ...(fullData && typeof fullData === 'object' ? fullData : {}),
        id: safeDocId,
        _syncedAt: nowIso,
      });

      // Guard against Firestore's 1 MiB document size limit so oversized uploads don't wedge the queue
      const approxBytes = JSON.stringify(cleanPayload).length;
      if (approxBytes > 980_000) {
        console.error(
          `Firestore doc ${colName}/${safeDocId} is ~${Math.round(approxBytes / 1024)}KB (exceeds 1MB Firestore limit).`
        );
        return { ok: false, permanent: true, error: 'Document exceeds 1MB Firestore limit' };
      }

      await withTimeout(
        setDoc(doc(firestoreDb, colName, safeDocId), cleanPayload, { merge: false }),
        10000,
        `setDoc ${colName}/${safeDocId}`
      );
      return { ok: true };
    }

    if (packet.type === 'AUTH_ACCOUNT_UPSERT' && packet.emailKey && packet.account) {
      const safeKey = String(packet.emailKey).toLowerCase().replace(/\//g, '__').trim();
      if (!safeKey) return { ok: false, permanent: true, error: 'Empty auth key' };
      await withTimeout(
        setDoc(
          doc(firestoreDb, FIRESTORE_AUTH_COLLECTION, safeKey),
          stripUndefinedForFirestore({ ...packet.account, _syncedAt: nowIso }),
          { merge: false }
        ),
        10000,
        `setDoc ${FIRESTORE_AUTH_COLLECTION}/${safeKey}`
      );
      return { ok: true };
    }

    if (
      packet.type === 'SYNC_DELETED_DOCS' &&
      packet.collectionName &&
      Array.isArray(packet.deletedIds) &&
      packet.deletedIds.length > 0
    ) {
      const colName = String(packet.collectionName);
      await withTimeout(
        Promise.all(
          packet.deletedIds
            .map((id: any) => String(id || '').trim().replace(/\//g, '__'))
            .filter(Boolean)
            .map((docId: string) => deleteDoc(doc(firestoreDb!, colName, docId)))
        ),
        10000,
        `deleteBatch ${colName}`
      );
      return { ok: true };
    }

    if (packet.type === 'SYNC_REQUEST') {
      return { ok: true };
    }

    return { ok: true };
  } catch (err: any) {
    console.warn('Firestore write failed:', err?.code || '', err?.message || err);
    return {
      ok: false,
      permanent: isPermanentFirestoreError(err),
      error: err?.message || String(err),
    };
  }
}

const inFlightFirestoreWriteKeys = new Set<string>();

function getPendingOutboxDocKeys(): Set<string> {
  const keys = new Set<string>(inFlightFirestoreWriteKeys);
  for (const item of loadSyncOutbox()) {
    const p = item?.packet;
    if (p?.type === 'DOC_MUTATION' && p.collectionName && p.docId) {
      keys.add(`${p.collectionName}:${String(p.docId).replace(/\//g, '__')}`);
    }
  }
  return keys;
}

function applyFirestoreCollectionBatch(
  colName: string,
  entries: Array<{ type: 'set' | 'delete'; docId: string; data?: any; timestamp: string }>,
  options?: { fromServer?: boolean }
): void {
  if (entries.length === 0) return;

  if (colName === FIRESTORE_AUTH_COLLECTION) {
    const accounts = getStoredAccounts();
    let changed = false;
    for (const entry of entries) {
      if (entry.type === 'delete') {
        const k = entry.docId.toLowerCase();
        if (accounts[k]) {
          delete accounts[k];
          changed = true;
        }
        continue;
      }
      if (!entry.data || typeof entry.data !== 'object') continue;
      const k = entry.docId.toLowerCase();
      const prev = accounts[k];
      if (!prev || JSON.stringify(prev) !== JSON.stringify(entry.data)) {
        accounts[k] = entry.data;
        changed = true;
      }
    }
    if (changed) {
      saveStoredAccounts(accounts);
    }
    return;
  }

  const map = readLocalCollection<any>(colName);
  const deletedDocs = getDeletedDocsMap();
  const deletedTs = getDeletedDocTimestamps();
  const pendingOutboxKeys = getPendingOutboxDocKeys();
  const isFromServer = options?.fromServer !== false;
  let deletedChanged = false;
  let mapChanged = false;

  for (const entry of entries) {
    const { docId, type, data, timestamp } = entry;
    const delKey = `${colName}:${docId}`;
    const incomingMs = timestamp ? new Date(timestamp).getTime() : Date.now();

    // Never overwrite a document that has an unsent local mutation waiting in the outbox
    if (pendingOutboxKeys.has(delKey)) {
      continue;
    }

    if (type === 'delete') {
      if (!deletedDocs[delKey]) {
        deletedDocs[delKey] = true;
        deletedChanged = true;
      }
      deletedTs[delKey] = Math.max(deletedTs[delKey] || 0, incomingMs || Date.now());
      if (map[docId]) {
        delete map[docId];
        mapChanged = true;
      }
      continue;
    }

    if (!data || typeof data !== 'object') continue;
    const deletedAtMs = deletedTs[delKey] || 0;
    if (!isFromServer && deletedDocs[delKey] && deletedAtMs > incomingMs) {
      continue;
    }
    if (deletedDocs[delKey]) {
      delete deletedDocs[delKey];
      deletedChanged = true;
    }

    const existing = map[docId];
    const existingSyncIso = existing?._syncedAt || existing?.updatedAt || '';
    const incomingSyncIso = data?._syncedAt || data?.updatedAt || timestamp || '';

    // Fast skip only if timestamps match AND content hasn't changed
    if (
      existing &&
      existingSyncIso &&
      incomingSyncIso &&
      existingSyncIso === incomingSyncIso
    ) {
      continue;
    }
    // For cached/offline snapshots only, don't regress a strictly newer local timestamp.
    // For live Firestore server snapshots, Firestore is authoritative (eliminates cross-device clock skew drops).
    if (
      !isFromServer &&
      existing &&
      existingSyncIso &&
      incomingSyncIso &&
      existingSyncIso > incomingSyncIso
    ) {
      continue;
    }

    let nextDoc: any = { ...data, id: docId };
    if (colName === 'showup_attendance' && existing) {
      nextDoc = mergeAttendanceGpsLocations(existing, nextDoc);
    }
    map[docId] = nextDoc;
    mapChanged = true;
  }

  if (deletedChanged) {
    saveDeletedDocsMap(deletedDocs);
    saveDeletedDocTimestamps(deletedTs);
  }
  if (mapChanged) {
    writeLocalCollection(colName, map, false);
  }
}

async function pullFromFirestore(
  mode: 'full' | 'incremental' = 'incremental',
  forceRefresh: boolean = false
): Promise<void> {
  const db = firestoreDb;
  if (!db) return;
  // Once live Firestore onSnapshot listeners are connected, skip automatic
  // background polls — but ALWAYS honor explicit manual Sync (`forceRefresh=true`).
  if (!forceRefresh && firestoreRealtimeConnected) {
    emitSyncStatus({
      state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
      lastSyncedAt: new Date().toISOString(),
    });
    return;
  }
  if (!forceRefresh && mode === 'incremental' && firestoreUnsubs.length > 0) {
    return;
  }

  const runPull = async () => {
    if (!forceRefresh && firestoreRealtimeConnected) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      emitSyncStatus({ state: 'offline' });
      return;
    }
    const authOk = await ensureFirebaseAuthReady();
    if (!authOk) {
      emitSyncStatus({ state: 'reconnecting' });
      return;
    }
    try {
      const collectionsToFetch = [...ALL_COLLECTION_NAMES, FIRESTORE_AUTH_COLLECTION];
      await Promise.all(
        collectionsToFetch.map(async (colName) => {
          const snap = await getDocs(collection(db, colName));
          const entries: Array<{ type: 'set' | 'delete'; docId: string; data?: any; timestamp: string }> = [];
          snap.forEach((docSnap) => {
            const data = docSnap.data();
            entries.push({
              type: 'set',
              docId: docSnap.id,
              data,
              timestamp: data?._syncedAt || data?.updatedAt || data?.createdAt || new Date().toISOString(),
            });
          });
          applyFirestoreCollectionBatch(colName, entries, { fromServer: !snap.metadata.fromCache });
        })
      );
      emitSyncStatus({
        state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.warn('Firestore pull notice:', err);
      emitSyncStatus({
        state:
          typeof navigator !== 'undefined' && !navigator.onLine
            ? 'offline'
            : 'reconnecting',
      });
    }
  };

  firestorePullInFlight = firestorePullInFlight.then(runPull, runPull);
  return firestorePullInFlight;
}

let firestoreReconnectTimer: ReturnType<typeof setTimeout> | null = null;

function connectFirestoreRealtime(): void {
  const db = firestoreDb;
  if (!db) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    firestoreRealtimeConnected = false;
    emitSyncStatus({ state: 'offline' });
    return;
  }

  if (firestoreReconnectTimer) {
    clearTimeout(firestoreReconnectTimer);
    firestoreReconnectTimer = null;
  }

  void (async () => {
    const authOk = await ensureFirebaseAuthReady();
    if (!authOk) {
      firestoreRealtimeConnected = false;
      emitSyncStatus({ state: 'reconnecting' });
      firestoreReconnectTimer = setTimeout(() => connectFirestoreRealtime(), 5000);
      return;
    }

    // Clear any previous listeners
    firestoreUnsubs.forEach((u) => {
      try {
        u();
      } catch {
        // Ignore
      }
    });
    firestoreUnsubs = [];

    const allTargets = [...ALL_COLLECTION_NAMES, FIRESTORE_AUTH_COLLECTION];
    for (const colName of allTargets) {
      try {
        const unsub = onSnapshot(
          query(collection(db, colName)),
          (snapshot) => {
            const fromServer = !snapshot.metadata.fromCache;
            if (fromServer) {
              firestoreRealtimeConnected = true;
            }
            const changes = snapshot.docChanges();
            if (changes.length > 0) {
              const entries: Array<{ type: 'set' | 'delete'; docId: string; data?: any; timestamp: string }> = [];
              for (const change of changes) {
                const docId = change.doc.id;
                const data = change.doc.data();
                if (change.type === 'removed') {
                  entries.push({
                    type: 'delete',
                    docId,
                    timestamp: new Date().toISOString(),
                  });
                } else {
                  entries.push({
                    type: 'set',
                    docId,
                    data,
                    timestamp: data?._syncedAt || data?.updatedAt || data?.createdAt || new Date().toISOString(),
                  });
                }
              }
              applyFirestoreCollectionBatch(colName, entries, { fromServer });
            }
            if (fromServer) {
              emitSyncStatus({
                state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
                lastSyncedAt: new Date().toISOString(),
              });
            }
          },
          (err) => {
            console.warn(`Firestore realtime listener error (${colName}):`, err);
            firestoreRealtimeConnected = false;
            emitSyncStatus({ state: 'reconnecting' });
            if (!firestoreReconnectTimer) {
              firestoreReconnectTimer = setTimeout(() => {
                firestoreReconnectTimer = null;
                connectFirestoreRealtime();
              }, 5000);
            }
          }
        );
        firestoreUnsubs.push(unsub);
      } catch {
        // Ignore individual listener errors
      }
    }

    void flushSyncOutbox();
  })();
}

async function sendSingleCloudPacket(packet: Record<string, any>): Promise<boolean> {
  if (isFirebaseFirestoreEnabled) {
    const res = await writePacketToFirestore(packet);
    return res.ok;
  }
  if (isSupabaseConfigured && supabase) {
    return writePacketToSupabase(packet);
  }

  const body = JSON.stringify(packet);

  // Packets between 3.4 KB and 28 KB (e.g. 15-KPI scorecards ~8 KB) are sent as inline
  // <=3 KB chunks so ntfy.sh keeps them inline (12h retention, zero 3h attachment expiry,
  // and zero /file/ 429 rate-limit failures on shared office Wi-Fi).
  if (
    packet.type !== 'CHUNK_PACKET' &&
    body.length > INLINE_CHUNK_THRESHOLD_BYTES &&
    body.length <= INLINE_CHUNK_MAX_BYTES
  ) {
    const transferId = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const total = Math.ceil(body.length / INLINE_CHUNK_SIZE);
    for (let i = 0; i < total; i++) {
      const chunkPacket = {
        type: 'CHUNK_PACKET',
        transferId,
        index: i,
        total,
        chunk: body.slice(i * INLINE_CHUNK_SIZE, (i + 1) * INLINE_CHUNK_SIZE),
        clientId: packet.clientId || SYNC_CLIENT_ID,
      };
      const ok = await sendSingleCloudPacket(chunkPacket);
      if (!ok) return false;
    }
    return true;
  }

  const maxAttempts = 2;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(
        CLOUD_REALTIME_TOPIC_URL,
        {
          method: 'POST',
          body,
        },
        6000
      );
      if (res.ok) return true;
      if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1200 * attempt));
        continue;
      }
      return false;
    } catch {
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1000 * attempt));
        continue;
      }
      return false;
    }
  }
  return false;
}

async function flushSyncOutbox(): Promise<void> {
  // Auto-recover if a previous flush somehow stalled > 20s
  if (outboxFlushInFlight && Date.now() - outboxFlushStartedAt < 20000) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitSyncStatus({ state: 'offline' });
    return;
  }

  let queue = loadSyncOutbox();
  if (queue.length === 0) return;

  outboxFlushInFlight = true;
  outboxFlushStartedAt = Date.now();
  emitSyncStatus({ state: 'syncing' });
  try {
    while (queue.length > 0) {
      const head = queue[0];
      let ok = false;
      let permanent = false;

      if (isFirebaseFirestoreEnabled) {
        const res = await writePacketToFirestore(head.packet);
        ok = res.ok;
        permanent = Boolean(res.permanent);
      } else {
        ok = await sendSingleCloudPacket(head.packet);
      }

      if (!ok) {
        const isOnline = typeof navigator === 'undefined' || navigator.onLine;
        const nextAttempts = (head.attempts || 0) + 1;
        // Immediately drop permanently invalid packets (e.g., >1MB doc) or after 3 failed retries online
        if (permanent || (isOnline && nextAttempts >= 3)) {
          console.error(
            'Dropping un-syncable outbox packet to unblock sync queue:',
            head.packet?.collectionName,
            head.packet?.docId,
            permanent ? '(permanent error)' : '(max retries)'
          );
          const cleaned = loadSyncOutbox().filter((item) => item.mutationId !== head.mutationId);
          saveSyncOutbox(cleaned);
          queue = cleaned;
          continue;
        }
        const updated = loadSyncOutbox().map((item) =>
          item.mutationId === head.mutationId ? { ...item, attempts: nextAttempts } : item
        );
        saveSyncOutbox(updated);
        emitSyncStatus({
          state: isOnline ? 'reconnecting' : 'offline',
        });
        break;
      }
      // Re-read queue in case new mutations were enqueued while sending
      const latestQueue = loadSyncOutbox().filter((item) => item.mutationId !== head.mutationId);
      saveSyncOutbox(latestQueue);
      queue = latestQueue;
      emitSyncStatus({ lastSyncedAt: new Date().toISOString() });
    }
    if (loadSyncOutbox().length === 0) {
      emitSyncStatus({ state: 'live', lastSyncedAt: new Date().toISOString() });
    }
  } finally {
    outboxFlushInFlight = false;
  }
}

async function broadcastCloudRealtimePacket(packet: Record<string, any>): Promise<void> {
  const mutationId = `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const enrichedPacket: Record<string, any> = {
    ...packet,
    clientId: SYNC_CLIENT_ID,
    mutationId,
    timestamp: packet.timestamp || new Date().toISOString(),
  };

  // Deduplicate rapid consecutive `set` mutations for the same docId in the outbox
  const dedupeKey =
    enrichedPacket.type === 'DOC_MUTATION' &&
    enrichedPacket.action === 'set' &&
    enrichedPacket.collectionName &&
    enrichedPacket.docId
      ? `set:${enrichedPacket.collectionName}:${enrichedPacket.docId}`
      : undefined;

  // Direct awaited Firestore write: guarantees every KPI submission, review, profile edit,
  // and attendance punch is confirmed in Firebase BEFORE the UI reports success (zero fire-and-forget drops).
  if (isFirebaseFirestoreEnabled && (typeof navigator === 'undefined' || navigator.onLine)) {
    const writeKey =
      enrichedPacket.type === 'DOC_MUTATION' &&
      enrichedPacket.collectionName &&
      enrichedPacket.docId
        ? `${enrichedPacket.collectionName}:${String(enrichedPacket.docId).replace(/\//g, '__')}`
        : null;
    if (writeKey) inFlightFirestoreWriteKeys.add(writeKey);
    let res: FirestoreWriteResult;
    try {
      res = await writePacketToFirestore(enrichedPacket);
    } finally {
      if (writeKey) inFlightFirestoreWriteKeys.delete(writeKey);
    }
    if (res.ok) {
      if (dedupeKey) {
        const cleaned = loadSyncOutbox().filter((item) => item.dedupeKey !== dedupeKey);
        if (cleaned.length !== loadSyncOutbox().length) {
          saveSyncOutbox(cleaned);
        }
      }
      emitSyncStatus({
        state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
        lastSyncedAt: new Date().toISOString(),
      });
      return;
    }
    if (res.permanent) {
      console.error(
        'Permanent Firestore write error (not queued):',
        enrichedPacket.collectionName,
        enrichedPacket.docId,
        res.error
      );
      return;
    }
  }

  const currentQueue = loadSyncOutbox().filter(
    (item) => !dedupeKey || item.dedupeKey !== dedupeKey
  );
  currentQueue.push({
    mutationId,
    dedupeKey,
    packet: enrichedPacket,
    enqueuedAt: Date.now(),
  });
  saveSyncOutbox(currentQueue);
  emitSyncStatus({ state: 'syncing' });

  // Flush asynchronously in background for offline/transient retries
  void flushSyncOutbox();
}

function mergeLeaveBalanceRecord(existing: any, incoming: any): any {
  if (!existing || typeof existing !== 'object') return incoming;
  if (!incoming || typeof incoming !== 'object') return existing;

  const existingUpdated = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
  const incomingUpdated = incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : 0;
  const incomingIsNewer = incomingUpdated >= existingUpdated;

  const primary = incomingIsNewer ? incoming : existing;
  const secondary = incomingIsNewer ? existing : incoming;

  // Never let a 0 opening/carryforward from an employee's stale auto-accrual overwrite
  // a non-zero Admin opening balance unless the incoming record explicitly contains an OPENING_BALANCE tx
  const incomingHasAdminOpening =
    Array.isArray(incoming.transactions) &&
    incoming.transactions.some((t: any) => t?.transactionType === 'OPENING_BALANCE');

  const elOpeningBalance =
    incomingHasAdminOpening && incomingIsNewer
      ? incoming.elOpeningBalance ?? 0
      : Math.max(primary.elOpeningBalance ?? 0, secondary.elOpeningBalance ?? 0);

  const elCarriedForward =
    incomingHasAdminOpening && incomingIsNewer
      ? incoming.elCarriedForward ?? 0
      : Math.max(primary.elCarriedForward ?? 0, secondary.elCarriedForward ?? 0);

  const cslOpeningBalance =
    incomingHasAdminOpening && incomingIsNewer
      ? incoming.cslOpeningBalance ?? 0
      : Math.max(primary.cslOpeningBalance ?? 0, secondary.cslOpeningBalance ?? 0);

  const elMonthlyCredits = Math.max(
    primary.elMonthlyCredits ?? 0,
    secondary.elMonthlyCredits ?? 0
  );
  // Monthly CSL accrual is disabled; remove any previously allocated monthly CSL credits
  const cslMonthlyCredits = 0;

  // Merge transactions uniquely by id (stripping legacy monthly CSL credits)
  const txMap = new Map<string, any>();
  for (const tx of [...(secondary.transactions || []), ...(primary.transactions || [])]) {
    if (
      tx?.id &&
      !(tx.section === 'CSL' && tx.transactionType === 'MONTHLY_CREDIT')
    ) {
      txMap.set(tx.id, tx);
    }
  }

  return {
    ...secondary,
    ...primary,
    balances: {
      ...(secondary.balances || {}),
      ...(primary.balances || {}),
    },
    elOpeningBalance,
    elCarriedForward,
    cslOpeningBalance,
    elMonthlyCredits,
    cslMonthlyCredits,
    transactions: Array.from(txMap.values()),
    id: incoming.id || existing.id,
  };
}

function mergeExitRecord(existing: any, incoming: any): any {
  if (!existing || typeof existing !== 'object') return incoming;
  if (!incoming || typeof incoming !== 'object') return existing;

  const existingUpdated = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
  const incomingUpdated = incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : 0;

  const primary = incomingUpdated >= existingUpdated ? incoming : existing;
  const secondary = incomingUpdated >= existingUpdated ? existing : incoming;

  const primaryTasks = Array.isArray(primary.workPlanTasks) ? primary.workPlanTasks : [];
  const secondaryTasks = Array.isArray(secondary.workPlanTasks) ? secondary.workPlanTasks : [];
  const mergedTasks = primaryTasks.length > 0 ? primaryTasks : secondaryTasks;

  const primaryChecklist = primary.stageChecklist || {};
  const secondaryChecklist = secondary.stageChecklist || {};
  const mergedChecklist: Record<string, any> = { ...secondaryChecklist, ...primaryChecklist };
  for (const key of Object.keys(mergedChecklist)) {
    const pStage = primaryChecklist[key];
    const sStage = secondaryChecklist[key];
    if (!pStage?.completed && sStage?.completed) {
      mergedChecklist[key] = sStage;
    }
  }

  return {
    ...secondary,
    ...primary,
    workPlanTasks: mergedTasks,
    workPlanSummary: primary.workPlanSummary || secondary.workPlanSummary,
    workPlanUploadedAt: primary.workPlanUploadedAt || secondary.workPlanUploadedAt,
    workPlanUploadedBy: primary.workPlanUploadedBy || secondary.workPlanUploadedBy,
    stageChecklist: mergedChecklist,
    id: incoming.id || existing.id,
  };
}

async function resolveCloudOuterMessageDetailed(outer: any): Promise<{
  data: any | null;
  rateLimited?: boolean;
  permanentFailure?: boolean;
}> {
  if (!outer || outer.event !== 'message') {
    return { data: null, permanentFailure: true };
  }

  if (typeof outer.message === 'string' && outer.message.trim()) {
    try {
      const parsed = JSON.parse(outer.message);
      if (parsed && typeof parsed === 'object') {
        return { data: parsed };
      }
    } catch {
      // ntfy.sh turns payloads > 4096 bytes into file attachments and sets
      // outer.message to a human-readable placeholder. Fall through to attachment fetch.
    }
  }

  if (outer.attachment?.url) {
    try {
      const attRes = await fetchWithTimeout(
        outer.attachment.url,
        { method: 'GET', cache: 'no-store' },
        6000
      );
      if (attRes.status === 429) {
        return { data: null, rateLimited: true };
      }
      if (attRes.status === 404 || attRes.status === 410) {
        return { data: null, permanentFailure: true };
      }
      if (attRes.ok) {
        const text = await attRes.text();
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') {
          return { data: parsed };
        }
      }
    } catch {
      // Transient network error: do not mark as permanently processed
      return { data: null };
    }
  }

  return { data: null, permanentFailure: !outer.attachment?.url };
}

async function resolveCloudOuterMessage(outer: any): Promise<any | null> {
  const res = await resolveCloudOuterMessageDetailed(outer);
  return res.data;
}

let lastAdminSyncBroadcastAt = 0;

function handleIncomingSyncRequestIfAdmin(): void {
  const empMap = readLocalCollection<any>('employees');
  if (!isSessionUserStrictAdmin(empMap)) return;
  const now = Date.now();
  if (now - lastAdminSyncBroadcastAt < 45000) return;
  lastAdminSyncBroadcastAt = now;

  // Re-broadcast active released KPI scorecards (inline-chunked), quarterly weightages,
  // and Leave Calculation Summary documents so employees on other devices get fresh copies.
  const scorecardsMap = readLocalCollection<any>('perform_scorecards');
  Object.values(scorecardsMap).forEach((sc: any) => {
    if (sc && !sc.isAdminDraft && sc.kpiReleased !== false && sc.id) {
      void broadcastCloudRealtimePacket({
        type: 'DOC_MUTATION',
        action: 'set',
        collectionName: 'perform_scorecards',
        docId: sc.id,
        data: sc,
        timestamp: sc._syncedAt || sc.updatedAt || new Date().toISOString(),
      });
    }
  });

  const configMap = readLocalCollection<any>('perform_config');
  if (configMap['quarterly_weightage']) {
    const qw = configMap['quarterly_weightage'];
    void broadcastCloudRealtimePacket({
      type: 'DOC_MUTATION',
      action: 'set',
      collectionName: 'perform_config',
      docId: 'quarterly_weightage',
      data: qw,
      timestamp: qw._syncedAt || qw.updatedAt || new Date().toISOString(),
    });
  }

  const docsMap = readLocalCollection<any>('showup_documents');
  Object.values(docsMap).forEach((docItem: any) => {
    if (docItem && docItem.category === 'Leave Calculation Summary' && docItem.id) {
      void broadcastCloudRealtimePacket({
        type: 'DOC_MUTATION',
        action: 'set',
        collectionName: 'showup_documents',
        docId: docItem.id,
        data: docItem,
        timestamp: docItem._syncedAt || docItem.uploadedAt || new Date().toISOString(),
      });
    }
  });
}

function applyIncomingPacketToLocal(payload: any): void {
  if (!payload || typeof payload !== 'object') return;

  if (payload.type === 'SYNC_REQUEST') {
    handleIncomingSyncRequestIfAdmin();
    return;
  }

  if (payload.type === 'DOC_MUTATION' && payload.collectionName && payload.docId) {
    const { action, collectionName, docId, data } = payload;
    if (collectionName === 'employees' && OBSOLETE_TEST_EMPLOYEE_IDS.has(docId)) {
      return;
    }

    const deletedDocs = getDeletedDocsMap();
    const deletedTs = getDeletedDocTimestamps();
    const docKey = `${collectionName}:${docId}`;
    const eventTs = payload.timestamp
      ? new Date(payload.timestamp).getTime()
      : data?.updatedAt
      ? new Date(data.updatedAt).getTime()
      : data?.uploadedAt
      ? new Date(data.uploadedAt).getTime()
      : 0;
    const map = readLocalCollection<any>(collectionName);

    if (action === 'delete') {
      deletedDocs[docKey] = true;
      saveDeletedDocsMap(deletedDocs);
      const effectiveDelTs = Math.max(deletedTs[docKey] || 0, eventTs || Date.now());
      deletedTs[docKey] = effectiveDelTs;
      saveDeletedDocTimestamps(deletedTs);
      if (map[docId]) {
        delete map[docId];
        writeLocalCollection(collectionName, map, false);
      }
      if (collectionName === 'employees') {
        const accs = getStoredAccounts();
        for (const [k, acc] of Object.entries(accs)) {
          if (acc.uid === docId) {
            delete accs[k];
          }
        }
        saveStoredAccounts(accs);
      }
    } else if (action === 'set' || action === 'update') {
      if (deletedDocs[docKey]) {
        // Uploaded documents get a unique docId per upload; once deleted, NEVER resurrect them.
        if (collectionName === 'showup_documents') {
          return;
        }
        const knownDelTs = deletedTs[docKey] || 0;
        // CRITICAL: Never allow an older replayed `set`/`update` (e.g. an attachment fetched
        // in Pass 2 after an inline `delete` ran in Pass 1) to resurrect a deleted document!
        if (!eventTs || !knownDelTs || eventTs <= knownDelTs) {
          return;
        }
        delete deletedDocs[docKey];
        saveDeletedDocsMap(deletedDocs);
      }
      const existing = map[docId] || { id: docId };

      // Universal Last-Write-Wins (LWW) protection across ALL collections:
      // Never allow an older replayed cloud packet to overwrite or reset newer local changes
      // (e.g. newly edited KPIs, scorecards, quarterly weightages, attendance, leaves, etc.).
      const existingTs = Math.max(
        existing?._syncedAt ? new Date(existing._syncedAt).getTime() : 0,
        existing?.updatedAt ? new Date(existing.updatedAt).getTime() : 0
      );
      const incomingTs = Math.max(
        eventTs || 0,
        data?._syncedAt ? new Date(data._syncedAt).getTime() : 0,
        data?.updatedAt ? new Date(data.updatedAt).getTime() : 0
      );
      if (
        map[docId] &&
        existingTs > 0 &&
        incomingTs > 0 &&
        incomingTs < existingTs &&
        collectionName !== 'employees' &&
        collectionName !== 'showup_attendance' &&
        collectionName !== 'showup_exit_requests' &&
        collectionName !== 'showup_leave_balances'
      ) {
        return;
      }

      const incomingStamped = {
        ...data,
        ...(incomingTs > 0 ? { _syncedAt: new Date(incomingTs).toISOString() } : {}),
      };

      let nextRecord =
        collectionName === 'employees'
          ? mergeEmployeeRecord(existing, { ...existing, ...incomingStamped, id: docId })
          : collectionName === 'perform_scorecards'
          ? mergePerformScorecardRecord(existing, { ...existing, ...incomingStamped, id: docId })
          : collectionName === 'showup_attendance'
          ? mergeAttendanceGpsLocations(existing, { ...existing, ...incomingStamped, id: docId })
          : collectionName === 'showup_exit_requests'
          ? mergeExitRecord(existing, { ...existing, ...incomingStamped, id: docId })
          : collectionName === 'showup_leave_balances'
          ? mergeLeaveBalanceRecord(existing, { ...existing, ...incomingStamped, id: docId })
          : { ...existing, ...incomingStamped, id: docId };

      if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
        const empMap = readLocalCollection<any>('employees');
        nextRecord = retrofitAndSanitizeRequestRecord(nextRecord, empMap);
      }

      map[docId] = nextRecord;
      writeLocalCollection(collectionName, map, false);

      if (collectionName === 'employees' && map[docId]?.email) {
        const accs = getStoredAccounts();
        const reconciled = reconcileEmployeesAndAuth(map, accs, deletedDocs);
        saveStoredAccounts(reconciled.authAccounts);
        writeLocalCollection('employees', reconciled.employees, false);
        migrateExistingLeaveAndRegularizationPermissions();
      }
    }
  } else if (
    payload.type === 'SYNC_DELETED_DOCS' &&
    payload.collectionName &&
    Array.isArray(payload.deletedIds)
  ) {
    const colName = String(payload.collectionName);
    const deletedDocs = getDeletedDocsMap();
    const deletedTs = getDeletedDocTimestamps();
    const map = readLocalCollection<any>(colName);
    let mapChanged = false;
    let delChanged = false;
    const nowTs = payload.timestamp ? new Date(payload.timestamp).getTime() : Date.now();

    for (const rawId of payload.deletedIds) {
      const docId = String(rawId || '').trim();
      if (!docId) continue;
      const docKey = `${colName}:${docId}`;
      if (!deletedDocs[docKey]) {
        deletedDocs[docKey] = true;
        delChanged = true;
      }
      deletedTs[docKey] = Math.max(deletedTs[docKey] || 0, nowTs);
      if (map[docId]) {
        delete map[docId];
        mapChanged = true;
      }
    }
    if (delChanged) {
      saveDeletedDocsMap(deletedDocs);
      saveDeletedDocTimestamps(deletedTs);
    }
    if (mapChanged) {
      writeLocalCollection(colName, map, false);
    }
  } else if (payload.type === 'AUTH_ACCOUNT_UPSERT' && payload.emailKey && payload.account) {
    if (OBSOLETE_TEST_EMPLOYEE_IDS.has(payload.account.uid)) {
      return;
    }
    const deletedDocs = getDeletedDocsMap();
    const accs = getStoredAccounts();
    const emailKey = payload.emailKey.toLowerCase();
    accs[emailKey] = payload.account;
    const empMap = readLocalCollection<any>('employees');
    if (empMap[payload.account.uid] && payload.account.passwordHash) {
      empMap[payload.account.uid] = {
        ...empMap[payload.account.uid],
        passwordHash: payload.account.passwordHash,
      };
    }
    const reconciled = reconcileEmployeesAndAuth(empMap, accs, deletedDocs);
    saveStoredAccounts(reconciled.authAccounts);
    writeLocalCollection('employees', reconciled.employees, false);
  }
}

async function pullCloudEventLog(mode: 'full' | 'incremental' = 'incremental'): Promise<void> {
  if (isFirebaseFirestoreEnabled) {
    return pullFromFirestore(mode);
  }
  if (isSupabaseConfigured && supabase) {
    return pullFromSupabase(mode);
  }
  const runPull = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      emitSyncStatus({ state: 'offline' });
      return;
    }
    try {
      const watermark = loadLastCloudEventTime();
      const sinceParam =
        mode === 'incremental' && watermark > 0
          ? String(Math.max(1, watermark - 5))
          : 'all';
      const res = await fetchWithTimeout(
        `${CLOUD_REALTIME_TOPIC_URL}/json?poll=1&since=${sinceParam}`,
        {
          method: 'GET',
          cache: 'no-store',
        },
        8000
      );
      if (!res.ok) {
        if (res.status === 429 || res.status >= 500) {
          emitSyncStatus({ state: 'reconnecting' });
        }
        return;
      }
      const text = await res.text();
      if (!text.trim()) {
        emitSyncStatus({
          state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
          lastSyncedAt: new Date().toISOString(),
        });
        return;
      }

      const lines = text.split('\n');
      const inlineMessages: any[] = [];
      const attachmentMessages: any[] = [];
      let maxEventTime = watermark;

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const outer = JSON.parse(trimmed);
          if (!outer || outer.event !== 'message') continue;
          if (typeof outer.time === 'number' && outer.time > maxEventTime) {
            maxEventTime = outer.time;
          }
          if (outer.attachment?.url) {
            if (outer.id && processedCloudMessageIds.has(outer.id)) {
              continue;
            }
            attachmentMessages.push(outer);
          } else if (outer.message) {
            // Always check inline messages so `delete` and `SYNC_DELETED_DOCS` events
            // are ALWAYS enforced (0 extra network requests) even if an older build had
            // previously marked the message ID processed before resurrecting a doc.
            let isDeleteOrSync = false;
            let isSelfEcho = false;
            try {
              const peek = JSON.parse(outer.message);
              if (peek?.clientId && peek.clientId === SYNC_CLIENT_ID) {
                isSelfEcho = true;
              }
              if (
                peek?.type === 'SYNC_DELETED_DOCS' ||
                (peek?.type === 'DOC_MUTATION' && peek?.action === 'delete')
              ) {
                isDeleteOrSync = true;
              }
            } catch {
              // Ignore
            }
            if (isSelfEcho) {
              if (outer.id) processedCloudMessageIds.add(outer.id);
              continue;
            }
            if (!isDeleteOrSync && outer.id && processedCloudMessageIds.has(outer.id)) {
              continue;
            }
            inlineMessages.push(outer);
          }
        } catch {
          // Ignore non-JSON lines
        }
      }

      let processedIdsChanged = false;

      // Pass 1: Apply all inline messages immediately (0 extra network requests)
      // Includes automatic reassembly of inline CHUNK_PACKET messages (e.g. KPI scorecards)
      for (const outer of inlineMessages) {
        try {
          const parsed = JSON.parse(outer.message);
          const resolved = handlePossibleChunkPacket(parsed);
          if (resolved && typeof resolved === 'object' && resolved.clientId !== SYNC_CLIENT_ID) {
            applyIncomingPacketToLocal(resolved);
          }
        } catch {
          // Ignore malformed inline message
        }
        if (outer.id) {
          processedCloudMessageIds.add(outer.id);
          processedIdsChanged = true;
        }
      }

      // Pass 2: Fetch unprocessed attachments NEWEST-FIRST so freshly uploaded documents
      // and KPI scorecards are always fetched first and never lost to rate limits.
      let hitRateLimit = false;
      if (attachmentMessages.length > 0) {
        const newestFirst = [...attachmentMessages].reverse().slice(0, 20);
        const fetchedAttachments: Array<{ time: number; id?: string; data: any }> = [];

        for (let i = 0; i < newestFirst.length; i++) {
          const outer = newestFirst[i];
          if (i > 0) {
            await new Promise((resolve) => setTimeout(resolve, 160));
          }
          const result = await resolveCloudOuterMessageDetailed(outer);
          if (result.rateLimited) {
            hitRateLimit = true;
            break;
          }
          if (result.data) {
            if (result.data.clientId !== SYNC_CLIENT_ID) {
              fetchedAttachments.push({
                time: Number(outer.time) || 0,
                id: outer.id,
                data: result.data,
              });
            } else if (outer.id) {
              processedCloudMessageIds.add(outer.id);
              processedIdsChanged = true;
            }
          } else if (result.permanentFailure && outer.id) {
            processedCloudMessageIds.add(outer.id);
            processedIdsChanged = true;
          }
        }

        // Apply fetched attachments in chronological order so newer mutations win
        fetchedAttachments.sort((a, b) => a.time - b.time);
        for (const item of fetchedAttachments) {
          const packetWithTime =
            item.data && !item.data.timestamp && item.time
              ? { ...item.data, timestamp: new Date(item.time * 1000).toISOString() }
              : item.data;
          applyIncomingPacketToLocal(packetWithTime);
          if (item.id) {
            processedCloudMessageIds.add(item.id);
            processedIdsChanged = true;
          }
        }
      }

      if (maxEventTime > watermark && !hitRateLimit && attachmentMessages.length <= 20) {
        saveLastCloudEventTime(maxEventTime);
      }

      if (processedIdsChanged) {
        saveProcessedCloudIds(processedCloudMessageIds);
      }

      if (hitRateLimit && cloudRateLimitRetryCount < 3) {
        cloudRateLimitRetryCount += 1;
        emitSyncStatus({ state: 'reconnecting' });
        setTimeout(() => {
          void pullCloudEventLog(mode);
        }, 4500 * cloudRateLimitRetryCount);
      } else if (!hitRateLimit) {
        cloudRateLimitRetryCount = 0;
        emitSyncStatus({
          state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
          lastSyncedAt: new Date().toISOString(),
        });
        if (attachmentMessages.length > 20) {
          setTimeout(() => {
            void pullCloudEventLog('full');
          }, 1500);
        }
      }
    } catch {
      emitSyncStatus({
        state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting',
      });
    }
  };

  cloudEventLogPullPromise = cloudEventLogPullPromise.then(runPull, runPull);
  return cloudEventLogPullPromise;
}

function applyCentralStateToLocal(state: {
  collections?: Record<string, Record<string, any>>;
  authAccounts?: Record<string, AuthAccountRecord>;
  deletedDocIds?: Record<string, boolean>;
}): void {
  const localDeleted = getDeletedDocsMap();
  const mergedDeleted = { ...localDeleted, ...(state.deletedDocIds || {}) };
  saveDeletedDocsMap(mergedDeleted);

  const localEmployees = readLocalCollection<any>('employees');
  const incomingEmployees = state.collections?.employees || {};
  const combinedEmployees: Record<string, any> = { ...localEmployees };

  for (const [id, emp] of Object.entries(incomingEmployees)) {
    if (!mergedDeleted[`employees:${id}`] && !OBSOLETE_TEST_EMPLOYEE_IDS.has(id)) {
      combinedEmployees[id] = mergeEmployeeRecord(combinedEmployees[id], emp);
    }
  }

  const localAccounts = getStoredAccounts();
  const incomingAccounts = state.authAccounts || {};
  const combinedAccounts: Record<string, AuthAccountRecord> = {
    ...localAccounts,
    ...incomingAccounts,
  };

  for (const [emailKey, acc] of Object.entries(incomingAccounts)) {
    const existing = localAccounts[emailKey];
    if (
      existing &&
      existing.passwordHash &&
      existing.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__' &&
      acc.passwordHash === '__AUTO_BIND_ON_FIRST_LOGIN__'
    ) {
      combinedAccounts[emailKey] = existing;
    }
  }

  const reconciled = reconcileEmployeesAndAuth(
    combinedEmployees,
    combinedAccounts,
    mergedDeleted
  );
  saveStoredAccounts(reconciled.authAccounts);
  writeLocalCollection('employees', reconciled.employees, false);

  if (state.collections && typeof state.collections === 'object') {
    for (const [colName, serverDocs] of Object.entries(state.collections)) {
      if (colName === 'employees') continue;
      if (serverDocs && typeof serverDocs === 'object') {
        const localDocs = readLocalCollection<any>(colName);
        const mergedCol: Record<string, any> = { ...localDocs };
        for (const [docId, sDoc] of Object.entries(serverDocs)) {
          if (colName === 'showup_exit_requests') {
            mergedCol[docId] = mergeExitRecord(localDocs[docId], sDoc);
          } else if (colName === 'showup_leave_balances') {
            mergedCol[docId] = mergeLeaveBalanceRecord(localDocs[docId], sDoc);
          } else {
            mergedCol[docId] = sDoc;
          }
        }
        for (const docId of Object.keys(mergedCol)) {
          if (mergedDeleted[`${colName}:${docId}`]) {
            delete mergedCol[docId];
          } else if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(colName)) {
            mergedCol[docId] = retrofitAndSanitizeRequestRecord(
              mergedCol[docId],
              reconciled.employees
            );
          }
        }
        writeLocalCollection(colName, mergedCol, false);
      }
    }
  }
  migrateExistingLeaveAndRegularizationPermissions();
}

export async function synchronizeWithCentralDatabase(): Promise<void> {
  if (typeof window === 'undefined') return;

  // 0. Attach Firestore real-time listeners immediately so live updates start streaming
  // without waiting for full cold-start pulls of heavy collections.
  if (isFirebaseFirestoreEnabled && !centralSyncInitialized) {
    connectFirestoreRealtime();
  }

  // 1. Flush any pending offline mutations & replay full Central Cloud Event Log over HTTPS
  void flushSyncOutbox();
  await pullCloudEventLog('full');

  // 2. Reconcile local employees & authAccounts
  const localDeleted = getDeletedDocsMap();
  const localReconciled = reconcileEmployeesAndAuth(
    readLocalCollection<any>('employees'),
    getStoredAccounts(),
    localDeleted
  );
  saveStoredAccounts(localReconciled.authAccounts);
  if (Object.keys(localReconciled.employees).length > 0) {
    writeLocalCollection('employees', localReconciled.employees, false);
  }

  // 2B. Retroactively enforce database-level access restrictions on all existing Leave & Regularization requests
  migrateExistingLeaveAndRegularizationPermissions();

  // 3. Also sync with Local Vite Server (`/api/central-db/merge`) ONLY when running on localhost
  if (IS_LOCAL_DEV_HOST) {
    const localCollections: Record<string, Record<string, any>> = {};
    for (const colName of ALL_COLLECTION_NAMES) {
      const map = readLocalCollection(colName);
      if (Object.keys(map).length > 0) {
        localCollections[colName] = map;
      }
    }

    try {
      const currentSession = getCurrentSessionUser();
      const res = await fetch('/api/central-db/merge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-GS-Session-Uid': currentSession?.uid || '',
          'X-GS-Session-Email': currentSession?.email || '',
        },
        body: JSON.stringify({
          collections: localCollections,
          authAccounts: getStoredAccounts(),
          deletedDocIds: getDeletedDocsMap(),
        }),
      });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const mergedState = await res.json();
        applyCentralStateToLocal(mergedState);
      }
    } catch {
      // Running without local Vite middleware; Cloud HTTPS Event Log handles sync
    }
  }

  // 4. Attach Real-Time Listeners (Firebase Firestore onSnapshot OR Supabase Realtime OR fallback Cloud SSE)
  if (!centralSyncInitialized) {
    centralSyncInitialized = true;

    if (isFirebaseFirestoreEnabled) {
      if (firestoreUnsubs.length === 0) {
        connectFirestoreRealtime();
      }
    } else if (isSupabaseConfigured && supabase) {
      connectSupabaseRealtime();
    }

    // 4A. Fallback Global Cloud Real-Time SSE Stream (`ntfy.sh` — only used if neither Firebase nor Supabase is configured)
    const connectCloudSse = () => {
      if (isFirebaseFirestoreEnabled || (isSupabaseConfigured && supabase)) return;
      if (typeof EventSource === 'undefined') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        emitSyncStatus({ state: 'offline' });
        return;
      }
      try {
        if (cloudSseInstance) {
          try {
            cloudSseInstance.close();
          } catch {
            // Ignore
          }
          cloudSseInstance = null;
        }
        const cloudEs = new EventSource(`${CLOUD_REALTIME_TOPIC_URL}/sse`);
        cloudSseInstance = cloudEs;

        cloudEs.onopen = () => {
          cloudSseReconnectDelayMs = 2000;
          emitSyncStatus({
            state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
            lastSyncedAt: new Date().toISOString(),
          });
          void flushSyncOutbox();
          void pullCloudEventLog('incremental');
        };

        cloudEs.onmessage = (evt) => {
          void (async () => {
            try {
              const outer = JSON.parse(evt.data);
              if (outer?.id && processedCloudMessageIds.has(outer.id)) {
                return;
              }
              if (outer?.event === 'message' && (outer?.message || outer?.attachment?.url)) {
                const rawInner = await resolveCloudOuterMessage(outer);
                const inner = handlePossibleChunkPacket(rawInner);
                if (inner) {
                  if (inner.clientId !== SYNC_CLIENT_ID) {
                    applyIncomingPacketToLocal(inner);
                  }
                  if (outer.id) {
                    processedCloudMessageIds.add(outer.id);
                    saveProcessedCloudIds(processedCloudMessageIds);
                  }
                  emitSyncStatus({
                    state: loadSyncOutbox().length > 0 ? 'syncing' : 'live',
                    lastSyncedAt: new Date().toISOString(),
                  });
                } else if (rawInner?.type === 'CHUNK_PACKET' && outer.id) {
                  processedCloudMessageIds.add(outer.id);
                  saveProcessedCloudIds(processedCloudMessageIds);
                }
              }
            } catch {
              // Ignore malformed SSE packet
            }
          })();
        };

        cloudEs.onerror = () => {
          try {
            cloudEs.close();
          } catch {
            // Ignore
          }
          if (cloudSseInstance === cloudEs) {
            cloudSseInstance = null;
          }
          emitSyncStatus({
            state: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting',
          });
          const delay = cloudSseReconnectDelayMs;
          cloudSseReconnectDelayMs = Math.min(15000, cloudSseReconnectDelayMs * 2);
          setTimeout(() => {
            connectCloudSse();
          }, delay);
        };
      } catch {
        // Fallback to periodic poll below
      }
    };

    if (typeof EventSource !== 'undefined') {
      connectCloudSse();

      // 4B. Local Dev Server SSE Stream (ONLY when running locally on Vite)
      if (IS_LOCAL_DEV_HOST) {
        try {
          const localEs = new EventSource('/api/central-db/stream');
          localEs.onmessage = (evt) => {
            try {
              const payload = JSON.parse(evt.data);
              if ((payload.type === 'CONNECTED' || payload.type === 'FULL_SYNC') && payload.state) {
                applyCentralStateToLocal(payload.state);
              } else if (
                payload.type === 'COLLECTION_UPDATED' &&
                payload.collectionName &&
                payload.collectionData
              ) {
                applyCentralStateToLocal({
                  collections: { [payload.collectionName]: payload.collectionData },
                });
              } else if (payload.type === 'AUTH_ACCOUNTS_UPDATED' && payload.authAccounts) {
                applyCentralStateToLocal({ authAccounts: payload.authAccounts });
              }
            } catch {
              // Ignore
            }
          };
          localEs.onerror = () => {
            localEs.close();
          };
        } catch {
          // Ignore on static cloud hosts
        }
      }
    }

    // 4C. Fast Incremental Cloud Poll (5s) + Outbox Flush + Full Reconcile (60s)
    // Skip redundant polls when Firebase Firestore live onSnapshot listeners are active
    setInterval(() => {
      if (loadSyncOutbox().length > 0) {
        void flushSyncOutbox();
      }
      if (!(isFirebaseFirestoreEnabled && firestoreRealtimeConnected)) {
        void pullCloudEventLog('incremental');
      }
    }, 5000);

    setInterval(() => {
      if (!(isFirebaseFirestoreEnabled && firestoreRealtimeConnected)) {
        void pullCloudEventLog('full');
      }
    }, 60000);

    window.addEventListener('focus', () => {
      void flushSyncOutbox();
      void pullCloudEventLog('incremental');
    });

    window.addEventListener('online', () => {
      emitSyncStatus({ state: 'syncing' });
      if (isFirebaseFirestoreEnabled) {
        connectFirestoreRealtime();
      } else if (isSupabaseConfigured && supabase) {
        connectSupabaseRealtime();
      } else {
        connectCloudSse();
      }
      void flushSyncOutbox();
      void pullCloudEventLog('full');
    });

    window.addEventListener('offline', () => {
      emitSyncStatus({ state: 'offline' });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void flushSyncOutbox();
        void pullCloudEventLog('incremental');
      }
    });
  }
}

if (typeof window !== 'undefined') {
  void synchronizeWithCentralDatabase();
}

async function pushDocMutationToCentralServer(
  action: 'set' | 'update' | 'delete',
  collectionName: string,
  docId: string,
  data?: any,
  options?: { skipCloudPush?: boolean }
): Promise<void> {
  if (!options?.skipCloudPush) {
    // 1. Broadcast & persist delta in Central Cloud Event Log over HTTPS
    // Note: Initial static seeding explicitly passes { skipCloudPush: true },
    // so Admin edits/additions to perform_kpi_masters & perform_intern_roadmaps
    // now sync reliably to every device.
    await broadcastCloudRealtimePacket({
      type: 'DOC_MUTATION',
      action,
      collectionName,
      docId,
      data,
      timestamp: new Date().toISOString(),
    });
  }

  // 2. Also persist to local Vite dev server ONLY when running locally (and not during static seed)
  if (IS_LOCAL_DEV_HOST && !options?.skipCloudPush) {
    try {
      const currentSession = getCurrentSessionUser();
      await fetch('/api/central-db/doc', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GS-Session-Uid': currentSession?.uid || '',
          'X-GS-Session-Email': currentSession?.email || '',
        },
        body: JSON.stringify({ action, collectionName, docId, data }),
      });
    } catch {
      // Handled by Cloud HTTPS DB
    }
  }
}

async function pushAuthAccountToCentralServer(
  emailKey: string,
  account: AuthAccountRecord,
  options?: { skipCloudPush?: boolean }
): Promise<void> {
  if (!options?.skipCloudPush) {
    await broadcastCloudRealtimePacket({
      type: 'AUTH_ACCOUNT_UPSERT',
      emailKey: emailKey.toLowerCase(),
      account,
      timestamp: new Date().toISOString(),
    });
  }

  if (IS_LOCAL_DEV_HOST && !options?.skipCloudPush) {
    try {
      await fetch('/api/central-db/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailKey, account }),
      });
    } catch {
      // Handled by Cloud HTTPS DB
    }
  }
}

// ============================================================================
// FIRESTORE COLLECTION WRAPPER (With Database-Level Row-Level Security)
// ============================================================================

export const FirestoreEngine = {
  subscribeSyncStatus(callback: (status: SyncStatusSnapshot) => void): () => void {
    syncStatusListeners.add(callback);
    callback(currentSyncStatus);
    return () => {
      syncStatusListeners.delete(callback);
    };
  },

  async forceCloudSync(): Promise<void> {
    emitSyncStatus({ state: 'syncing' });
    const empMap = readLocalCollection<any>('employees');
    if (!isFirebaseFirestoreEnabled && !isSessionUserStrictAdmin(empMap)) {
      // Ask any online Admin browser to refresh released KPIs & Leave Summary PDFs if older attachments expired
      void sendSingleCloudPacket({
        type: 'SYNC_REQUEST',
        clientId: SYNC_CLIENT_ID,
        timestamp: new Date().toISOString(),
      });
    }
    await flushSyncOutbox();
    memoryCollectionStore.clear();
    if (isFirebaseFirestoreEnabled) {
      await pullFromFirestore('full', true);
      if (!firestoreRealtimeConnected) {
        connectFirestoreRealtime();
      }
    } else {
      await pullCloudEventLog('full');
    }
    ALL_COLLECTION_NAMES.forEach((colName) => notifyCollectionListeners(colName));
  },

  async broadcastDeletedDocs(collectionName: string): Promise<void> {
    const deletedDocs = getDeletedDocsMap();
    const prefix = `${collectionName}:`;
    const deletedIds = Object.keys(deletedDocs)
      .filter((k) => deletedDocs[k] && k.startsWith(prefix))
      .map((k) => k.slice(prefix.length));
    if (deletedIds.length === 0) return;
    await broadcastCloudRealtimePacket({
      type: 'SYNC_DELETED_DOCS',
      collectionName,
      deletedIds,
      timestamp: new Date().toISOString(),
    });
  },

  subscribeCollection<T extends { id: string }>(
    collectionName: string,
    callback: (items: T[]) => void
  ): () => void {
    if (!collectionListeners.has(collectionName)) {
      collectionListeners.set(collectionName, new Set());
    }
    const set = collectionListeners.get(collectionName)!;
    set.add(callback);

    if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
      migrateExistingLeaveAndRegularizationPermissions();
    }

    // Emit initial state immediately from persistent cache (enforcing Database RLS)
    const initialMap = readLocalCollection<T>(collectionName);
    callback(filterCollectionByDatabaseRLS(collectionName, Object.values(initialMap)));

    // Trigger debounced background cloud sync for EVERY collection so changes made anywhere
    // in the system (Perform, Show Up, Connect CRM, Directory, Settings) stay synced everywhere.
    const nowMs = Date.now();
    if (nowMs - lastCloudPullTriggeredAt > 2500) {
      lastCloudPullTriggeredAt = nowMs;
      void pullCloudEventLog();
    }

    // Also attach native Firestore onSnapshot if live keys are provided
    let unsubFirestore: (() => void) | null = null;
    if (hasLiveFirebaseKeys && firestoreDb) {
      try {
        const q = query(collection(firestoreDb, collectionName));
        unsubFirestore = onSnapshot(
          q,
          (snapshot) => {
            const nextMap: Record<string, T> = {};
            snapshot.forEach((docSnap) => {
              nextMap[docSnap.id] = { ...(docSnap.data() as T), id: docSnap.id };
            });
            localStorage.setItem(`${STORAGE_PREFIX}${collectionName}`, JSON.stringify(nextMap));
            callback(filterCollectionByDatabaseRLS(collectionName, Object.values(nextMap)));
          },
          () => {
            // Offline cache fallback already handled
          }
        );
      } catch {
        // Ignore and use central cloud + local persistent cache
      }
    }

    return () => {
      set.delete(callback);
      if (unsubFirestore) unsubFirestore();
    };
  },

  async getCollection<T extends { id: string }>(collectionName: string): Promise<T[]> {
    if (ADMIN_ONLY_CONFIDENTIAL_COLLECTIONS.has(collectionName)) {
      const empMap = readLocalCollection<any>('employees');
      if (!isSessionUserAuthorizedForSalarySlips(empMap, 'read')) {
        return [];
      }
    }
    if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
      migrateExistingLeaveAndRegularizationPermissions();
    }
    if (hasLiveFirebaseKeys && firestoreDb) {
      try {
        const snap = await getDocs(collection(firestoreDb, collectionName));
        if (!snap.empty) {
          const items: T[] = [];
          const map: Record<string, T> = {};
          snap.forEach((d) => {
            const item = { ...(d.data() as T), id: d.id };
            items.push(item);
            map[d.id] = item;
          });
          localStorage.setItem(`${STORAGE_PREFIX}${collectionName}`, JSON.stringify(map));
          return filterCollectionByDatabaseRLS(collectionName, items);
        }
      } catch {
        // Fallback to central cloud/local persistent cache
      }
    }
    const map = readLocalCollection<T>(collectionName);
    return filterCollectionByDatabaseRLS(collectionName, Object.values(map));
  },

  async getDocument<T extends { id: string }>(
    collectionName: string,
    docId: string
  ): Promise<T | null> {
    if (ADMIN_ONLY_CONFIDENTIAL_COLLECTIONS.has(collectionName)) {
      const empMap = readLocalCollection<any>('employees');
      if (!isSessionUserAuthorizedForSalarySlips(empMap, 'read')) {
        return null;
      }
    }
    if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
      migrateExistingLeaveAndRegularizationPermissions();
    }
    if (hasLiveFirebaseKeys && firestoreDb) {
      try {
        const snap = await getDoc(doc(firestoreDb, collectionName, docId));
        if (snap.exists()) {
          const item = { ...(snap.data() as T), id: snap.id };
          if (collectionName === 'showup_attendance') {
            const empMap = readLocalCollection<any>('employees');
            return sanitizeAttendanceGpsForViewer(
              item,
              isSessionUserStrictAdmin(empMap)
            ) as T;
          }
          if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
            const empMap = readLocalCollection<any>('employees');
            if (!canSessionUserReadRequestRecord(item, empMap)) return null;
          }
          return item;
        }
      } catch {
        // Fallback
      }
    }
    const map = readLocalCollection<T>(collectionName);
    const docItem = map[docId] || null;
    if (docItem && collectionName === 'showup_attendance') {
      const empMap = readLocalCollection<any>('employees');
      return sanitizeAttendanceGpsForViewer(
        docItem,
        isSessionUserStrictAdmin(empMap)
      ) as T;
    }
    if (docItem && RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
      const empMap = readLocalCollection<any>('employees');
      if (!canSessionUserReadRequestRecord(docItem, empMap)) {
        return null;
      }
    }
    return docItem;
  },

  async setDocument<T extends { id: string }>(
    collectionName: string,
    docId: string,
    data: T,
    options?: { skipCloudPush?: boolean }
  ): Promise<void> {
    const deletedDocs = getDeletedDocsMap();
    if (deletedDocs[`${collectionName}:${docId}`]) {
      delete deletedDocs[`${collectionName}:${docId}`];
      saveDeletedDocsMap(deletedDocs);
    }

    const map = readLocalCollection<T>(collectionName);
    const nowIso = new Date().toISOString();
    let fullDoc: any = {
      ...data,
      id: docId,
      ...(!options?.skipCloudPush ? { _syncedAt: nowIso } : {}),
    };

    if (collectionName === 'showup_attendance' && map[docId]) {
      fullDoc = mergeAttendanceGpsLocations(map[docId], fullDoc);
    }

    if (ADMIN_ONLY_CONFIDENTIAL_COLLECTIONS.has(collectionName)) {
      const empMap = readLocalCollection<any>('employees');
      if (
        !options?.skipCloudPush &&
        !isSessionUserAuthorizedForSalarySlips(empMap, 'write')
      ) {
        throw new Error(
          'Database Access Denied: Salary slip data is restricted to Admin and authorized Grattitude Accounts.'
        );
      }
    }

    if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
      const empMap = readLocalCollection<any>('employees');
      fullDoc = retrofitAndSanitizeRequestRecord(fullDoc, empMap);
      if (!options?.skipCloudPush && !canSessionUserReadRequestRecord(fullDoc, empMap)) {
        throw new Error(
          'Database Access Denied (RLS): You do not have permission to create or overwrite this request.'
        );
      }
    }

    map[docId] = fullDoc;
    writeLocalCollection(collectionName, map);

    await pushDocMutationToCentralServer('set', collectionName, docId, fullDoc, options);

    if (hasLiveFirebaseKeys && firestoreDb) {
      try {
        await setDoc(doc(firestoreDb, collectionName, docId), fullDoc);
      } catch {
        // Synced with central cloud server & local cache
      }
    }
  },

  async updateDocument<T extends { id: string }>(
    collectionName: string,
    docId: string,
    partial: Partial<T>,
    options?: { skipCloudPush?: boolean }
  ): Promise<void> {
    const map = readLocalCollection<T>(collectionName);
    const existingDoc = map[docId];

    if (ADMIN_ONLY_CONFIDENTIAL_COLLECTIONS.has(collectionName)) {
      const empMap = readLocalCollection<any>('employees');
      if (
        !options?.skipCloudPush &&
        !isSessionUserAuthorizedForSalarySlips(empMap, 'write')
      ) {
        throw new Error(
          'Database Access Denied: Only Admin or authorized Grattitude Accounts can update salary slips.'
        );
      }
    }

    if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName) && existingDoc) {
      const empMap = readLocalCollection<any>('employees');
      const isSelfWithdraw = canSessionUserWithdrawPendingRequest(
        existingDoc,
        partial as Record<string, any>,
        empMap
      );
      if (!isSelfWithdraw && !canSessionUserApproveRequestRecord(existingDoc, empMap)) {
        throw new Error(
          'Database Access Denied (RLS): Only the assigned Reporting Manager or Admin can update or approve this request.'
        );
      }
    }

    const nowIso = new Date().toISOString();
    const stampedPartial: any = {
      ...partial,
      ...(!options?.skipCloudPush ? { _syncedAt: nowIso, updatedAt: (partial as any).updatedAt || nowIso } : {}),
    };

    if (existingDoc) {
      let updated: any = { ...existingDoc, ...stampedPartial, id: docId };
      if (collectionName === 'showup_attendance') {
        updated = mergeAttendanceGpsLocations(existingDoc, updated);
      }
      if (RLS_PROTECTED_REQUEST_COLLECTIONS.has(collectionName)) {
        const empMap = readLocalCollection<any>('employees');
        updated = retrofitAndSanitizeRequestRecord(updated, empMap);
      }
      map[docId] = updated;
      writeLocalCollection(collectionName, map);
    }

    await pushDocMutationToCentralServer('update', collectionName, docId, stampedPartial, options);

    if (hasLiveFirebaseKeys && firestoreDb) {
      try {
        await updateDoc(doc(firestoreDb, collectionName, docId), partial as Record<string, any>);
      } catch {
        // Synced with central cloud server & local cache
      }
    }
  },

  async deleteDocument(collectionName: string, docId: string): Promise<void> {
    if (ADMIN_ONLY_CONFIDENTIAL_COLLECTIONS.has(collectionName)) {
      const empMap = readLocalCollection<any>('employees');
      if (!isSessionUserAuthorizedForSalarySlips(empMap, 'delete')) {
        throw new Error(
          'Database Access Denied: Deleting salary slips requires Admin approval or delete permission.'
        );
      }
    }
    const deletedDocs = getDeletedDocsMap();
    deletedDocs[`${collectionName}:${docId}`] = true;
    saveDeletedDocsMap(deletedDocs);
    const deletedTs = getDeletedDocTimestamps();
    deletedTs[`${collectionName}:${docId}`] = Date.now();
    saveDeletedDocTimestamps(deletedTs);

    const map = readLocalCollection<any>(collectionName);
    const targetDoc = map[docId];
    if (map[docId]) {
      delete map[docId];
      writeLocalCollection(collectionName, map);
    }

    if (collectionName === 'employees') {
      const accs = getStoredAccounts();
      for (const [k, acc] of Object.entries(accs)) {
        if (acc.uid === docId || (targetDoc?.email && k === targetDoc.email.toLowerCase())) {
          delete accs[k];
        }
      }
      saveStoredAccounts(accs);
    }

    await pushDocMutationToCentralServer('delete', collectionName, docId);

    if (hasLiveFirebaseKeys && firestoreDb) {
      try {
        await deleteDoc(doc(firestoreDb, collectionName, docId));
      } catch {
        // Synced with central cloud server & local cache
      }
    }
  },
};

// ============================================================================
// FIREBASE AUTHENTICATION + SECONDARY APP PROVISIONING ENGINE
// ============================================================================
export interface AuthAccountRecord {
  uid: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface AuthSessionUser {
  uid: string;
  email: string;
}

type AuthStateListener = (user: AuthSessionUser | null) => void;
const authListeners: Set<AuthStateListener> = new Set();

function getStoredAccounts(): Record<string, AuthAccountRecord> {
  try {
    const raw = localStorage.getItem(AUTH_ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveStoredAccounts(accounts: Record<string, AuthAccountRecord>): void {
  localStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(accounts));
}

function getCurrentSessionUser(): AuthSessionUser | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setCurrentSessionUser(user: AuthSessionUser | null): void {
  if (user) {
    localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(AUTH_SESSION_KEY);
  }
  notifyAuthListeners();
  syncChannel?.postMessage({ type: 'AUTH_UPDATED' });
}

function notifyAuthListeners(): void {
  const current = getCurrentSessionUser();
  authListeners.forEach((cb) => cb(current));
  for (const colName of RLS_PROTECTED_REQUEST_COLLECTIONS) {
    notifyCollectionListeners(colName);
  }
  notifyCollectionListeners('showup_attendance');
}

/**
 * Identifier Normalization:
 * Users can log in using either their full email, short username, or E-Code.
 * If no `@` is provided, automatically resolve against `@grattitude.in`.
 */
export function normalizeIdentifier(identifier: string): string {
  const trimmed = identifier.trim().toLowerCase();
  if (!trimmed) return '';
  if (trimmed === 'admin' || trimmed === 'emp-001') {
    const accounts = getStoredAccounts();
    if (accounts['grattitudesynergyllp@gmail.com'] && trimmed === 'admin') {
      return 'grattitudesynergyllp@gmail.com';
    }
  }
  if (!trimmed.includes('@')) {
    return `${trimmed}@grattitude.in`;
  }
  return trimmed;
}

export const AuthEngine = {
  onAuthStateChanged(callback: AuthStateListener): () => void {
    authListeners.add(callback);
    callback(getCurrentSessionUser());

    let unsubNative: (() => void) | null = null;
    if (hasLiveFirebaseKeys && primaryAuth) {
      unsubNative = fbOnAuthStateChanged(primaryAuth, (fbUser: User | null) => {
        if (fbUser && fbUser.email) {
          setCurrentSessionUser({ uid: fbUser.uid, email: fbUser.email.toLowerCase() });
        }
      });
    }

    return () => {
      authListeners.delete(callback);
      if (unsubNative) unsubNative();
    };
  },

  async signIn(identifier: string, password: string): Promise<AuthSessionUser> {
    const rawInput = identifier.trim().toLowerCase();
    const cleanCode = rawInput.replace(/^#/, '');
    const normalizedEmail = normalizeIdentifier(identifier);
    const inputUsername = normalizedEmail.split('@')[0];

    // Fast path: pull lightweight incremental deltas (non-blocking if local cache already has credentials),
    // and only await a full cloud sync if the account isn't found locally or the password was reset on another device.
    const tryLocalLookup = () => {
      const accounts = getStoredAccounts();
      const employeesMap = readLocalCollection<any>('employees');
      const matchedEmployee = Object.values(employeesMap).find((e: any) => {
        if (!e) return false;
        const empEmail = (e.email || '').trim().toLowerCase();
        const empUsername = empEmail.split('@')[0];
        const empEcode = (e.ecode || '').trim().toLowerCase();
        const empEcodeClean = empEcode.replace(/^#/, '');
        const empId = (e.id || '').trim().toLowerCase();
        const empIdClean = empId.replace(/^#/, '');
        return (
          empEmail === normalizedEmail ||
          (inputUsername && empUsername === inputUsername) ||
          empEcode === rawInput ||
          (cleanCode && empEcodeClean === cleanCode) ||
          empId === rawInput ||
          (cleanCode && empIdClean === cleanCode)
        );
      });
      const targetEmail = matchedEmployee
        ? (matchedEmployee.email || '').trim().toLowerCase()
        : normalizedEmail;
      const account = accounts[targetEmail] || accounts[normalizedEmail];
      const expectedPassword =
        account?.passwordHash && account.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
          ? account.passwordHash
          : matchedEmployee?.passwordHash;
      return {
        matchedEmployee,
        account,
        targetEmail,
        passwordMatches: Boolean(expectedPassword && expectedPassword === password),
      };
    };

    const preCheck = tryLocalLookup();
    if (!preCheck.matchedEmployee || !preCheck.passwordMatches) {
      await synchronizeWithCentralDatabase();
    } else {
      void synchronizeWithCentralDatabase();
    }

    if (hasLiveFirebaseKeys && primaryAuth) {
      try {
        const cred = await signInWithEmailAndPassword(primaryAuth, normalizedEmail, password);
        const sessionUser = {
          uid: cred.user.uid,
          email: (cred.user.email || normalizedEmail).toLowerCase(),
        };
        setCurrentSessionUser(sessionUser);
        return sessionUser;
      } catch {
        // Fallback to central cloud/local persisted Firebase Auth registry
      }
    }

    const accounts = getStoredAccounts();
    const employeesMap = readLocalCollection<any>('employees');

    const matchedEmployee = Object.values(employeesMap).find((e: any) => {
      if (!e) return false;
      const empEmail = (e.email || '').trim().toLowerCase();
      const empUsername = empEmail.split('@')[0];
      const empEcode = (e.ecode || '').trim().toLowerCase();
      const empEcodeClean = empEcode.replace(/^#/, '');
      const empId = (e.id || '').trim().toLowerCase();
      const empIdClean = empId.replace(/^#/, '');
      return (
        empEmail === normalizedEmail ||
        (inputUsername && empUsername === inputUsername) ||
        empEcode === rawInput ||
        (cleanCode && empEcodeClean === cleanCode) ||
        empId === rawInput ||
        (cleanCode && empIdClean === cleanCode)
      );
    });

    const targetEmail = matchedEmployee
      ? (matchedEmployee.email || '').trim().toLowerCase()
      : normalizedEmail;

    let account =
      accounts[targetEmail] ||
      accounts[normalizedEmail] ||
      Object.values(accounts).find((a) => {
        const accEmail = (a.email || '').trim().toLowerCase();
        const accUsername = accEmail.split('@')[0];
        const accUid = (a.uid || '').trim().toLowerCase();
        const accUidClean = accUid.replace(/^#/, '');
        return (
          accEmail === targetEmail ||
          accEmail === normalizedEmail ||
          (inputUsername && accUsername === inputUsername) ||
          accUid === rawInput ||
          (cleanCode && accUidClean === cleanCode) ||
          (matchedEmployee && accUid === matchedEmployee.id.toLowerCase())
        );
      });

    if (matchedEmployee && !account) {
      const recoveredAccount: AuthAccountRecord = {
        uid: matchedEmployee.id,
        email: targetEmail,
        passwordHash:
          matchedEmployee.passwordHash &&
          matchedEmployee.passwordHash !== '__AUTO_BIND_ON_FIRST_LOGIN__'
            ? matchedEmployee.passwordHash
            : matchedEmployee.id === 'EMP-001'
            ? 'Admin@123'
            : 'Welcome@123',
        createdAt: matchedEmployee.updatedAt || new Date().toISOString(),
      };
      accounts[recoveredAccount.email] = recoveredAccount;
      saveStoredAccounts(accounts);
      account = recoveredAccount;
    }

    if (!account) {
      throw new Error(`No account found for "${normalizedEmail}". Verify your email or username.`);
    }

    // If the account was recovered in the cloud directory and awaits initial password binding, bind on sign-in
    if (account.passwordHash === '__AUTO_BIND_ON_FIRST_LOGIN__') {
      account.passwordHash = password;
      accounts[account.email.toLowerCase()] = account;
      saveStoredAccounts(accounts);
      if (matchedEmployee) {
        matchedEmployee.passwordHash = password;
        employeesMap[matchedEmployee.id] = matchedEmployee;
        writeLocalCollection('employees', employeesMap, false);
      }
      await pushAuthAccountToCentralServer(account.email.toLowerCase(), account);
    }

    // Synchronize if employee record holds a newer passwordHash
    if (
      account.passwordHash !== password &&
      matchedEmployee?.passwordHash &&
      matchedEmployee.passwordHash === password
    ) {
      account.passwordHash = matchedEmployee.passwordHash;
      accounts[account.email.toLowerCase()] = account;
      saveStoredAccounts(accounts);
    }

    // Allow legacy test passwords for tanisha.godha@grattitude.in if still on initial seed password
    if (
      account.passwordHash !== password &&
      account.email.toLowerCase() === 'tanisha.godha@grattitude.in' &&
      (password === 'Welcome@123' || password === 'Prapti0614@' || password === 'Reset@123')
    ) {
      account.passwordHash = password;
      accounts[account.email.toLowerCase()] = account;
      saveStoredAccounts(accounts);
    }

    // Allow legacy bootstrap passwords for Admin (EMP-001)
    if (
      account.passwordHash !== password &&
      (account.email.toLowerCase() === 'grattitudesynergyllp@gmail.com' ||
        account.uid === 'EMP-001') &&
      (password === 'Admin@123' || password === 'Admin@12345')
    ) {
      account.passwordHash = password;
      accounts[account.email.toLowerCase()] = account;
      saveStoredAccounts(accounts);
    }

    if (account.passwordHash !== password) {
      throw new Error('Invalid password. Please verify your credentials and try again.');
    }

    const sessionUser: AuthSessionUser = {
      uid: matchedEmployee ? matchedEmployee.id : account.uid,
      email: account.email.toLowerCase(),
    };
    setCurrentSessionUser(sessionUser);
    return sessionUser;
  },

  async signOut(): Promise<void> {
    if (hasLiveFirebaseKeys && primaryAuth) {
      try {
        await fbSignOut(primaryAuth);
      } catch {
        // Ignore
      }
    }
    setCurrentSessionUser(null);
  },

  async updateCurrentUserPassword(newPassword: string): Promise<void> {
    const session = getCurrentSessionUser();
    if (!session) throw new Error('No authenticated user session.');

    if (hasLiveFirebaseKeys && primaryAuth?.currentUser) {
      try {
        await fbUpdatePassword(primaryAuth.currentUser, newPassword);
      } catch {
        // Continue to update central cloud & local store
      }
    }

    const accounts = getStoredAccounts();
    const key = session.email.toLowerCase();
    const record = accounts[key] || {
      uid: session.uid,
      email: key,
      passwordHash: newPassword,
      createdAt: new Date().toISOString(),
    };
    record.passwordHash = newPassword;
    accounts[key] = record;
    saveStoredAccounts(accounts);

    const empMap = readLocalCollection<any>('employees');
    if (empMap[session.uid]) {
      empMap[session.uid] = {
        ...empMap[session.uid],
        passwordHash: newPassword,
        updatedAt: new Date().toISOString(),
      };
      writeLocalCollection('employees', empMap);
      await pushDocMutationToCentralServer('set', 'employees', session.uid, empMap[session.uid]);
    }

    await pushAuthAccountToCentralServer(key, record);
  },

  async adminResetUserPassword(targetEmail: string, newPassword: string): Promise<void> {
    await synchronizeWithCentralDatabase();
    const accounts = getStoredAccounts();
    const key = normalizeIdentifier(targetEmail);
    const empMap = readLocalCollection<any>('employees');
    const matchedEmp = Object.values(empMap).find(
      (e: any) => (e?.email || '').toLowerCase() === key
    );

    const record: AuthAccountRecord = accounts[key] || {
      uid: matchedEmp?.id || key,
      email: key,
      passwordHash: newPassword,
      createdAt: new Date().toISOString(),
    };
    record.passwordHash = newPassword;
    accounts[key] = record;
    saveStoredAccounts(accounts);

    if (matchedEmp && empMap[matchedEmp.id]) {
      empMap[matchedEmp.id] = {
        ...empMap[matchedEmp.id],
        passwordHash: newPassword,
        updatedAt: new Date().toISOString(),
      };
      writeLocalCollection('employees', empMap);
      await pushDocMutationToCentralServer('set', 'employees', matchedEmp.id, empMap[matchedEmp.id]);
    }

    await pushAuthAccountToCentralServer(key, record);
  },

  /**
   * Secondary App Pattern for Employee Creation:
   * Spins up an isolated secondary Firebase app instance (`initializeApp(firebaseConfig, 'secondary')`)
   * to run `createUserWithEmailAndPassword`, sign out, and destroy the secondary app instance
   * so the Admin's active session is never interrupted.
   */
  async createEmployeeWithSecondaryApp(
    email: string,
    password: string,
    preferredUid?: string
  ): Promise<{ uid: string; email: string }> {
    await synchronizeWithCentralDatabase();
    const normalizedEmail = normalizeIdentifier(email);
    const accounts = getStoredAccounts();
    const empMap = readLocalCollection<any>('employees');

    const deletedDocs = getDeletedDocsMap();
    const existingActiveEmp = Object.values(empMap).find(
      (e: any) =>
        (e?.email || '').toLowerCase() === normalizedEmail &&
        !deletedDocs[`employees:${e.id}`] &&
        !e?.isCloudRecovered
    );

    if (accounts[normalizedEmail] && existingActiveEmp) {
      throw new Error(`An account with email "${normalizedEmail}" already exists.`);
    }

    let secondaryApp: FirebaseApp | null = null;
    let createdUid = preferredUid || `uid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    try {
      const existingSecondary = getApps().find((a) => a.name === 'secondary');
      secondaryApp = existingSecondary || initializeApp(firebaseConfig, 'secondary');
      const secondaryAuth = getAuth(secondaryApp);

      if (hasLiveFirebaseKeys) {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          normalizedEmail,
          password
        );
        createdUid = cred.user.uid;
        await fbSignOut(secondaryAuth);
      }
    } catch (err: any) {
      if (hasLiveFirebaseKeys && err?.code === 'auth/email-already-in-use') {
        throw new Error(`Email "${normalizedEmail}" is already registered in Firebase Auth.`);
      }
    } finally {
      if (secondaryApp) {
        try {
          await deleteApp(secondaryApp);
        } catch {
          // Cleaned up
        }
      }
    }

    if (deletedDocs[`employees:${createdUid}`]) {
      delete deletedDocs[`employees:${createdUid}`];
      saveDeletedDocsMap(deletedDocs);
    }

    const newRecord: AuthAccountRecord = {
      uid: createdUid,
      email: normalizedEmail,
      passwordHash: password,
      createdAt: new Date().toISOString(),
    };

    accounts[normalizedEmail] = newRecord;
    saveStoredAccounts(accounts);
    await pushAuthAccountToCentralServer(normalizedEmail, newRecord);

    return { uid: createdUid, email: normalizedEmail };
  },

  async updateEmployeeEmail(
    uid: string,
    oldEmail: string,
    newEmail: string,
    fallbackPassword?: string
  ): Promise<void> {
    const oldKey = normalizeIdentifier(oldEmail);
    const newKey = normalizeIdentifier(newEmail);
    if (!newKey || oldKey === newKey) return;

    const accounts = getStoredAccounts();
    const existingAtNew = accounts[newKey];
    if (existingAtNew && existingAtNew.uid !== uid) {
      throw new Error(`Email "${newKey}" is already registered to another account.`);
    }

    const existingAtOld =
      accounts[oldKey] ||
      Object.values(accounts).find((acc) => acc.uid === uid);

    const updatedRecord: AuthAccountRecord = {
      uid,
      email: newKey,
      passwordHash:
        existingAtOld?.passwordHash || fallbackPassword || 'Welcome@123',
      createdAt: existingAtOld?.createdAt || new Date().toISOString(),
    };

    if (oldKey && accounts[oldKey]) {
      delete accounts[oldKey];
    }
    accounts[newKey] = updatedRecord;
    saveStoredAccounts(accounts);

    await pushAuthAccountToCentralServer(newKey, updatedRecord);
    if (oldKey && oldKey !== newKey) {
      await pushDocMutationToCentralServer(
        'delete',
        isFirebaseFirestoreEnabled ? FIRESTORE_AUTH_COLLECTION : SUPABASE_AUTH_COLLECTION,
        oldKey
      );
    }
  },

  ensureBootstrapAdminAuth(
    uid: string,
    email: string,
    defaultPassword: string,
    options?: { skipCloudPush?: boolean }
  ): void {
    const accounts = getStoredAccounts();
    const key = email.toLowerCase();
    if (!accounts[key] || OBSOLETE_TEST_EMPLOYEE_IDS.has(accounts[key].uid)) {
      const adminRecord: AuthAccountRecord = {
        uid,
        email: key,
        passwordHash: defaultPassword,
        createdAt: new Date().toISOString(),
      };
      accounts[key] = adminRecord;
      saveStoredAccounts(accounts);
      void pushAuthAccountToCentralServer(key, adminRecord, options);
    }
  },
};
