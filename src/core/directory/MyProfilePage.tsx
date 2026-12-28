import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  User,
  Briefcase,
  Landmark,
  FileText,
  PhoneCall,
  Save,
  Lock,
  ShieldCheck,
  CheckCircle2,
  Circle,
  Upload,
  Eye,
  Download,
  Trash2,
  ArrowRight,
  ClipboardCheck,
} from 'lucide-react';
import {
  Card,
  Button,
  Badge,
  Tabs,
  Table,
  Modal,
  EmptyState,
  useToast,
} from '../components/DesignSystem';
import {
  AuthEngine,
  FirestoreEngine,
  normalizeIdentifier,
} from '../firebase/firebaseConfig';
import { PermissionsService } from '../services/permissionsService';
import { AuditService } from '../services/auditService';
import { STANDARD_DEPARTMENTS } from '../seedData';
import type {
  Employee,
  CompensationLockConfig,
  ShowupDocument,
  DocumentCategory,
} from '../types';

type ProfileTabId =
  | 'personal'
  | 'employment'
  | 'bank-statutory'
  | 'documents'
  | 'emergency';

const ALLOWED_DOC_EXTENSIONS = [
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
];
const MAX_DOC_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file contents.'));
    reader.readAsDataURL(file);
  });
}

export const MyProfilePage: React.FC<{
  currentEmployee: Employee;
}> = ({ currentEmployee }) => {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<ProfileTabId>('personal');

  const [allEmployees, setAllEmployees] = useState<Employee[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>(currentEmployee.id);
  const [lockConfig, setLockConfig] = useState<CompensationLockConfig | null>(null);
  const [documents, setDocuments] = useState<ShowupDocument[]>([]);

  // Form states for selected employee (all profile details editable)
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [ecode, setEcode] = useState('');
  const [designation, setDesignation] = useState('');
  const [reportingManagerId, setReportingManagerId] = useState('');
  const [dateOfJoining, setDateOfJoining] = useState('');
  const [probationPeriodMonths, setProbationPeriodMonths] = useState<number>(3);
  const [noticePeriodDays, setNoticePeriodDays] = useState<number>(30);
  const [department, setDepartment] = useState('');
  const [phone, setPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [workLocation, setWorkLocation] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [uanNumber, setUanNumber] = useState('');
  const [passportNumber, setPassportNumber] = useState('');

  const [isFormDirty, setIsFormDirty] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [highlightedFieldId, setHighlightedFieldId] = useState<string | null>(null);
  const hydratedRef = useRef<string>('');

  // Document Upload Modal state
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<DocumentCategory>(
    'Education Certificates'
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docFileError, setDocFileError] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<ShowupDocument | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  useEffect(() => {
    const unsubEmp = FirestoreEngine.subscribeCollection<Employee>(
      'employees',
      (items) => {
        setAllEmployees(items);
      }
    );
    const unsubLock = FirestoreEngine.subscribeCollection<CompensationLockConfig>(
      'showup_compensation_lock',
      (items) => {
        const found = items.find((i) => i.id === 'global_lock');
        if (found) setLockConfig(found);
      }
    );
    const unsubDocs = FirestoreEngine.subscribeCollection<ShowupDocument>(
      'showup_documents',
      (items) => {
        setDocuments(items);
      }
    );
    return () => {
      unsubEmp();
      unsubLock();
      unsubDocs();
    };
  }, []);

  const targetEmployee =
    allEmployees.find((e) => e.id === selectedEmpId) || currentEmployee;

  // Hydrate form fields ONLY when switching employees or when a newer DB snapshot arrives while NOT mid-edit.
  // This prevents background Supabase Realtime syncs from wiping out in-progress user edits!
  const hydrateFromEmployee = (emp: Employee) => {
    setFullName(emp.name || '');
    setEmail(emp.email || '');
    setEcode(emp.ecode || '');
    setDesignation(emp.designation || '');
    setReportingManagerId(emp.reportingManagerId || '');
    setDateOfJoining(emp.dateOfJoining || '');
    setProbationPeriodMonths(emp.employment?.probationPeriodMonths ?? 3);
    setNoticePeriodDays(emp.employment?.noticePeriodDays ?? 30);
    setDepartment(emp.department || '');
    setPhone(emp.personal?.phone || '');
    setDateOfBirth(emp.personal?.dateOfBirth || '');
    setAddress(emp.personal?.address || '');
    setEmergencyName(emp.personal?.emergencyContactName || '');
    setEmergencyPhone(emp.personal?.emergencyContactPhone || '');
    setWorkLocation(emp.employment?.workLocation || '');
    setAccountNumber(emp.bank?.accountNumber || '');
    setBankName(emp.bank?.bankName || '');
    setIfscCode(emp.bank?.ifscCode || '');
    setBranchName(emp.bank?.branchName || '');
    setPanNumber(emp.legalIdentity?.panNumber || '');
    setAadhaarNumber(emp.legalIdentity?.aadhaarNumber || '');
    setUanNumber(emp.legalIdentity?.uanNumber || '');
    setPassportNumber(emp.legalIdentity?.passportNumber || '');
  };

  useEffect(() => {
    const nextKey = `${targetEmployee.id}|${targetEmployee.updatedAt || ''}`;
    const switchedEmployee =
      hydratedRef.current.split('|')[0] !== targetEmployee.id;

    if (switchedEmployee) {
      hydrateFromEmployee(targetEmployee);
      setIsFormDirty(false);
      hydratedRef.current = nextKey;
    } else if (!isFormDirty && hydratedRef.current !== nextKey) {
      hydrateFromEmployee(targetEmployee);
      hydratedRef.current = nextKey;
    }
  }, [targetEmployee, isFormDirty]);

  // Exact 12 existing required profile attributes — evaluated STRICTLY against the SAVED database record
  // so items are only marked complete after being validated and saved to Supabase.
  const profileChecklistItems = useMemo(
    () => [
      {
        id: 'name',
        label: 'Full Legal Name',
        sectionLabel: 'Personal Information',
        tab: 'personal' as ProfileTabId,
        fieldId: 'profile-field-name',
        completed: Boolean(targetEmployee.name?.trim()),
      },
      {
        id: 'email',
        label: 'Official Corporate Email',
        sectionLabel: 'Personal Information',
        tab: 'personal' as ProfileTabId,
        fieldId: 'profile-field-email',
        completed: Boolean(targetEmployee.email?.trim()),
      },
      {
        id: 'designation',
        label: 'Designation',
        sectionLabel: 'Employment Details',
        tab: 'employment' as ProfileTabId,
        fieldId: 'profile-field-designation',
        completed: Boolean(targetEmployee.designation?.trim()),
      },
      {
        id: 'phone',
        label: 'Primary Mobile Number',
        sectionLabel: 'Personal Information',
        tab: 'personal' as ProfileTabId,
        fieldId: 'profile-field-phone',
        completed: Boolean(targetEmployee.personal?.phone?.trim()),
      },
      {
        id: 'address',
        label: 'Residential Address',
        sectionLabel: 'Personal Information',
        tab: 'personal' as ProfileTabId,
        fieldId: 'profile-field-address',
        completed: Boolean(targetEmployee.personal?.address?.trim()),
      },
      {
        id: 'emergencyName',
        label: 'Emergency Contact Name',
        sectionLabel: 'Emergency Contacts',
        tab: 'emergency' as ProfileTabId,
        fieldId: 'profile-field-emergency-name',
        completed: Boolean(targetEmployee.personal?.emergencyContactName?.trim()),
      },
      {
        id: 'emergencyPhone',
        label: 'Emergency Contact Phone',
        sectionLabel: 'Emergency Contacts',
        tab: 'emergency' as ProfileTabId,
        fieldId: 'profile-field-emergency-phone',
        completed: Boolean(targetEmployee.personal?.emergencyContactPhone?.trim()),
      },
      {
        id: 'workLocation',
        label: 'Primary Work Location',
        sectionLabel: 'Employment Details',
        tab: 'employment' as ProfileTabId,
        fieldId: 'profile-field-work-location',
        completed: Boolean(targetEmployee.employment?.workLocation?.trim()),
      },
      {
        id: 'accountNumber',
        label: 'Bank Account Number',
        sectionLabel: 'Bank & Statutory',
        tab: 'bank-statutory' as ProfileTabId,
        fieldId: 'profile-field-account-number',
        completed: Boolean(targetEmployee.bank?.accountNumber?.trim()),
      },
      {
        id: 'ifscCode',
        label: 'IFSC Code',
        sectionLabel: 'Bank & Statutory',
        tab: 'bank-statutory' as ProfileTabId,
        fieldId: 'profile-field-ifsc',
        completed: Boolean(targetEmployee.bank?.ifscCode?.trim()),
      },
      {
        id: 'panNumber',
        label: 'PAN Number',
        sectionLabel: 'Bank & Statutory',
        tab: 'bank-statutory' as ProfileTabId,
        fieldId: 'profile-field-pan',
        completed: Boolean(targetEmployee.legalIdentity?.panNumber?.trim()),
      },
      {
        id: 'aadhaarNumber',
        label: 'Aadhaar Number',
        sectionLabel: 'Bank & Statutory',
        tab: 'bank-statutory' as ProfileTabId,
        fieldId: 'profile-field-aadhaar',
        completed: Boolean(targetEmployee.legalIdentity?.aadhaarNumber?.trim()),
      },
    ],
    [targetEmployee]
  );

  const completedCount = profileChecklistItems.filter((i) => i.completed).length;
  const totalChecklistCount = profileChecklistItems.length; // 12
  const completenessPct = Math.round((completedCount / totalChecklistCount) * 100);
  const isProfileFullyComplete = completedCount === totalChecklistCount;

  const isAdmin = PermissionsService.isAdmin(currentEmployee);
  const currentNormId = PermissionsService.normalizeEmpId(currentEmployee.id);
  const targetNormId = PermissionsService.normalizeEmpId(targetEmployee.id);
  const targetNormEcode = PermissionsService.normalizeEmpId(targetEmployee.ecode);
  const isViewingOwnProfile =
    currentEmployee.id === targetEmployee.id ||
    (currentNormId !== '' &&
      (currentNormId === targetNormId || currentNormId === targetNormEcode));

  const canViewStatutory = PermissionsService.canViewBankAndStatutory(
    currentEmployee,
    targetEmployee
  );
  const isLockedByCompensationPolicy =
    PermissionsService.isCompensationLockedForViewer(
      currentEmployee,
      targetEmployee.id,
      lockConfig
    );
  // Employees must always be able to view & update their OWN Bank & Statutory details
  // (Bank Account, IFSC, PAN, Aadhaar are 4 of the 12 required profile completion attributes).
  // Compensation lock still restricts CTC/Salary/Payslips in Show Up.
  const isStatutoryBlocked =
    isLockedByCompensationPolicy && !isViewingOwnProfile && !isAdmin;
  const canEditProfile =
    isViewingOwnProfile ||
    isAdmin ||
    Boolean(currentEmployee.isAccountsStaff);

  const navigateToChecklistItem = (tab: ProfileTabId, fieldId: string) => {
    setActiveTab(tab);
    setHighlightedFieldId(fieldId);
    setTimeout(() => {
      const el = document.getElementById(fieldId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if ('focus' in el && typeof (el as HTMLInputElement).focus === 'function') {
          (el as HTMLInputElement).focus();
        }
      }
    }, 80);
    setTimeout(() => {
      setHighlightedFieldId((prev) => (prev === fieldId ? null : prev));
    }, 2600);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditProfile || savingProfile) return;

    const cleanName = fullName.trim();
    const cleanEmail = normalizeIdentifier(email.trim() || targetEmployee.email);
    const cleanEcode = ecode.trim().toUpperCase() || targetEmployee.ecode;
    const cleanDesignation = designation.trim();
    const cleanDept = department.trim() || targetEmployee.department;

    if (!cleanName) {
      showToast('error', 'Name Required', 'Please enter a valid Full Legal Name.');
      return;
    }
    if (!cleanEmail) {
      showToast('error', 'Email Required', 'Please enter a valid Official Corporate Email.');
      return;
    }
    if (!cleanDept) {
      showToast('error', 'Department Required', 'Please select a valid department.');
      return;
    }

    // Duplicate checks for ecode and email against other employees
    if (
      allEmployees.some(
        (emp) =>
          emp.id !== targetEmployee.id &&
          emp.ecode.trim().toUpperCase() === cleanEcode
      )
    ) {
      showToast(
        'error',
        'Duplicate Employee Code',
        `Employee Code "${cleanEcode}" is already assigned to another employee.`
      );
      return;
    }
    if (
      allEmployees.some(
        (emp) =>
          emp.id !== targetEmployee.id &&
          normalizeIdentifier(emp.email) === cleanEmail
      )
    ) {
      showToast(
        'error',
        'Duplicate Email',
        `Email "${cleanEmail}" is already assigned to another employee.`
      );
      return;
    }

    // Circular reporting guard if Reporting Manager changed
    if (reportingManagerId) {
      const circular = PermissionsService.checkCircularReporting(
        targetEmployee.id,
        reportingManagerId,
        allEmployees
      );
      if (circular.isCircular) {
        showToast(
          'error',
          'Circular Reporting Detected',
          `Cannot assign this reporting manager: ${circular.chain.join(' → ')}`
        );
        return;
      }
    }

    // Validate only the active tab's contact field so an unrelated field on another tab
    // can never block saving Emergency Contacts or Primary Work Location.
    const cleanPhone = phone.trim();
    const cleanEmergPhone = emergencyPhone.trim();
    if (
      activeTab === 'personal' &&
      cleanPhone &&
      cleanPhone.replace(/\D/g, '').length < 7
    ) {
      showToast(
        'error',
        'Invalid Mobile Number',
        'Please enter a valid Primary Mobile Number (at least 7 digits).'
      );
      return;
    }
    if (
      activeTab === 'emergency' &&
      cleanEmergPhone &&
      cleanEmergPhone.replace(/\D/g, '').length < 7
    ) {
      showToast(
        'error',
        'Invalid Emergency Contact Phone',
        'Please enter a valid Emergency Contact Phone Number (at least 7 digits).'
      );
      return;
    }

    setSavingProfile(true);
    try {
      // Sync login credentials if email changed
      if (normalizeIdentifier(targetEmployee.email) !== cleanEmail) {
        await AuthEngine.updateEmployeeEmail(
          targetEmployee.id,
          targetEmployee.email,
          cleanEmail,
          targetEmployee.passwordHash
        );
      }

      const nowIso = new Date().toISOString();
      const updated: Employee = {
        ...targetEmployee,
        name: cleanName,
        email: cleanEmail,
        ecode: cleanEcode,
        designation: cleanDesignation || targetEmployee.designation,
        reportingManagerId,
        dateOfJoining: dateOfJoining.trim() || targetEmployee.dateOfJoining,
        department: cleanDept,
        personal: {
          ...targetEmployee.personal,
          phone: cleanPhone,
          dateOfBirth: dateOfBirth.trim() || undefined,
          address: address.trim(),
          emergencyContactName: emergencyName.trim(),
          emergencyContactPhone: cleanEmergPhone,
        },
        employment: {
          ...targetEmployee.employment,
          probationPeriodMonths: Math.max(0, Number(probationPeriodMonths) || 0),
          noticePeriodDays: Math.max(0, Number(noticePeriodDays) || 0),
          workLocation: workLocation.trim(),
        },
        bank: canViewStatutory && !isStatutoryBlocked
          ? {
              accountNumber: accountNumber.trim(),
              bankName: bankName.trim(),
              ifscCode: ifscCode.trim().toUpperCase(),
              branchName: branchName.trim(),
            }
          : targetEmployee.bank,
        legalIdentity: canViewStatutory && !isStatutoryBlocked
          ? {
              panNumber: panNumber.trim().toUpperCase(),
              aadhaarNumber: aadhaarNumber.trim(),
              uanNumber: uanNumber.trim(),
              passportNumber: passportNumber.trim().toUpperCase(),
            }
          : targetEmployee.legalIdentity,
        updatedAt: nowIso,
      };

      await FirestoreEngine.setDocument('employees', targetEmployee.id, updated);
      hydratedRef.current = `${updated.id}|${nowIso}`;
      setIsFormDirty(false);

      const savedChecks = [
        Boolean(updated.name?.trim()),
        Boolean(updated.email?.trim()),
        Boolean(updated.designation?.trim()),
        Boolean(updated.personal?.phone?.trim()),
        Boolean(updated.personal?.address?.trim()),
        Boolean(updated.personal?.emergencyContactName?.trim()),
        Boolean(updated.personal?.emergencyContactPhone?.trim()),
        Boolean(updated.employment?.workLocation?.trim()),
        Boolean(updated.bank?.accountNumber?.trim()),
        Boolean(updated.bank?.ifscCode?.trim()),
        Boolean(updated.legalIdentity?.panNumber?.trim()),
        Boolean(updated.legalIdentity?.aadhaarNumber?.trim()),
      ];
      const nextPct = Math.round(
        (savedChecks.filter(Boolean).length / savedChecks.length) * 100
      );

      await AuditService.log({
        action: 'PROFILE_UPDATED',
        actor: currentEmployee,
        targetId: targetEmployee.id,
        targetType: 'Employee',
        details: `Updated profile details for ${targetEmployee.name} (${targetEmployee.ecode}), Dept: ${cleanDept}. Completeness: ${nextPct}%.`,
      });
      showToast(
        'success',
        'Profile Saved',
        `Profile records for ${targetEmployee.name} have been saved and synced (${savedChecks.filter(Boolean).length}/12 completed).`
      );
    } catch (err: any) {
      showToast(
        'error',
        'Save Failed',
        err?.message || 'Could not save profile changes. Please try again.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  // Employee Documents (strictly linked to targetEmployee or ALL_EMPLOYEES)
  const empDocuments = documents.filter((d) => {
    if (d.employeeId === 'ALL_EMPLOYEES') return true;
    const docNorm = PermissionsService.normalizeEmpId(d.employeeId);
    return (
      docNorm !== '' &&
      (docNorm === targetNormId ||
        (targetNormEcode !== '' && docNorm === targetNormEcode))
    );
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setDocFileError('');
    const file = e.target.files?.[0] || null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_DOC_EXTENSIONS.includes(ext)) {
      setDocFileError(
        `Unsupported file format (.${ext}). Allowed: ${ALLOWED_DOC_EXTENSIONS.join(', ')}.`
      );
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_DOC_SIZE_BYTES) {
      setDocFileError('File exceeds the 5 MB upload limit.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    if (!docTitle.trim()) {
      setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleUploadProfileDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditProfile) return;
    if (!docTitle.trim()) {
      setDocFileError('Please enter a document name/title.');
      return;
    }
    if (!selectedFile) {
      setDocFileError('Please select a file from your device.');
      return;
    }

    setUploadingDoc(true);
    setDocFileError('');
    try {
      const fileDataUrl = await readFileAsDataUrl(selectedFile);
      const nowIso = new Date().toISOString();
      const docId = `doc_${Date.now()}`;
      const newDoc: ShowupDocument = {
        id: docId,
        employeeId: targetEmployee.id,
        employeeName: `${targetEmployee.name} (${targetEmployee.ecode})`,
        category: docCategory,
        title: docTitle.trim(),
        fileName: selectedFile.name,
        fileType: selectedFile.type || 'application/octet-stream',
        fileSizeKb: Math.max(1, Math.round(selectedFile.size / 1024)),
        fileDataUrl,
        uploadedAt: nowIso,
        status: isAdmin ? 'Verified' : 'Pending Verification',
      };

      await FirestoreEngine.setDocument('showup_documents', docId, newDoc);
      await AuditService.log({
        action: 'PROFILE_DOCUMENT_UPLOADED',
        actor: currentEmployee,
        targetId: docId,
        targetType: 'ShowupDocument',
        details: `Uploaded "${newDoc.title}" (${newDoc.category}, ${newDoc.fileName}) to ${targetEmployee.name}'s profile.`,
      });

      showToast(
        'success',
        'Document Uploaded',
        `"${newDoc.title}" has been saved to ${targetEmployee.name}'s profile and synced.`
      );
      setUploadModalOpen(false);
      setDocTitle('');
      setDocCategory('Education Certificates');
      setSelectedFile(null);
    } catch (err: any) {
      setDocFileError(err?.message || 'Failed to upload document.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDownloadProfileDoc = (d: ShowupDocument) => {
    if (!d.fileDataUrl) {
      showToast(
        'warning',
        'File Preview Unavailable',
        'This document does not have an attached file available for download.'
      );
      return;
    }
    const a = document.createElement('a');
    a.href = d.fileDataUrl;
    a.download = d.fileName || `${d.title}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const canDeleteDocument = (d: ShowupDocument): boolean => {
    if (isAdmin) return true;
    if (d.employeeId === 'ALL_EMPLOYEES') return false;
    if (d.category === 'Leave Calculation Summary') return false;
    return isViewingOwnProfile;
  };

  const handleDeleteProfileDoc = async (d: ShowupDocument) => {
    if (!canDeleteDocument(d)) return;
    if (
      !window.confirm(
        `Delete "${d.title}" (${d.fileName}) permanently from ${targetEmployee.name}'s documents?`
      )
    ) {
      return;
    }
    setDeletingDocId(d.id);
    try {
      await FirestoreEngine.deleteDocument('showup_documents', d.id);
      await AuditService.log({
        action: 'PROFILE_DOCUMENT_DELETED',
        actor: currentEmployee,
        targetId: d.id,
        targetType: 'ShowupDocument',
        details: `Deleted document "${d.title}" (${d.fileName}) from ${targetEmployee.name}'s profile.`,
      });
      showToast('success', 'Document Deleted', `"${d.title}" has been removed.`);
    } catch (err: any) {
      showToast(
        'error',
        'Delete Failed',
        err?.message || 'Could not delete document.'
      );
    } finally {
      setDeletingDocId(null);
    }
  };

  const managerRecord = PermissionsService.getReportingManager(
    targetEmployee,
    allEmployees
  );
  const directReports = PermissionsService.getDirectReports(
    currentEmployee,
    allEmployees
  );

  // Strict RBAC for Inspect Directory Profile switcher
  const inspectableEmployees = (() => {
    if (
      PermissionsService.isAdminOrCEO(currentEmployee) ||
      Boolean(currentEmployee.isAccountsStaff) ||
      PermissionsService.isAccountsProfile(currentEmployee)
    ) {
      return allEmployees;
    }
    if (directReports.length > 0) {
      const selfRecord =
        allEmployees.find((e) => e.id === currentEmployee.id) || currentEmployee;
      return [selfRecord, ...directReports];
    }
    return [currentEmployee];
  })();

  useEffect(() => {
    if (
      inspectableEmployees.length > 0 &&
      !inspectableEmployees.some((e) => e.id === selectedEmpId)
    ) {
      setSelectedEmpId(currentEmployee.id);
    }
  }, [inspectableEmployees, selectedEmpId, currentEmployee.id]);

  const highlightClass = (fieldId: string) =>
    highlightedFieldId === fieldId
      ? 'ring-2 ring-sky-500 border-sky-500 bg-sky-50/40 transition-all'
      : '';

  return (
    <div className="space-y-5">
      {/* Top Banner & Completeness Meter */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-xl bg-neutral-900 text-white font-extrabold text-lg flex items-center justify-center">
              {targetEmployee.name
                .split(' ')
                .map((n) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-neutral-900">
                  {targetEmployee.name}
                </h2>
                <Badge variant="neutral" className="font-mono">
                  {targetEmployee.ecode}
                </Badge>
                <Badge variant="info">
                  Level {targetEmployee.level} • {PermissionsService.getEffectiveRole(targetEmployee)}
                </Badge>
                <Badge
                  variant={
                    targetEmployee.status === 'Active' ? 'success' : 'warning'
                  }
                >
                  {targetEmployee.status}
                </Badge>
              </div>
              <p className="text-xs text-neutral-600 mt-1">
                {targetEmployee.designation} • {targetEmployee.department}
              </p>
              <p className="text-xs font-mono text-neutral-500 mt-0.5">
                {targetEmployee.email}
              </p>
              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-[11px] text-sky-900">
                <span className="font-semibold text-sky-700">
                  Reporting Manager:
                </span>
                {managerRecord ? (
                  <span className="font-bold">
                    {managerRecord.name} ({managerRecord.ecode})
                    {managerRecord.designation
                      ? ` • ${managerRecord.designation}`
                      : ''}
                  </span>
                ) : (
                  <span className="text-neutral-600 font-medium">
                    Executive Root (None)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* Employee Switcher scoped to Admin / Accounts / Manager's Direct Reports */}
            {inspectableEmployees.length > 1 && (
              <div>
                <label className="block text-[10px] font-bold uppercase text-neutral-500 mb-1">
                  {PermissionsService.isAdminOrCEO(currentEmployee)
                    ? 'Inspect Directory Profile'
                    : 'View My Profile / Direct Reports'}
                </label>
                <select
                  value={selectedEmpId}
                  onChange={(e) => setSelectedEmpId(e.target.value)}
                  className="px-3 py-1.5 text-xs font-bold border border-neutral-300 rounded-lg bg-neutral-50"
                >
                  {inspectableEmployees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.ecode} — {e.name} (
                      {e.id === currentEmployee.id ? 'You' : PermissionsService.getEffectiveRole(e)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Profile Completeness Indicator */}
            <div className="w-52 p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-neutral-700">Profile Completeness</span>
                <span
                  className={
                    isProfileFullyComplete ? 'text-emerald-700' : 'text-sky-700'
                  }
                >
                  {completenessPct}%
                </span>
              </div>
              <div className="w-full h-2 bg-neutral-200 rounded-sm overflow-hidden mt-1.5">
                <div
                  className={`h-full transition-all ${
                    isProfileFullyComplete ? 'bg-emerald-600' : 'bg-sky-600'
                  }`}
                  style={{ width: `${completenessPct}%` }}
                />
              </div>
              <div className="text-[10px] text-neutral-500 mt-1">
                {completedCount} of {totalChecklistCount} attributes verified
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* TEMPORARY 12-ATTRIBUTE PROFILE COMPLETION CHECKLIST
          Automatically disappears once all 12 saved attributes are completed */}
      {!isProfileFullyComplete && (
        <Card
          title={
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-sky-600" />
              <span>Profile Completion Checklist</span>
              <Badge variant="warning">
                {completedCount}/{totalChecklistCount} Completed ({completenessPct}%)
              </Badge>
            </div>
          }
          subtitle="Complete and save all 12 required profile attributes below. Click any pending item to jump directly to its section — this checklist will automatically disappear once your profile reaches 12/12."
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {profileChecklistItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateToChecklistItem(item.tab, item.fieldId)}
                className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                  item.completed
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50/60 border-amber-200 text-amber-950 hover:bg-amber-100/70 hover:border-amber-300'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  {item.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Circle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-bold truncate ${
                        item.completed ? 'line-through opacity-80' : ''
                      }`}
                    >
                      {item.label}
                    </div>
                    <div className="text-[10px] text-neutral-500 truncate">
                      {item.sectionLabel} •{' '}
                      {item.completed ? 'Saved' : 'Pending'}
                    </div>
                  </div>
                </div>
                {!item.completed && (
                  <ArrowRight className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                )}
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* 5-Tab Profile Navigation */}
      <Tabs
        tabs={[
          {
            id: 'personal',
            label: 'Personal Information',
            icon: <User className="w-3.5 h-3.5" />,
          },
          {
            id: 'employment',
            label: 'Employment Details',
            icon: <Briefcase className="w-3.5 h-3.5" />,
          },
          {
            id: 'bank-statutory',
            label: 'Bank & Statutory Tax Identifiers',
            icon: <Landmark className="w-3.5 h-3.5" />,
          },
          {
            id: 'documents',
            label: 'Documents',
            icon: <FileText className="w-3.5 h-3.5" />,
            badge: empDocuments.length,
          },
          {
            id: 'emergency',
            label: 'Emergency Contacts',
            icon: <PhoneCall className="w-3.5 h-3.5" />,
          },
        ]}
        activeTab={activeTab}
        onChange={(id) => setActiveTab(id as ProfileTabId)}
      />

      <form onSubmit={handleSaveProfile}>
        {activeTab === 'personal' && (
          <Card
            title="Personal Information"
            subtitle="Contact details and residential address on file with People Operations."
            action={
              canEditProfile && (
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={savingProfile}
                  icon={<Save className="w-4 h-4" />}
                >
                  {savingProfile ? 'Saving...' : 'Save Changes'}
                </Button>
              )
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Full Legal Name
                </label>
                <input
                  id="profile-field-name"
                  type="text"
                  disabled={!canEditProfile}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="Full legal name"
                  className={`w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-name'
                  )}`}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Official Corporate Email
                </label>
                <input
                  id="profile-field-email"
                  type="email"
                  disabled={!canEditProfile}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="name@grattitude.in"
                  className={`w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-email'
                  )}`}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Primary Mobile Number
                </label>
                <input
                  id="profile-field-phone"
                  type="text"
                  disabled={!canEditProfile}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="+91 98450 00000"
                  className={`w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-phone'
                  )}`}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Date of Birth (Synced with Employee Events Calendar)
                </label>
                <input
                  type="date"
                  disabled={!canEditProfile}
                  value={dateOfBirth}
                  onChange={(e) => {
                    setDateOfBirth(e.target.value);
                    setIsFormDirty(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg disabled:bg-neutral-100"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Assigned Reporting Manager
                </label>
                <input
                  type="text"
                  disabled
                  value={
                    managerRecord
                      ? `${managerRecord.name} (${managerRecord.ecode}) — ${managerRecord.designation} • ${managerRecord.email}`
                      : 'Executive Root (None)'
                  }
                  className="w-full px-3 py-2 text-xs font-medium border border-sky-200 rounded-lg bg-sky-50/70 text-sky-950"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Residential Address
                </label>
                <input
                  id="profile-field-address"
                  type="text"
                  disabled={!canEditProfile}
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="Full street address, city, state, PIN"
                  className={`w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-address'
                  )}`}
                />
              </div>
            </div>
          </Card>
        )}

        {activeTab === 'employment' && (
          <Card
            title="Employment & Organizational Placement"
            subtitle="Official role, department, work location, and probation/notice terms."
            action={
              canEditProfile && (
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={savingProfile}
                  icon={<Save className="w-4 h-4" />}
                >
                  {savingProfile ? 'Saving...' : 'Save Changes'}
                </Button>
              )
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Employee Code
                </label>
                <input
                  type="text"
                  disabled={!canEditProfile}
                  value={ecode}
                  onChange={(e) => {
                    setEcode(e.target.value);
                    setIsFormDirty(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono font-semibold border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Designation
                </label>
                <input
                  id="profile-field-designation"
                  type="text"
                  disabled={!canEditProfile}
                  value={designation}
                  onChange={(e) => {
                    setDesignation(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="e.g. Senior Analyst"
                  className={`w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-designation'
                  )}`}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Reporting Manager
                </label>
                <select
                  disabled={!canEditProfile}
                  value={reportingManagerId}
                  onChange={(e) => {
                    setReportingManagerId(e.target.value);
                    setIsFormDirty(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-medium border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100"
                >
                  <option value="">-- Executive Root (None) --</option>
                  {allEmployees
                    .filter((emp) => emp.id !== targetEmployee.id)
                    .map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.ecode})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Date of Joining (DOJ)
                </label>
                <input
                  type="date"
                  disabled={!canEditProfile}
                  value={dateOfJoining}
                  onChange={(e) => {
                    setDateOfJoining(e.target.value);
                    setIsFormDirty(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Probation Period (Months)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditProfile}
                  value={probationPeriodMonths}
                  onChange={(e) => {
                    setProbationPeriodMonths(Number(e.target.value));
                    setIsFormDirty(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Notice Period (Days)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditProfile}
                  value={noticePeriodDays}
                  onChange={(e) => {
                    setNoticePeriodDays(Number(e.target.value));
                    setIsFormDirty(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100"
                />
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Department
                </label>
                <select
                  id="profile-field-department"
                  disabled={!canEditProfile}
                  value={STANDARD_DEPARTMENTS.includes(department as any) ? department : ''}
                  onChange={(e) => {
                    setDepartment(e.target.value);
                    setIsFormDirty(true);
                  }}
                  className={`w-full px-3 py-2 text-xs font-medium border border-neutral-300 rounded-lg bg-white disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-department'
                  )}`}
                >
                  {!STANDARD_DEPARTMENTS.includes(department as any) && (
                    <option value="" disabled>
                      Select Department
                    </option>
                  )}
                  {STANDARD_DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-neutral-500 mt-1">
                  Select your department and save. Updates sync across all modules.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Primary Work Location
                </label>
                <input
                  id="profile-field-work-location"
                  type="text"
                  disabled={!canEditProfile}
                  value={workLocation}
                  onChange={(e) => {
                    setWorkLocation(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="e.g. Pune HQ, Hybrid, Remote"
                  className={`w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-work-location'
                  )}`}
                />
              </div>
            </div>
          </Card>
        )}

        {activeTab === 'bank-statutory' && (
          <Card
            title="Bank & Statutory Tax Identifiers (Strict RBAC)"
            subtitle="PAN, Aadhaar, UAN, Bank Account, and IFSC. Viewable and editable ONLY by the employee themselves, Admin, or designated Accounts staff."
            action={
              canViewStatutory &&
              !isStatutoryBlocked && (
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={savingProfile}
                  icon={<Save className="w-4 h-4" />}
                >
                  {savingProfile ? 'Saving...' : 'Save Statutory Records'}
                </Button>
              )
            }
          >
            {!canViewStatutory ? (
              <div className="p-6 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3">
                <Lock className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-bold text-rose-900">
                    Strict RBAC Confidentiality Barrier
                  </h4>
                  <p className="text-xs text-rose-700 mt-1">
                    Bank accounts and statutory tax identifiers (PAN, Aadhaar,
                    UAN) for <strong>{targetEmployee.name}</strong> are
                    restricted. Only the employee themselves, Corporate Admin,
                    or designated Finance &amp; Accounts staff may view or edit
                    these records.
                  </p>
                </div>
              </div>
            ) : isStatutoryBlocked ? (
              <div className="p-6 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
                <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-bold text-amber-900">
                    Compensation &amp; Banking Lock Active
                  </h4>
                  <p className="text-xs text-amber-800 mt-1">
                    {lockConfig?.lockMessage}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2 text-xs text-emerald-800">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    Authorized RBAC Access Verified: You have permission to view
                    and update statutory tax &amp; banking identifiers.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Bank Name
                    </label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => {
                        setBankName(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="e.g. HDFC Bank Ltd"
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Account Number
                    </label>
                    <input
                      id="profile-field-account-number"
                      type="text"
                      value={accountNumber}
                      onChange={(e) => {
                        setAccountNumber(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="50100XXXXXXXXX"
                      className={`w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg ${highlightClass(
                        'profile-field-account-number'
                      )}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      IFSC Code
                    </label>
                    <input
                      id="profile-field-ifsc"
                      type="text"
                      value={ifscCode}
                      onChange={(e) => {
                        setIfscCode(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="HDFC0001204"
                      className={`w-full px-3 py-2 text-xs font-mono uppercase border border-neutral-300 rounded-lg ${highlightClass(
                        'profile-field-ifsc'
                      )}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Branch Name
                    </label>
                    <input
                      type="text"
                      value={branchName}
                      onChange={(e) => {
                        setBranchName(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="Corporate Branch"
                      className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Permanent Account Number (PAN)
                    </label>
                    <input
                      id="profile-field-pan"
                      type="text"
                      value={panNumber}
                      onChange={(e) => {
                        setPanNumber(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="ABCDE1234F"
                      className={`w-full px-3 py-2 text-xs font-mono uppercase border border-neutral-300 rounded-lg ${highlightClass(
                        'profile-field-pan'
                      )}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Aadhaar Number
                    </label>
                    <input
                      id="profile-field-aadhaar"
                      type="text"
                      value={aadhaarNumber}
                      onChange={(e) => {
                        setAadhaarNumber(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="XXXX-XXXX-XXXX"
                      className={`w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg ${highlightClass(
                        'profile-field-aadhaar'
                      )}`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      EPFO UAN Number
                    </label>
                    <input
                      type="text"
                      value={uanNumber}
                      onChange={(e) => {
                        setUanNumber(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="100XXXXXXXXX"
                      className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 mb-1">
                      Passport Number
                    </label>
                    <input
                      type="text"
                      value={passportNumber}
                      onChange={(e) => {
                        setPassportNumber(e.target.value);
                        setIsFormDirty(true);
                      }}
                      placeholder="ZXXXXXXX"
                      className="w-full px-3 py-2 text-xs font-mono uppercase border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>
            )}
          </Card>
        )}

        {activeTab === 'documents' && (
          <Card
            title="Verified Employee Document Repository"
            subtitle="Upload, view, and download personal documents — synchronized with Show Up Document Vault (showup_documents)."
            action={
              canEditProfile && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  icon={<Upload className="w-4 h-4" />}
                  onClick={() => {
                    setDocFileError('');
                    setUploadModalOpen(true);
                  }}
                >
                  Add Document
                </Button>
              )
            }
          >
            {empDocuments.length === 0 ? (
              <EmptyState
                title="No Documents Uploaded for This Employee"
                description="Upload Education Certificates, Employment/Legal contracts, or Identity/Tax proofs directly from your device."
                action={
                  canEditProfile ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      icon={<Upload className="w-4 h-4" />}
                      onClick={() => {
                        setDocFileError('');
                        setUploadModalOpen(true);
                      }}
                    >
                      Add Document
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table
                headers={[
                  'Document Title',
                  'Category',
                  'File Name',
                  'Uploaded At',
                  'Verification Status',
                  'Access',
                ]}
              >
                {empDocuments.map((doc) => (
                  <tr key={doc.id}>
                    <td className="px-4 py-3 text-xs font-bold text-neutral-900">
                      {doc.title}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          doc.category === 'Leave Calculation Summary'
                            ? 'success'
                            : 'info'
                        }
                      >
                        {doc.category}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-neutral-600">
                      {doc.fileName} ({doc.fileSizeKb} KB)
                    </td>
                    <td className="px-4 py-3 text-xs text-neutral-500">
                      {new Date(doc.uploadedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          doc.status === 'Verified'
                            ? 'success'
                            : doc.status === 'Rejected'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {doc.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          icon={<Eye className="w-3 h-3" />}
                          onClick={() => setPreviewDoc(doc)}
                          disabled={!doc.fileDataUrl}
                        >
                          View
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          icon={<Download className="w-3 h-3" />}
                          onClick={() => handleDownloadProfileDoc(doc)}
                          disabled={!doc.fileDataUrl}
                        >
                          Download
                        </Button>
                        {canDeleteDocument(doc) && (
                          <Button
                            type="button"
                            size="xs"
                            variant="danger"
                            icon={<Trash2 className="w-3 h-3" />}
                            disabled={deletingDocId === doc.id}
                            onClick={() => handleDeleteProfileDoc(doc)}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        )}

        {activeTab === 'emergency' && (
          <Card
            title="Emergency Contact Registry"
            subtitle="Immediate next-of-kin contact details for workplace emergencies."
            action={
              canEditProfile && (
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={savingProfile}
                  icon={<Save className="w-4 h-4" />}
                >
                  {savingProfile ? 'Saving...' : 'Save Emergency Contact'}
                </Button>
              )
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl">
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Emergency Contact Name &amp; Relationship
                </label>
                <input
                  id="profile-field-emergency-name"
                  type="text"
                  disabled={!canEditProfile}
                  value={emergencyName}
                  onChange={(e) => {
                    setEmergencyName(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="e.g. Rajesh Sharma (Spouse)"
                  className={`w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-emergency-name'
                  )}`}
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-neutral-700 mb-1">
                  Emergency Contact Phone Number
                </label>
                <input
                  id="profile-field-emergency-phone"
                  type="text"
                  disabled={!canEditProfile}
                  value={emergencyPhone}
                  onChange={(e) => {
                    setEmergencyPhone(e.target.value);
                    setIsFormDirty(true);
                  }}
                  placeholder="+91 98450 XXXXX"
                  className={`w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg disabled:bg-neutral-100 ${highlightClass(
                    'profile-field-emergency-phone'
                  )}`}
                />
              </div>
            </div>
            {canEditProfile && (
              <div className="mt-4 pt-3 border-t border-neutral-200 flex items-center justify-between gap-2 max-w-2xl">
                <span className="text-[11px] text-neutral-500">
                  {isFormDirty
                    ? 'You have unsaved changes — click Save Emergency Contact to persist.'
                    : 'Saved to your central profile.'}
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={savingProfile}
                  icon={<Save className="w-4 h-4" />}
                >
                  {savingProfile ? 'Saving...' : 'Save Emergency Contact'}
                </Button>
              </div>
            )}
          </Card>
        )}
      </form>

      {/* MODAL: Add Document to My Profile */}
      <Modal
        isOpen={uploadModalOpen}
        onClose={() => {
          if (!uploadingDoc) setUploadModalOpen(false);
        }}
        size="md"
        title="Add Document to Profile"
        subtitle={`Upload a document linked securely to ${targetEmployee.name} (${targetEmployee.ecode}).`}
      >
        <form onSubmit={handleUploadProfileDocument} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Document Name / Title *
            </label>
            <input
              type="text"
              required
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              placeholder="e.g. Degree Certificate, PAN Card, Offer Letter"
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Document Category / Type *
            </label>
            <select
              value={docCategory}
              onChange={(e) => setDocCategory(e.target.value as DocumentCategory)}
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg bg-white"
            >
              <option value="Education Certificates">
                Education Certificates
              </option>
              <option value="Identity & Tax">Identity &amp; Tax</option>
              <option value="Employment & Legal">Employment &amp; Legal</option>
              <option value="Appraisal Letter">Appraisal Letter</option>
              <option value="Corporate Policy">Corporate Policy</option>
              {isAdmin && (
                <option value="Leave Calculation Summary">
                  Leave Calculation Summary
                </option>
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Select File from Device * (Max 5 MB)
            </label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv"
              onChange={handleFileChange}
              className="w-full text-xs text-neutral-700 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-sky-50 file:text-sky-700 hover:file:bg-sky-100"
            />
            {selectedFile && (
              <p className="text-[11px] text-emerald-700 mt-1 font-mono">
                Selected: {selectedFile.name} (
                {Math.max(1, Math.round(selectedFile.size / 1024))} KB)
              </p>
            )}
            {docFileError && (
              <p className="text-xs text-rose-600 mt-1 font-semibold">
                {docFileError}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
            <Button
              type="button"
              variant="outline"
              disabled={uploadingDoc}
              onClick={() => setUploadModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={uploadingDoc}
              icon={<Upload className="w-3.5 h-3.5" />}
            >
              {uploadingDoc ? 'Uploading...' : 'Upload Document'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Document Preview */}
      <Modal
        isOpen={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        size="xl"
        title={previewDoc ? previewDoc.title : 'Document Preview'}
        subtitle={
          previewDoc
            ? `${previewDoc.category} • ${previewDoc.fileName} (${previewDoc.fileSizeKb} KB)`
            : ''
        }
        footer={
          previewDoc && (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setPreviewDoc(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                icon={<Download className="w-4 h-4" />}
                onClick={() => handleDownloadProfileDoc(previewDoc)}
              >
                Download
              </Button>
            </div>
          )
        }
      >
        {previewDoc?.fileDataUrl && (
          <div className="w-full min-h-[420px] flex items-center justify-center bg-neutral-50 border border-neutral-200 rounded-xl overflow-hidden">
            {previewDoc.fileDataUrl.startsWith('data:image/') ? (
              <img
                src={previewDoc.fileDataUrl}
                alt={previewDoc.title}
                className="max-h-[65vh] object-contain"
              />
            ) : previewDoc.fileDataUrl.startsWith('data:application/pdf') ? (
              <iframe
                src={previewDoc.fileDataUrl}
                title={previewDoc.title}
                className="w-full h-[65vh] border-0"
              />
            ) : (
              <div className="p-8 text-center space-y-2">
                <FileText className="w-10 h-10 text-sky-600 mx-auto" />
                <p className="text-xs font-bold text-neutral-800">
                  Inline preview is available for PDF and Image files.
                </p>
                <p className="text-xs text-neutral-500">
                  Click Download below to open{' '}
                  <span className="font-mono">{previewDoc.fileName}</span>.
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
