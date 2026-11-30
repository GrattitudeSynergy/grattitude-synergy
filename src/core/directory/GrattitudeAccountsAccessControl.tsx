import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Save,
  Lock,
  CheckCircle2,
  XCircle,
  UserCheck,
} from 'lucide-react';
import { Card, Button, Badge, useToast } from '../components/DesignSystem';
import { FirestoreEngine, AuthEngine } from '../firebase/firebaseConfig';
import { AuditService } from '../services/auditService';
import { PermissionsService } from '../services/permissionsService';
import {
  DEFAULT_ACCOUNTS_PASSWORD,
  SEED_ACCOUNTS_EMPLOYEE,
  SEED_GRATTITUDE_ACCOUNTS_ACCESS,
} from '../seedData';
import type { Employee, GrattitudeAccountsAccessConfig } from '../types';

interface GrattitudeAccountsAccessControlProps {
  currentAdmin: Employee;
  employees: Employee[];
}

export const GrattitudeAccountsAccessControl: React.FC<
  GrattitudeAccountsAccessControlProps
> = ({ currentAdmin, employees }) => {
  const { showToast } = useToast();
  const isAdmin = PermissionsService.isAdmin(currentAdmin);

  const [config, setConfig] = useState<GrattitudeAccountsAccessConfig>(
    SEED_GRATTITUDE_ACCOUNTS_ACCESS
  );
  const [saving, setSaving] = useState(false);

  // Password reset state for Grattitude Accounts
  const [newPassword, setNewPassword] = useState('');
  const [forcePasswordChange, setForcePasswordChange] = useState(false);
  const [resettingPwd, setResettingPwd] = useState(false);

  const accountsEmp =
    employees.find((e) => e.id === 'ACC-001' || e.role === 'Accounts') ||
    SEED_ACCOUNTS_EMPLOYEE;

  useEffect(() => {
    const unsub = FirestoreEngine.subscribeCollection<any>(
      'app_settings',
      (items) => {
        const found = items.find((i) => i.id === 'grattitude_accounts_access');
        if (found) {
          setConfig({ ...SEED_GRATTITUDE_ACCOUNTS_ACCESS, ...found });
        }
      }
    );
    return () => unsub();
  }, []);

  if (!isAdmin) {
    return null;
  }

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const updated: GrattitudeAccountsAccessConfig = {
        ...config,
        id: 'grattitude_accounts_access',
        updatedBy: currentAdmin.name,
        updatedAt: new Date().toISOString(),
      };
      await FirestoreEngine.setDocument(
        'app_settings',
        'grattitude_accounts_access',
        updated
      );
      // Also reflect active/inactive status on the ACC-001 employee profile
      if (accountsEmp) {
        await FirestoreEngine.setDocument('employees', accountsEmp.id, {
          ...accountsEmp,
          status: updated.isActive ? 'Active' : 'Inactive',
          updatedAt: updated.updatedAt,
        });
      }
      await AuditService.log({
        action: 'GRATTITUDE_ACCOUNTS_ACCESS_UPDATED',
        actor: currentAdmin,
        targetId: 'grattitude_accounts_access',
        targetType: 'GrattitudeAccountsAccessConfig',
        details: `Updated Grattitude Accounts access: Active=${updated.isActive}, SalarySlipGen=${updated.canAccessSalarySlipGeneration}, StatutoryPayroll=${updated.canAccessStatutoryPayroll}, EditSlips=${updated.canEditSalarySlips}, DownloadSlips=${updated.canDownloadSalarySlips}, DeleteSlips=${updated.canDeleteSalarySlips}, BulkPayroll=${updated.canRunBulkPayroll}.`,
      });
      showToast(
        'success',
        'Access Control Updated',
        `Permissions for Grattitude Accounts (${accountsEmp.email}) have been saved and applied in real time.`
      );
    } catch (err: any) {
      showToast(
        'error',
        'Save Failed',
        err?.message || 'Could not update Grattitude Accounts access settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetAccountsPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword.trim() || newPassword.trim().length < 6) {
      showToast(
        'warning',
        'Password Too Short',
        'Please enter a password with at least 6 characters.'
      );
      return;
    }
    setResettingPwd(true);
    try {
      await AuthEngine.adminResetUserPassword(
        accountsEmp.email,
        newPassword.trim()
      );
      await FirestoreEngine.setDocument('employees', accountsEmp.id, {
        ...accountsEmp,
        passwordHash: newPassword.trim(),
        mustChangePassword: forcePasswordChange,
        updatedAt: new Date().toISOString(),
      });
      await AuditService.log({
        action: 'GRATTITUDE_ACCOUNTS_PASSWORD_RESET',
        actor: currentAdmin,
        targetId: accountsEmp.id,
        targetType: 'Employee',
        details: `Admin reset login password for Grattitude Accounts (${accountsEmp.email}).`,
      });
      showToast(
        'success',
        'Password Updated',
        `Login password for Grattitude Accounts (${accountsEmp.email}) has been updated.`
      );
      setNewPassword('');
    } catch (err: any) {
      showToast(
        'error',
        'Password Reset Failed',
        err?.message || 'Could not reset password.'
      );
    } finally {
      setResettingPwd(false);
    }
  };

  const toggleRow = (
    key: keyof Omit<GrattitudeAccountsAccessConfig, 'id' | 'updatedBy' | 'updatedAt'>,
    label: string,
    description: string
  ) => {
    const enabled = Boolean(config[key]);
    return (
      <div className="flex items-center justify-between gap-4 p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl">
        <div>
          <div className="text-xs font-bold text-neutral-900">{label}</div>
          <div className="text-[11px] text-neutral-500 mt-0.5">{description}</div>
        </div>
        <button
          type="button"
          onClick={() => setConfig((prev) => ({ ...prev, [key]: !prev[key] }))}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 ${
            enabled
              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
              : 'bg-neutral-200 text-neutral-700 hover:bg-neutral-300'
          }`}
        >
          {enabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <Card
        title={
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sky-700" />
            <span>Grattitude Accounts — Admin Access Control</span>
            <Badge variant={config.isActive ? 'success' : 'danger'}>
              {config.isActive ? (
                <>
                  <CheckCircle2 className="w-3 h-3" /> Active
                </>
              ) : (
                <>
                  <XCircle className="w-3 h-3" /> Suspended
                </>
              )}
            </Badge>
          </div>
        }
        subtitle="Manage login credentials and granular permissions for the dedicated Grattitude Accounts profile. This profile is strictly locked to Salary Slip Generation and Statutory Indian CTC Payroll only — nothing else."
        action={
          <Button
            variant="primary"
            size="sm"
            icon={<Save className="w-4 h-4" />}
            onClick={handleSaveConfig}
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Save Access Controls'}
          </Button>
        }
      >
        <div className="space-y-5">
          {/* Profile Identity Card */}
          <div className="p-4 bg-sky-50 border border-sky-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-sky-700 text-white flex items-center justify-center font-bold text-sm">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-sky-950">
                  {accountsEmp.name} ({accountsEmp.ecode})
                </div>
                <div className="text-xs text-sky-900">
                  Login Email: <code className="font-mono font-bold">{accountsEmp.email}</code>{' '}
                  (or short username <code className="font-mono font-bold">accounts</code>)
                </div>
                <div className="text-[11px] text-sky-700 mt-0.5">
                  Default Password: <code className="font-mono font-bold">{DEFAULT_ACCOUNTS_PASSWORD}</code> • Scope: Show Up → Salary Slip Generation &amp; Statutory Indian CTC Payroll ONLY
                </div>
              </div>
            </div>
            <Badge variant="info">
              <Lock className="w-3 h-3" /> Admin Controlled
            </Badge>
          </div>

          {/* Master & Granular Permission Toggles */}
          <div className="space-y-2.5">
            {toggleRow(
              'isActive',
              'Master Access Switch (Enable / Suspend Grattitude Accounts)',
              'Turning this off immediately suspends Grattitude Accounts access across all open sessions and devices.'
            )}
            {toggleRow(
              'canAccessSalarySlipGeneration',
              'Access: Salary Slip Generation',
              'Allows Grattitude Accounts to open the Salary Slip Generation tab inside Show Up.'
            )}
            {toggleRow(
              'canAccessStatutoryPayroll',
              'Access: Statutory Indian CTC Payroll',
              'Allows Grattitude Accounts to open the Statutory Indian CTC Payroll tab inside Show Up.'
            )}
            {toggleRow(
              'canEditSalarySlips',
              'Permission: Edit & Save Salary Slips',
              'Allows editing salary slip fields and saving new/revised salary slips to the central database.'
            )}
            {toggleRow(
              'canDownloadSalarySlips',
              'Permission: Download Word (.docx) & PDF (.pdf)',
              'Allows downloading official formatted Word and PDF salary slips.'
            )}
            {toggleRow(
              'canRunBulkPayroll',
              'Permission: Edit CTC & Run Bulk Payroll',
              'Allows configuring employee CTC structures and running monthly Bulk Payroll.'
            )}
            {toggleRow(
              'canDeleteSalarySlips',
              'Permission: Delete Saved Salary Slips (High Privilege)',
              'Disabled by default for audit safety. Enable only if Grattitude Accounts should be allowed to delete saved salary slips.'
            )}
          </div>

          {/* Blocked Modules Notice */}
          <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl text-xs text-neutral-600">
            <strong className="text-neutral-900">Hard-Blocked Modules (Never Accessible to Grattitude Accounts):</strong>{' '}
            Perform (KPIs &amp; Appraisals), Connect (CRM), Employee Directory, My Profile, Attendance Punch, Leave Management, Events Calendar, Exit &amp; Notice Period, Regularization Queue, Document Vault, Office GPS Locations, HRMS Policy, and Admin Audit Logs.
          </div>
        </div>
      </Card>

      {/* Password Management for Grattitude Accounts */}
      <Card
        title={
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-sky-700" />
            <span>Reset Grattitude Accounts Password</span>
          </div>
        }
        subtitle={`Update the login password for ${accountsEmp.email} directly as Admin.`}
      >
        <form
          onSubmit={handleResetAccountsPassword}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-bold text-neutral-700 mb-1">
              New Password *
            </label>
            <input
              type="text"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password (min 6 characters)"
              className="w-full px-3 py-2 text-xs font-mono border border-neutral-300 rounded-lg bg-white"
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-neutral-700 pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={forcePasswordChange}
              onChange={(e) => setForcePasswordChange(e.target.checked)}
              className="rounded border-neutral-300"
            />
            Require password change on next login
          </label>
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            icon={<KeyRound className="w-3.5 h-3.5" />}
            disabled={resettingPwd}
          >
            {resettingPwd ? 'Updating...' : 'Update Password'}
          </Button>
        </form>
      </Card>
    </div>
  );
};
