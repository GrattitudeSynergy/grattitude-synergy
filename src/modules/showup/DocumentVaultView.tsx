import React, { useState, useEffect } from 'react';
import {
  FileText,
  Upload,
  CheckCircle2,
  XCircle,
  Clock,
  FolderOpen,
  Download,
  FileSpreadsheet,
  Trash2,
  RefreshCw,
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
  ShowupDocument,
  DocumentCategory,
} from '../../core/types';

const ALLOWED_EXTENSIONS = [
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

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file contents.'));
    reader.readAsDataURL(file);
  });
}

export const DocumentVaultView: React.FC<{
  currentEmployee: Employee;
  documents: ShowupDocument[];
  employees?: Employee[];
  initialCategoryFilter?: string;
}> = ({
  currentEmployee,
  documents,
  employees = [],
  initialCategoryFilter,
}) => {
  const { showToast } = useToast();
  const [categoryFilter, setCategoryFilter] = useState<string>(
    initialCategoryFilter || 'ALL'
  );
  const [uploadOpen, setUploadOpen] = useState(false);

  const isAdmin = PermissionsService.isAdmin(currentEmployee);
  const currentNormId = PermissionsService.normalizeEmpId(currentEmployee.id);
  const currentNormEcode = PermissionsService.normalizeEmpId(
    currentEmployee.ecode
  );

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>(
    'Education Certificates'
  );
  const [targetEmployeeId, setTargetEmployeeId] = useState<string>(
    isAdmin ? 'ALL_EMPLOYEES' : currentEmployee.id
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [replacingDoc, setReplacingDoc] = useState<ShowupDocument | null>(null);
  const [deleteTargetDoc, setDeleteTargetDoc] = useState<ShowupDocument | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshDocuments = async () => {
    setRefreshing(true);
    try {
      if (isAdmin) {
        await FirestoreEngine.broadcastDeletedDocs('showup_documents');
      }
      await FirestoreEngine.forceCloudSync();
      showToast(
        'success',
        'Documents Synced',
        isAdmin
          ? 'Synced latest documents and pushed all deletions to every employee device.'
          : 'Checked cloud storage for the latest Employee Documents.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handlePublishToAllEmployees = async (docItem: ShowupDocument) => {
    const updatedDoc: ShowupDocument = {
      ...docItem,
      employeeId: 'ALL_EMPLOYEES',
      employeeName: 'All Employees',
      status: 'Verified',
      verifiedBy: currentEmployee.name,
      verifiedAt: new Date().toISOString(),
      uploadedAt: new Date().toISOString(),
    };
    await FirestoreEngine.setDocument('showup_documents', docItem.id, updatedDoc);
    await AuditService.log({
      action: 'DOCUMENT_REPUBLISHED_ALL',
      actor: currentEmployee,
      targetId: docItem.id,
      targetType: 'ShowupDocument',
      details: `Re-published "${docItem.title}" (${docItem.fileName}) to All Employees.`,
    });
    showToast(
      'success',
      'Published to All Employees',
      `"${docItem.title}" has been synced for all employees.`
    );
  };

  useEffect(() => {
    if (initialCategoryFilter) {
      setCategoryFilter(initialCategoryFilter);
    }
  }, [initialCategoryFilter]);

  // Automatically broadcast any local Admin document deletions once when Admin opens the vault
  useEffect(() => {
    if (!isAdmin) return;
    void FirestoreEngine.broadcastDeletedDocs('showup_documents');
  }, [isAdmin]);

  // Retroactively repair any Leave Calculation Summary documents previously uploaded
  // under Admin's own ID ('EMP-001') so they are visible and synced to ALL_EMPLOYEES.
  useEffect(() => {
    if (!isAdmin || documents.length === 0) return;
    const misplaced = documents.filter(
      (d) =>
        d.category === 'Leave Calculation Summary' &&
        (!d.employeeId || d.employeeId === 'EMP-001')
    );
    if (misplaced.length === 0) return;
    misplaced.forEach((docItem) => {
      void FirestoreEngine.setDocument('showup_documents', docItem.id, {
        ...docItem,
        employeeId: 'ALL_EMPLOYEES',
        employeeName: 'All Employees',
        status: 'Verified',
      });
    });
  }, [isAdmin, documents]);

  const canEmployeeViewDoc = (d: ShowupDocument): boolean => {
    if (isAdmin) return true;
    if (d.employeeId === 'ALL_EMPLOYEES') return true;
    if (
      d.category === 'Leave Calculation Summary' &&
      (!d.employeeId || d.employeeId === 'EMP-001')
    ) {
      return true;
    }
    const docEmpNorm = PermissionsService.normalizeEmpId(d.employeeId);
    return docEmpNorm === currentNormId || docEmpNorm === currentNormEcode;
  };

  const visibleDocs = documents.filter((d) => {
    const matchesOwner = canEmployeeViewDoc(d);
    const matchesCat =
      categoryFilter === 'ALL' || d.category === categoryFilter;
    return matchesOwner && matchesCat;
  });

  const categories: DocumentCategory[] = [
    'Leave Calculation Summary',
    'Education Certificates',
    'Employment/Legal',
    'Identity/Tax',
    'Other',
  ];

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError('');
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setFileError(
        `Invalid file type (.${ext}). Allowed formats: PDF, XLS, XLSX, CSV, DOC, DOCX, PNG, JPG.`
      );
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setFileError('File exceeds 5 MB limit. Please upload a smaller file.');
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  };

  const openLeaveSummaryUpload = () => {
    setReplacingDoc(null);
    setCategory('Leave Calculation Summary');
    setTitle('Finalized Leave Calculation Summary (FY 2026-27)');
    setTargetEmployeeId('ALL_EMPLOYEES');
    setSelectedFile(null);
    setFileError('');
    setUploadOpen(true);
  };

  const openReplaceDocument = (docItem: ShowupDocument) => {
    setReplacingDoc(docItem);
    setCategory(docItem.category);
    setTitle(docItem.title);
    setTargetEmployeeId(
      !docItem.employeeId || docItem.employeeId === 'EMP-001'
        ? 'ALL_EMPLOYEES'
        : docItem.employeeId
    );
    setSelectedFile(null);
    setFileError('');
    setUploadOpen(true);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !selectedFile) {
      setFileError('Please provide a document title and valid file.');
      return;
    }

    setUploading(true);
    try {
      const fileDataUrl = await readFileAsDataUrl(selectedFile);

      let ownerId = currentEmployee.id;
      let ownerName = currentEmployee.name;
      if (isAdmin) {
        if (
          !targetEmployeeId ||
          targetEmployeeId === 'ALL_EMPLOYEES' ||
          targetEmployeeId === 'EMP-001'
        ) {
          ownerId = 'ALL_EMPLOYEES';
          ownerName = 'All Employees';
        } else {
          const foundEmp = employees.find((emp) => emp.id === targetEmployeeId);
          if (foundEmp) {
            ownerId = foundEmp.id;
            ownerName = `${foundEmp.name} (${foundEmp.ecode})`;
          }
        }
      }

      const nowIso = new Date().toISOString();
      const newDoc: ShowupDocument = {
        id: `doc_${Date.now()}`,
        employeeId: ownerId,
        employeeName: ownerName,
        title: title.trim(),
        category,
        fileName: selectedFile.name,
        fileType: selectedFile.type || 'application/octet-stream',
        fileSizeKb: Math.max(1, Math.round(selectedFile.size / 1024)),
        fileDataUrl,
        status: isAdmin ? 'Verified' : 'Pending Verification',
        ...(isAdmin
          ? { verifiedBy: currentEmployee.name, verifiedAt: nowIso }
          : {}),
        uploadedAt: nowIso,
      };

      await FirestoreEngine.setDocument('showup_documents', newDoc.id, newDoc);
      if (replacingDoc) {
        await FirestoreEngine.deleteDocument('showup_documents', replacingDoc.id);
      }
      await AuditService.log({
        action: replacingDoc ? 'DOCUMENT_REPLACED' : 'DOCUMENT_UPLOADED',
        actor: currentEmployee,
        targetId: newDoc.id,
        targetType: 'ShowupDocument',
        details: replacingDoc
          ? `Replaced "${replacingDoc.title}" (${replacingDoc.fileName}) with "${newDoc.title}" (${newDoc.fileName}) for ${ownerName}.`
          : `Uploaded "${newDoc.title}" (${newDoc.category}) for ${ownerName} — ${newDoc.fileName}.`,
      });

      showToast(
        'success',
        replacingDoc
          ? 'Document Replaced & Synced'
          : 'Document Uploaded to Employee Documents',
        `"${newDoc.title}" is now available in Employee Documents for ${ownerName}.`
      );
      setTitle('');
      setSelectedFile(null);
      setReplacingDoc(null);
      setUploadOpen(false);
    } catch (err: any) {
      setFileError(err?.message || 'Failed to upload file.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadDocument = (d: ShowupDocument) => {
    if (!d.fileDataUrl) {
      showToast(
        'warning',
        'File Preview Unavailable',
        'This legacy metadata-only document does not have an attached file.'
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

  const handleVerifyStatus = async (
    docItem: ShowupDocument,
    status: 'Verified' | 'Rejected'
  ) => {
    await FirestoreEngine.updateDocument<ShowupDocument>(
      'showup_documents',
      docItem.id,
      {
        status,
        verifiedBy: currentEmployee.name,
        verifiedAt: new Date().toISOString(),
      }
    );
    await AuditService.log({
      action: `DOCUMENT_${status.toUpperCase()}`,
      actor: currentEmployee,
      targetId: docItem.id,
      targetType: 'ShowupDocument',
      details: `Admin marked document "${docItem.title}" (${docItem.employeeName}) as ${status}.`,
    });
    showToast(
      status === 'Verified' ? 'success' : 'warning',
      `Document ${status}`,
      `"${docItem.title}" marked as ${status}.`
    );
  };

  const handleConfirmDeleteDocument = async (reuploadAfter = false) => {
    if (!deleteTargetDoc) return;
    const target = deleteTargetDoc;
    setDeleting(true);
    try {
      await FirestoreEngine.deleteDocument('showup_documents', target.id);
      await FirestoreEngine.broadcastDeletedDocs('showup_documents');
      await AuditService.log({
        action: 'DOCUMENT_DELETED',
        actor: currentEmployee,
        targetId: target.id,
        targetType: 'ShowupDocument',
        details: `Admin deleted document "${target.title}" (${target.category}, ${target.fileName}) assigned to ${target.employeeName}.`,
      });
      showToast(
        'success',
        'Document Deleted',
        `"${target.title}" has been removed from Employee Documents.`
      );
      setDeleteTargetDoc(null);
      if (reuploadAfter) {
        setReplacingDoc(null);
        setCategory(target.category);
        setTitle(target.title);
        setTargetEmployeeId(
          !target.employeeId || target.employeeId === 'EMP-001'
            ? 'ALL_EMPLOYEES'
            : target.employeeId
        );
        setSelectedFile(null);
        setFileError('');
        setUploadOpen(true);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Category Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {categories.map((cat) => {
          const count = documents.filter(
            (d) => canEmployeeViewDoc(d) && d.category === cat
          ).length;
          const active = categoryFilter === cat;
          return (
            <div
              key={cat}
              onClick={() => setCategoryFilter(active ? 'ALL' : cat)}
              className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                active
                  ? 'bg-neutral-900 text-white border-neutral-900'
                  : 'bg-white text-neutral-900 border-neutral-200 hover:bg-neutral-50'
              }`}
            >
              <div className="flex items-center justify-between">
                {cat === 'Leave Calculation Summary' ? (
                  <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                ) : (
                  <FolderOpen className="w-4 h-4 text-sky-500" />
                )}
                <span className="text-xs font-mono font-bold">
                  {count} files
                </span>
              </div>
              <div className="text-xs font-bold mt-2">{cat}</div>
            </div>
          );
        })}
      </div>

      <Card
        title="Employee Documents & Leave Calculation Summary (showup_documents)"
        subtitle="Access your personal corporate documents and Admin-published Leave Calculation Summaries."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />}
              onClick={handleRefreshDocuments}
              disabled={refreshing}
            >
              {refreshing ? 'Syncing...' : 'Refresh Documents'}
            </Button>
            {isAdmin && (
              <Button
                variant="secondary"
                size="sm"
                icon={<FileSpreadsheet className="w-4 h-4" />}
                onClick={openLeaveSummaryUpload}
              >
                Upload Leave Calculation Summary
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              icon={<Upload className="w-4 h-4" />}
              onClick={() => {
                setReplacingDoc(null);
                setCategory('Education Certificates');
                setTitle('');
                setTargetEmployeeId(isAdmin ? 'ALL_EMPLOYEES' : currentEmployee.id);
                setSelectedFile(null);
                setFileError('');
                setUploadOpen(true);
              }}
            >
              Upload Document
            </Button>
          </div>
        }
      >
        {visibleDocs.length === 0 ? (
          <EmptyState
            title="No Documents in Selected Category"
            description={
              categoryFilter === 'Leave Calculation Summary'
                ? 'No Leave Calculation Summary has been uploaded yet. Admin can upload it using the button above.'
                : 'Upload Leave Calculation Summaries, Education Certificates, Employment/Legal agreements, or Identity/Tax proofs.'
            }
            icon={<FileText className="w-6 h-6 text-sky-600" />}
            action={
              isAdmin && categoryFilter === 'Leave Calculation Summary' ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<FileSpreadsheet className="w-4 h-4" />}
                  onClick={openLeaveSummaryUpload}
                >
                  Upload Leave Calculation Summary
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Upload className="w-4 h-4" />}
                  onClick={() => setUploadOpen(true)}
                >
                  Upload First Document
                </Button>
              )
            }
          />
        ) : (
          <Table
            headers={[
              'Document Title',
              'Assigned To',
              'Category',
              'File Metadata',
              'Verification',
              'Access',
              ...(isAdmin ? ['Admin Verification'] : []),
            ]}
          >
            {visibleDocs.map((d) => (
              <tr key={d.id} className="hover:bg-neutral-50">
                <td className="px-4 py-3 text-xs font-bold text-neutral-900">
                  {d.title}
                </td>
                <td className="px-4 py-3 text-xs text-neutral-700">
                  {d.employeeId === 'ALL_EMPLOYEES' ||
                  (d.category === 'Leave Calculation Summary' &&
                    (!d.employeeId || d.employeeId === 'EMP-001')) ? (
                    <Badge variant="success">All Employees</Badge>
                  ) : (
                    d.employeeName
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge
                    variant={
                      d.category === 'Leave Calculation Summary'
                        ? 'success'
                        : 'info'
                    }
                  >
                    {d.category}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-xs font-mono text-neutral-600">
                  {d.fileName} ({d.fileSizeKb} KB)
                </td>
                <td className="px-4 py-3">
                  <Badge
                    variant={
                      d.status === 'Verified'
                        ? 'success'
                        : d.status === 'Rejected'
                        ? 'danger'
                        : 'warning'
                    }
                  >
                    {d.status === 'Verified' && (
                      <CheckCircle2 className="w-3 h-3" />
                    )}
                    {d.status === 'Rejected' && <XCircle className="w-3 h-3" />}
                    {d.status === 'Pending Verification' && (
                      <Clock className="w-3 h-3" />
                    )}
                    {d.status}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <Button
                    size="xs"
                    variant="outline"
                    icon={<Download className="w-3 h-3" />}
                    onClick={() => handleDownloadDocument(d)}
                    disabled={!d.fileDataUrl}
                  >
                    Download
                  </Button>
                </td>
                {isAdmin && (
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {d.status !== 'Verified' && (
                        <Button
                          size="xs"
                          variant="primary"
                          onClick={() => handleVerifyStatus(d, 'Verified')}
                        >
                          Verify
                        </Button>
                      )}
                      {d.status !== 'Rejected' && (
                        <Button
                          size="xs"
                          variant="secondary"
                          onClick={() => handleVerifyStatus(d, 'Rejected')}
                        >
                          Reject
                        </Button>
                      )}
                      {d.category === 'Leave Calculation Summary' && (
                        <Button
                          size="xs"
                          variant="primary"
                          icon={<Upload className="w-3 h-3" />}
                          onClick={() => handlePublishToAllEmployees(d)}
                        >
                          Sync to All
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant="outline"
                        icon={<RefreshCw className="w-3 h-3" />}
                        onClick={() => openReplaceDocument(d)}
                      >
                        Replace
                      </Button>
                      <Button
                        size="xs"
                        variant="danger"
                        icon={<Trash2 className="w-3 h-3" />}
                        onClick={() => setDeleteTargetDoc(d)}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {/* Upload / Replace Document Modal */}
      <Modal
        isOpen={uploadOpen}
        onClose={() => {
          setReplacingDoc(null);
          setUploadOpen(false);
        }}
        title={
          replacingDoc
            ? `Replace Document — ${replacingDoc.title}`
            : category === 'Leave Calculation Summary'
            ? 'Upload Leave Calculation Summary'
            : 'Upload Corporate Document'
        }
        subtitle="Supported formats: PDF, Excel (.xls, .xlsx, .csv), Word (.doc, .docx), PNG, JPG (max 5 MB)."
      >
        <form onSubmit={handleUploadSubmit} className="space-y-4">
          {isAdmin && (
            <div>
              <label className="block text-xs font-bold text-neutral-700 mb-1">
                Assign Document To *
              </label>
              <select
                value={targetEmployeeId}
                onChange={(e) => setTargetEmployeeId(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
              >
                <option value="ALL_EMPLOYEES">
                  All Employees (Visible to Every Employee)
                </option>
                {employees
                  .filter((e) => e.id !== 'EMP-001' && e.id !== 'ACC-001')
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.ecode}) — {emp.department}
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Document Category *
            </label>
            <select
              value={category}
              onChange={(e) => {
                const nextCat = e.target.value as DocumentCategory;
                setCategory(nextCat);
                if (isAdmin && nextCat === 'Leave Calculation Summary') {
                  setTargetEmployeeId('ALL_EMPLOYEES');
                }
              }}
              className="w-full px-3 py-2 text-xs font-bold border border-neutral-300 rounded-lg bg-white"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Document Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Finalized Leave Calculation Summary (Dec 2026)"
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              Select File *
            </label>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv"
              onChange={handleFileSelect}
              className="w-full text-xs border border-neutral-300 rounded-lg p-2 bg-neutral-50"
            />
            {fileError && (
              <p className="text-xs text-rose-600 font-semibold mt-1">
                {fileError}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
            <Button
              type="button"
              variant="outline"
              onClick={() => setUploadOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon={<Upload className="w-4 h-4" />}
              disabled={uploading}
            >
              {uploading
                ? 'Uploading...'
                : replacingDoc
                ? 'Replace & Publish Document'
                : 'Upload Document'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Admin Delete Document Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTargetDoc)}
        onClose={() => !deleting && setDeleteTargetDoc(null)}
        title="Delete Uploaded Document"
        subtitle="Removing this document deletes it from Employee Documents for all assigned employees."
      >
        {deleteTargetDoc && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-950 space-y-1">
              <div className="font-bold text-sm">{deleteTargetDoc.title}</div>
              <div>
                <strong>Category:</strong> {deleteTargetDoc.category}
              </div>
              <div className="font-mono">
                <strong>File:</strong> {deleteTargetDoc.fileName} (
                {deleteTargetDoc.fileSizeKb} KB)
              </div>
              <div>
                <strong>Assigned To:</strong> {deleteTargetDoc.employeeName}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-neutral-200">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteTargetDoc(null)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                icon={<Upload className="w-3.5 h-3.5" />}
                onClick={() => handleConfirmDeleteDocument(true)}
                disabled={deleting}
              >
                {deleting ? 'Deleting...' : 'Delete & Upload New File'}
              </Button>
              <Button
                type="button"
                variant="danger"
                icon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => handleConfirmDeleteDocument(false)}
                disabled={deleting}
              >
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
