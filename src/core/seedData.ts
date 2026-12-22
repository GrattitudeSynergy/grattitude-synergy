import {
  FirestoreEngine,
  AuthEngine,
  getDeletedDocsMap,
  synchronizeWithCentralDatabase,
} from './firebase/firebaseConfig';
import { KPI_MASTER_SEED } from '../modules/perform/kpiMasterSeed';
import type {
  Employee,
  PerformInternRoadmap,
  ShowupPolicyConfig,
  CompensationLockConfig,
  PerformLockConfig,
  PerformGradeConfig,
  PerformQuarterlyWeightageConfig,
  FiscalSettings,
  DynamicFormField,
  AdditionalLeaveTypeConfig,
  GrattitudeAccountsAccessConfig,
} from './types';

// ============================================================================
// PRE-SEEDED DATA SPECIFICATION (seedData.ts)
// ============================================================================
// 1. Employees: EMP-001 (Corporate Super Admin) + 13 Grattitude Synergy Workforce
//    Members (#GSL002 to GSLP04).
// 2. Perform Master Catalog: 75 KPIs (15 per level for Levels 1 to 5, 100% weight).
// 3. Intern Roadmaps: 4-stage roadmaps for Engineering, Marketing, Operations,
//    and Business Development.
// 4. Show Up HRMS Policy: Shift 09:30–18:30, 10:00 AM grace cutoff, 3 late marks =
//    0.5 day deduction, 15-day EL notice.
// 5. Connect CRM: No seed leads (starts empty).
// ============================================================================

export const DEFAULT_ADMIN_PASSWORD = 'Admin@123';
export const DEFAULT_EMPLOYEE_PASSWORD = 'Welcome@123';
export const DEFAULT_ACCOUNTS_PASSWORD = 'Accounts@123';

export const SEED_GRATTITUDE_ACCOUNTS_ACCESS: GrattitudeAccountsAccessConfig = {
  id: 'grattitude_accounts_access',
  isActive: true,
  canAccessSalarySlipGeneration: true,
  canAccessStatutoryPayroll: true,
  canEditSalarySlips: true,
  canDownloadSalarySlips: true,
  canDeleteSalarySlips: false,
  canRunBulkPayroll: true,
  updatedBy: 'Corporate Super Admin',
  updatedAt: '2026-11-30T00:00:00.000Z',
};

const EMPTY_PROFILE_DETAILS = {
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

export const SEED_ADMIN_EMPLOYEE: Employee = {
  id: 'EMP-001',
  ecode: 'EMP-001',
  name: 'Corporate Super Admin',
  email: 'grattitudesynergyllp@gmail.com',
  designation: 'Director — Enterprise Systems & People Operations',
  department: 'Executive Administration',
  vertical: 'Corporate Shared Services',
  level: 5,
  role: 'Admin',
  reportingManagerId: '',
  dateOfJoining: '2024-04-01',
  status: 'Active',
  isManager: true,
  hasCrmAccess: true,
  isAssociate: false,
  isAccountsStaff: true,
  mustChangePassword: false,
  passwordHash: DEFAULT_ADMIN_PASSWORD,
  updatedAt: '2026-11-04T00:00:00.000Z',
  personal: {
    address: 'Grattitude Synergy HQ, Prestige Tech Park, Bengaluru, KA 560103',
    emergencyContactName: 'Corporate Security Desk',
    emergencyContactPhone: '+91 80 4090 1100',
    phone: '+91 98450 00001',
    dateOfBirth: '1988-11-18',
  },
  employment: {
    workLocation: 'Bengaluru HQ (Hybrid)',
    probationPeriodMonths: 0,
    noticePeriodDays: 90,
  },
  bank: {
    accountNumber: '50100482910421',
    bankName: 'HDFC Bank Ltd',
    ifscCode: 'HDFC0001204',
    branchName: 'Marathahalli Corporate Branch',
  },
  legalIdentity: {
    panNumber: 'ABCDE1234F',
    aadhaarNumber: '4829-1039-8472',
    uanNumber: '100948271625',
    passportNumber: 'Z4928174',
  },
};

export const SEED_ACCOUNTS_EMPLOYEE: Employee = {
  id: 'ACC-001',
  ecode: 'ACC-001',
  name: 'Grattitude Accounts',
  email: 'accounts@grattitude.in',
  designation: 'Accounts & Payroll Desk',
  department: 'Finance & Accounts',
  vertical: 'Corporate Shared Services',
  level: 4,
  role: 'Accounts',
  reportingManagerId: 'EMP-001',
  dateOfJoining: '2024-04-01',
  status: 'Active',
  isManager: false,
  hasCrmAccess: false,
  isAssociate: false,
  isAccountsStaff: true,
  mustChangePassword: false,
  passwordHash: DEFAULT_ACCOUNTS_PASSWORD,
  updatedAt: '2026-11-30T00:00:00.000Z',
  ...EMPTY_PROFILE_DETAILS,
  employment: {
    workLocation: 'Pune HQ',
    probationPeriodMonths: 0,
    noticePeriodDays: 30,
  },
};

export const SEED_PRACHI_EMPLOYEE: Employee = {
  id: '#GSL001',
  ecode: '#GSL001',
  name: 'Prachi Jaiswal',
  email: 'prachi.jaiswal@grattitude.in',
  designation: 'Senior Consultant',
  department: 'Engineering',
  vertical: 'Corporate Shared Services',
  level: 3,
  role: 'Employee',
  reportingManagerId: '#GSLP01',
  dateOfJoining: '2025-04-01',
  status: 'Active',
  isManager: false,
  hasCrmAccess: false,
  isAssociate: false,
  isAccountsStaff: false,
  mustChangePassword: false,
  passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
  updatedAt: '2026-12-04T00:00:00.000Z',
  ...EMPTY_PROFILE_DETAILS,
};

export const FINALIZED_EMPLOYEE_LEAVE_BALANCES_2026_12: Array<{
  employeeId: string;
  ecode: string;
  employeeName: string;
  el: number;
  cl: number;
  alAfterDeduction: number;
}> = [
  { employeeId: '#GSL001', ecode: 'GSL001', employeeName: 'Prachi Jaiswal', el: 10.5, cl: 12.0, alAfterDeduction: 10.0 },
  { employeeId: '#GSL002', ecode: 'GSL002', employeeName: 'Kiran Giri', el: 3.5, cl: 7.0, alAfterDeduction: 7.58 },
  { employeeId: '#GSL004', ecode: 'GSL004', employeeName: 'Prithvi Bhatt', el: 4.0, cl: 5.0, alAfterDeduction: 3.67 },
  { employeeId: '#GSL006', ecode: 'GSL006', employeeName: 'Rahul Sonawane', el: 9.5, cl: 1.0, alAfterDeduction: 8.17 },
  { employeeId: '#GSL014', ecode: 'GSL014', employeeName: 'Aditi Gavande', el: 8.5, cl: 1.0, alAfterDeduction: 1.5 },
  { employeeId: '#GSL016', ecode: 'GSL016', employeeName: 'Shishir Bidgar', el: 9.5, cl: 4.0, alAfterDeduction: 9.5 },
  { employeeId: '#GSL017', ecode: 'GSL017', employeeName: 'Shravani Mhetar', el: 10.5, cl: 7.5, alAfterDeduction: 8.83 },
  { employeeId: '#GSL021', ecode: 'GSL021', employeeName: 'Bhupesh Mastud', el: 9.5, cl: 4.0, alAfterDeduction: 7.83 },
  { employeeId: '#GSL023', ecode: 'GSL022', employeeName: 'Tanvi Ganorkar', el: 2.5, cl: 5.5, alAfterDeduction: -0.83 },
  { employeeId: '#GSL024', ecode: 'GSL023', employeeName: 'Vinayak Swami', el: 1.5, cl: 6.0, alAfterDeduction: 0.0 },
  { employeeId: 'GSLP04', ecode: 'GSLP03', employeeName: 'Anindita Roy', el: 4.5, cl: 8.0, alAfterDeduction: 0.0 },
];

export const SEED_INITIAL_EMPLOYEES: Employee[] = [
  SEED_ADMIN_EMPLOYEE,
  SEED_ACCOUNTS_EMPLOYEE,
  SEED_PRACHI_EMPLOYEE,
  {
    id: '#GSL002',
    ecode: '#GSL002',
    name: 'Kiran Giri',
    email: 'kiran.giri@grattitude.in',
    designation: 'Consultant',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 3,
    role: 'Employee',
    reportingManagerId: 'GSLP04',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: false,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL003',
    ecode: '#GSL003',
    name: 'Nikhil Fulari',
    email: 'nikhil.fulari@grattitude.in',
    designation: 'Senior Engineer',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 2,
    role: 'Employee',
    reportingManagerId: 'GSLP04',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL004',
    ecode: '#GSL004',
    name: 'Prithvi Bhatt',
    email: 'prithvi.bhatt@grattitude.in',
    designation: 'Consultant',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 3,
    role: 'Manager',
    reportingManagerId: '#GSLP01',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: true,
    hasCrmAccess: false,
    isAssociate: false,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL006',
    ecode: '#GSL006',
    name: 'Rahul Sonawane',
    email: 'rahul.sonawane@grattitude.in',
    designation: 'Senior Engineer',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 2,
    role: 'Employee',
    reportingManagerId: 'GSLP04',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL014',
    ecode: '#GSL014',
    name: 'Aditi Gavande',
    email: 'aditi.gavande@grattitude.in',
    designation: 'Senior Analyst',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 2,
    role: 'Employee',
    reportingManagerId: 'GSLP04',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
    personal: {
      ...EMPTY_PROFILE_DETAILS.personal,
      dateOfBirth: '1997-11-22',
    },
    shiftConfig: {
      shiftStart: '11:00',
      shiftEnd: '20:00',
      effectiveDate: '2026-11-01',
      graceMinutes: 35,
      isCustomShift: true,
      updatedBy: 'Corporate Super Admin',
      updatedAt: '2026-11-01T09:00:00.000Z',
      remarks: 'Individual shift timing assigned: 11:00 AM to 8:00 PM',
    },
    shiftHistory: [
      {
        id: 'shift_hist_aditi_1',
        employeeId: '#GSL014',
        previousShiftStart: '09:30',
        previousShiftEnd: '18:30',
        newShiftStart: '11:00',
        newShiftEnd: '20:00',
        effectiveDate: '2026-11-01',
        action: 'ASSIGNED',
        changedBy: 'Corporate Super Admin',
        changedAt: '2026-11-01T09:00:00.000Z',
        remarks: 'Assigned custom shift 11:00 AM – 8:00 PM',
      },
    ],
  },
  {
    id: '#GSL016',
    ecode: '#GSL016',
    name: 'Shishir Bidgar',
    email: 'shishir.bidgar@grattitude.in',
    designation: 'Assistant Manager',
    department: 'Business Development',
    vertical: 'Growth & Revenue',
    level: 2,
    role: 'Employee',
    reportingManagerId: '#GSLP01',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL017',
    ecode: '#GSL017',
    name: 'Shravani Mhetar',
    email: 'shravani.mhetar@grattitude.in',
    designation: 'Assistant Manager',
    department: 'Business Development',
    vertical: 'Growth & Revenue',
    level: 2,
    role: 'Employee',
    reportingManagerId: '#GSLP01',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL021',
    ecode: '#GSL021',
    name: 'Bhupesh Mastud',
    email: 'bhupesh.mastud@grattitude.in',
    designation: 'Project Engineer',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 1,
    role: 'Employee',
    reportingManagerId: '#GSL004',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL023',
    ecode: '#GSL023',
    name: 'Tanvi Ganorkar',
    email: 'tanvi.ganorkar@grattitude.in',
    designation: 'Senior Analyst',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 2,
    role: 'Employee',
    reportingManagerId: 'GSLP04',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSL024',
    ecode: '#GSL024',
    name: 'Vinayak Swami',
    email: 'vinayak.swami@grattitude.in',
    designation: 'Project Engineer',
    department: 'Engineering',
    vertical: 'Corporate Shared Services',
    level: 1,
    role: 'Employee',
    reportingManagerId: '#GSL004',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: true,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: '#GSLP01',
    ecode: '#GSLP01',
    name: 'Akshay Pahade',
    email: 'akshay.pahade@grattitude.in',
    designation: 'Managing Patner',
    department: 'Executive Administration',
    vertical: 'Strategic Advisory',
    level: 5,
    role: 'CEO',
    reportingManagerId: '',
    dateOfJoining: '2024-04-01',
    status: 'Active',
    isManager: true,
    hasCrmAccess: true,
    isAssociate: false,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: 'GSL000',
    ecode: 'GSL000',
    name: 'Tanisha Godha',
    email: 'tanisha.godha@grattitude.in',
    designation: 'Business & Operations Analyst',
    department: 'Engineering',
    vertical: 'Growth & Revenue',
    level: 0,
    role: 'Employee',
    reportingManagerId: '#GSLP01',
    dateOfJoining: '2025-04-01',
    status: 'Active',
    isManager: false,
    hasCrmAccess: false,
    isAssociate: false,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
  {
    id: 'GSLP04',
    ecode: 'GSLP04',
    name: 'Anindita Roy',
    email: 'anindita.roy@grattitude.in',
    designation: 'Operations Head',
    department: 'Operations',
    vertical: 'Strategic Advisory',
    level: 4,
    role: 'Manager',
    reportingManagerId: '#GSLP01',
    dateOfJoining: '2024-06-01',
    status: 'Active',
    isManager: true,
    hasCrmAccess: false,
    isAssociate: false,
    isAccountsStaff: false,
    mustChangePassword: true,
    passwordHash: DEFAULT_EMPLOYEE_PASSWORD,
    updatedAt: '2026-11-04T00:00:00.000Z',
    ...EMPTY_PROFILE_DETAILS,
  },
];

export const SEED_INTERN_ROADMAPS: PerformInternRoadmap[] = [
  {
    id: 'ROADMAP-Engineering',
    department: 'Engineering',
    isTemplate: true,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        stageNumber: 1,
        title: 'Orientation & Setup',
        description: 'Complete local environment setup, repository access, architecture walkthrough, and Git/CI workflow standards.',
        deliverables: [
          'Configure IDE, Docker/Node toolchains, and access repositories',
          'Complete Security & Code Hygiene workshop',
          'Submit first documentation PR through standard code review',
        ],
        completed: false,
      },
      {
        stageNumber: 2,
        title: 'Bug Remediation',
        description: 'Diagnose and resolve triaged low-to-medium severity defects across core modules with unit tests.',
        deliverables: [
          'Resolve 5 triaged bug tickets from sprint backlog',
          'Write automated regression unit tests (>=85% coverage on diffs)',
          'Shadow production release verification with L3 mentor',
        ],
        completed: false,
      },
      {
        stageNumber: 3,
        title: 'Milestone Ownership',
        description: 'Take end-to-end ownership of a scoped feature component from technical spec to staging deployment.',
        deliverables: [
          'Author concise technical specification & API contract',
          'Build, test, and pass QA verification on first pass',
          'Demo feature at bi-weekly Engineering Sprint Review',
        ],
        completed: false,
      },
      {
        stageNumber: 4,
        title: 'Capstone Project',
        description: 'Deliver a production-ready capstone initiative solving an operational or product scalability challenge.',
        deliverables: [
          'End-to-end architecture, implementation, and telemetry setup',
          'Operational runbook and handover documentation',
          'Final Capstone Defense presentation to Department Manager',
        ],
        completed: false,
      },
    ],
  },
  {
    id: 'ROADMAP-Marketing',
    department: 'Marketing',
    isTemplate: true,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        stageNumber: 1,
        title: 'Orientation & Setup',
        description: 'Master brand voice guidelines, ICP personas, analytics stack, and content calendar workflows.',
        deliverables: [
          'Complete Brand Architecture & Positioning certification',
          'Audit 10 competitor collateral pieces and present summary',
          'Set up campaign tracking & UTM taxonomy templates',
        ],
        completed: false,
      },
      {
        stageNumber: 2,
        title: 'Bug Remediation',
        description: 'Audit existing landing pages, SEO metadata, and nurture sequences to fix conversion bottlenecks.',
        deliverables: [
          'Fix broken links, meta descriptions, and copy gaps across 15 pages',
          'Optimize 3 underperforming email nurture drip templates',
          'Standardize CRM lead source attribution tags',
        ],
        completed: false,
      },
      {
        stageNumber: 3,
        title: 'Milestone Ownership',
        description: 'Own and execute a targeted multi-channel demand generation micro-campaign.',
        deliverables: [
          'Draft campaign brief, creative assets, and distribution schedule',
          'Launch campaign across LinkedIn, email, and web channels',
          'Publish post-campaign conversion & CPL attribution report',
        ],
        completed: false,
      },
      {
        stageNumber: 4,
        title: 'Capstone Project',
        description: 'Design and execute a comprehensive GTM launch playbook or high-converting pillar asset.',
        deliverables: [
          'Produce flagship whitepaper / webinar funnel end-to-end',
          'Generate measurable MQL pipeline contribution',
          'Present ROI analysis to Marketing Leadership',
        ],
        completed: false,
      },
    ],
  },
  {
    id: 'ROADMAP-Operations',
    department: 'Operations',
    isTemplate: true,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        stageNumber: 1,
        title: 'Orientation & Setup',
        description: 'Understand corporate SOPs, vendor workflows, SLA trackers, and compliance governance.',
        deliverables: [
          'Complete HRMS, Procurement, and Audit workflow walkthroughs',
          'Map 3 core internal operational processes in flow diagrams',
          'Shadow daily cross-functional operations standup',
        ],
        completed: false,
      },
      {
        stageNumber: 2,
        title: 'Bug Remediation',
        description: 'Reconcile data discrepancies, clear backlog tickets, and fix documentation gaps.',
        deliverables: [
          'Reconcile 100% of pending vendor/asset inventory records',
          'Resolve 15 internal service desk operational requests within SLA',
          'Update outdated SOP checklists with zero compliance errors',
        ],
        completed: false,
      },
      {
        stageNumber: 3,
        title: 'Milestone Ownership',
        description: 'Independently manage a recurring weekly/monthly operational reporting and SLA cycle.',
        deliverables: [
          'Automate weekly department SLA compliance dashboard',
          'Coordinate cross-team monthly audit readiness review',
          'Reduce process turnaround time by at least 10%',
        ],
        completed: false,
      },
      {
        stageNumber: 4,
        title: 'Capstone Project',
        description: 'Re-engineer an operational workflow to eliminate manual bottlenecks and improve audit accuracy.',
        deliverables: [
          'Process optimization blueprint with before/after time study',
          'Rollout revised workflow & train stakeholder teams',
          'Executive readout on annualized efficiency gains',
        ],
        completed: false,
      },
    ],
  },
  {
    id: 'ROADMAP-Business Development',
    department: 'Business Development',
    isTemplate: true,
    updatedAt: new Date().toISOString(),
    stages: [
      {
        stageNumber: 1,
        title: 'Orientation & Setup',
        description: 'Learn enterprise value proposition, discovery call frameworks, objection handling, and Connect CRM.',
        deliverables: [
          'Pass mock discovery & pitch certification with Sales Manager',
          'Build target account list of 50 qualified enterprise prospects',
          'Master Connect CRM stage hygiene and activity logging rules',
        ],
        completed: false,
      },
      {
        stageNumber: 2,
        title: 'Bug Remediation',
        description: 'Cleanse dormant CRM records, re-engage stalled leads, and refine outreach cadences.',
        deliverables: [
          'Enrich and validate contact data for 100 pipeline records',
          'Execute re-engagement sequence on 25 dormant leads',
          'Document top 5 prospect objections with refined rebuttal scripts',
        ],
        completed: false,
      },
      {
        stageNumber: 3,
        title: 'Milestone Ownership',
        description: 'Own full outbound prospecting and qualification cycle to book discovery meetings.',
        deliverables: [
          'Execute multi-touch outbound cadence (Calls + Emails)',
          'Qualify and book 8 discovery meetings for Senior Reps',
          'Maintain 100% same-day CRM activity logging accuracy',
        ],
        completed: false,
      },
      {
        stageNumber: 4,
        title: 'Capstone Project',
        description: 'Develop a vertical-specific outbound playbook and co-lead a deal through Proposal stage.',
        deliverables: [
          'Author vertical market penetration playbook',
          'Co-present product discovery & proposal deck on live opportunity',
          'Final commercial pipeline presentation to Leadership',
        ],
        completed: false,
      },
    ],
  },
];

export const SEED_SHOWUP_POLICY: ShowupPolicyConfig = {
  id: 'default_policy',
  shiftStart: '09:30',
  shiftEnd: '18:30',
  standardHours: 8.0,
  graceCutoff: '10:05',
  lateMarksPerDeduction: 3,
  lateDeductionDays: 0.5,
  halfDayMinHours: 4.0,
  fullDayMinHours: 8.0,
  elAdvanceNoticeDays: 5,
  clQuotaPerYear: 12,
  slQuotaPerYear: 12,
  elQuotaPerYear: 18,
  optionalHolidaysPerYear: 4,
  wfhRemoteDaysPerMonth: 4,
  compOffApplyWindowDays: 2,
  compOffValidityDays: 30,
  maternityQuotaDays: 180,
  paternityQuotaDays: 15,
  compOffQuotaDays: 0,
  lwpQuotaDays: 90,
  updatedAt: new Date().toISOString(),
};

export const SEED_ADDITIONAL_LEAVE_TYPES: AdditionalLeaveTypeConfig[] = [
  {
    id: 'AL_MATERNITY',
    code: 'Maternity',
    name: 'Maternity Leave',
    description: 'Statutory paid maternity leave under the Maternity Benefit Act.',
    annualAllocationDays: 180,
    eligibilityRule: 'Eligible female employees as per statutory norms.',
    requiresApproval: true,
    allowCarryForward: false,
    isActive: true,
    updatedAt: '2026-11-04T00:00:00.000Z',
  },
  {
    id: 'AL_PATERNITY',
    code: 'Paternity',
    name: 'Paternity Leave',
    description: 'Paid paternity leave for new fathers within 6 months of childbirth.',
    annualAllocationDays: 15,
    eligibilityRule: 'Confirmed male employees upon childbirth.',
    requiresApproval: true,
    allowCarryForward: false,
    isActive: true,
    updatedAt: '2026-11-04T00:00:00.000Z',
  },
  {
    id: 'AL_OPTIONAL',
    code: 'Optional',
    name: 'Optional / Restricted Holiday',
    description: 'Elective festival or regional holidays selected from the corporate list.',
    annualAllocationDays: 4,
    eligibilityRule: 'All active employees (max 4 per calendar year).',
    requiresApproval: true,
    allowCarryForward: false,
    isActive: true,
    updatedAt: '2026-11-04T00:00:00.000Z',
  },
  {
    id: 'AL_SPECIAL',
    code: 'Special Leave',
    name: 'Marriage / Special Company-Approved Leave',
    description: 'Special company-approved leave for marriage or exceptional events.',
    annualAllocationDays: 5,
    eligibilityRule: 'Confirmed employees with prior HR & Manager approval.',
    requiresApproval: true,
    allowCarryForward: false,
    isActive: true,
    updatedAt: '2026-11-04T00:00:00.000Z',
  },
  {
    id: 'AL_LWP',
    code: 'LWP',
    name: 'Leave Without Pay (LWP)',
    description: 'Approved unpaid leave when paid leave balances are exhausted.',
    annualAllocationDays: 90,
    eligibilityRule: 'Subject to Reporting Manager and HR approval.',
    requiresApproval: true,
    allowCarryForward: false,
    isActive: true,
    updatedAt: '2026-11-04T00:00:00.000Z',
  },
];

export const SEED_SHOWUP_HOLIDAYS: Array<{
  id: string;
  date: string;
  name: string;
  type: 'General' | 'Restricted';
}> = [
  { id: 'hol_2026-04-03', date: '2026-04-03', name: 'Good Friday', type: 'Restricted' },
  { id: 'hol_2026-04-14', date: '2026-04-14', name: 'Dr. Ambedkar Jayanti', type: 'Restricted' },
  { id: 'hol_2026-05-01', date: '2026-05-01', name: 'Maharashtra Day', type: 'General' },
  { id: 'hol_2026-07-16', date: '2026-07-16', name: 'Rath Yatra', type: 'Restricted' },
  { id: 'hol_2026-08-15', date: '2026-08-15', name: 'Independence Day / Parsi New Year (Shahenshahi)', type: 'General' },
  { id: 'hol_2026-08-25', date: '2026-08-25', name: 'Eid e Milad', type: 'Restricted' },
  { id: 'hol_2026-08-26', date: '2026-08-26', name: 'Onam', type: 'Restricted' },
  { id: 'hol_2026-08-28', date: '2026-08-28', name: 'Raksha Bandhan', type: 'Restricted' },
  { id: 'hol_2026-09-04', date: '2026-09-04', name: 'Janmashtami', type: 'Restricted' },
  { id: 'hol_2026-09-14', date: '2026-09-14', name: 'Ganesh Chaturthi', type: 'General' },
  { id: 'hol_2026-09-25', date: '2026-09-25', name: 'Anant Chaturdashi', type: 'Restricted' },
  { id: 'hol_2026-10-02', date: '2026-10-02', name: 'Mahatma Gandhi Jayanti', type: 'General' },
  { id: 'hol_2026-10-19', date: '2026-10-19', name: 'Maha Navami', type: 'Restricted' },
  { id: 'hol_2026-10-20', date: '2026-10-20', name: 'Dasara', type: 'General' },
  { id: 'hol_2026-11-09', date: '2026-11-09', name: 'Diwali Holiday', type: 'General' },
  { id: 'hol_2026-11-10', date: '2026-11-10', name: 'Diwali (Bali Pratipada)', type: 'Restricted' },
  { id: 'hol_2026-11-11', date: '2026-11-11', name: 'Bhai Duj', type: 'Restricted' },
  { id: 'hol_2026-11-20', date: '2026-11-20', name: 'Devuthani Ekadashi', type: 'Restricted' },
  { id: 'hol_2026-11-24', date: '2026-11-24', name: 'Guru Nanak Jayanti', type: 'Restricted' },
  { id: 'hol_2026-12-25', date: '2026-12-25', name: 'Christmas', type: 'General' },
  { id: 'hol_2027-01-01', date: '2027-01-01', name: "New Year's Day", type: 'Restricted' },
  { id: 'hol_2027-01-15', date: '2027-01-15', name: 'Makar Sankranti', type: 'Restricted' },
  { id: 'hol_2027-01-26', date: '2027-01-26', name: 'Republic Day', type: 'General' },
  { id: 'hol_2027-02-19', date: '2027-02-19', name: 'Shivaji Maharaj Jayanti', type: 'Restricted' },
  { id: 'hol_2027-03-22', date: '2027-03-22', name: 'Holi', type: 'General' },
  { id: 'hol_2027-03-26', date: '2027-03-26', name: 'Good Friday', type: 'Restricted' },
];

export const SEED_COMPENSATION_LOCK: CompensationLockConfig = {
  id: 'global_lock',
  mode: 'unlocked',
  selectiveModeType: 'blacklist',
  selectedEmployeeIds: [],
  lockMessage:
    'Compensation, CTC structure, and statutory banking details are restricted by Corporate HR Policy during active appraisal calibration.',
  updatedBy: 'EMP-001',
  updatedAt: new Date().toISOString(),
};

export const SEED_PERFORM_LOCK: PerformLockConfig = {
  id: 'perform_lock',
  mode: 'unlocked',
  selectiveModeType: 'blacklist',
  selectedEmployeeIds: [],
  lockMessage:
    'The Perform (KPI Appraisal & OKR) module is currently locked by Corporate HR & Executive Administration during cycle freeze.',
  updatedBy: 'EMP-001',
  updatedAt: new Date().toISOString(),
};

export const SEED_GRADE_CONFIG: PerformGradeConfig = {
  id: 'grade_cutoffs',
  cutoffs: {
    APlus: 90,
    A: 80,
    B: 70,
    C: 60,
  },
  updatedAt: new Date().toISOString(),
};

export const SEED_QUARTERLY_WEIGHTAGE_CONFIG: PerformQuarterlyWeightageConfig = {
  id: 'quarterly_weightage',
  Q1: 25,
  Q2: 25,
  Q3: 25,
  Q4: 25,
  updatedBy: 'Corporate Super Admin',
  updatedAt: new Date().toISOString(),
};

export const SEED_FISCAL_SETTINGS: FiscalSettings = {
  id: 'fiscal_settings',
  fiscalYear: 'FY 2026-27',
  quarter: 'Q1',
  updatedAt: new Date().toISOString(),
  updatedBy: 'EMP-001',
};

export const STANDARD_DEPARTMENTS = [
  'Buildings and Facility',
  'Products and Processes',
  'Central Function',
  'Enterprise and Portfolios',
] as const;

export const SEED_DEFAULT_FORM_FIELDS: DynamicFormField[] = [
  {
    id: 'fld_ecode',
    key: 'ecode',
    label: 'Employee Code (E-Code)',
    section: 'Identity',
    type: 'text',
    required: true,
    placeholder: 'e.g. #GSL025',
    isSystem: true,
    order: 1,
  },
  {
    id: 'fld_name',
    key: 'name',
    label: 'Full Legal Name',
    section: 'Identity',
    type: 'text',
    required: true,
    placeholder: 'e.g. Aarav Mehta',
    isSystem: true,
    order: 2,
  },
  {
    id: 'fld_email',
    key: 'email',
    label: 'Official Email / Username',
    section: 'Identity',
    type: 'email',
    required: true,
    placeholder: 'firstname.lastname@grattitude.in',
    isSystem: true,
    order: 3,
  },
  {
    id: 'fld_designation',
    key: 'designation',
    label: 'Designation / Job Title',
    section: 'Job Details',
    type: 'text',
    required: true,
    placeholder: 'e.g. Senior Engineering Specialist',
    isSystem: true,
    order: 4,
  },
  {
    id: 'fld_department',
    key: 'department',
    label: 'Department',
    section: 'Job Details',
    type: 'select',
    required: true,
    options: [...STANDARD_DEPARTMENTS],
    isSystem: true,
    order: 5,
  },
  {
    id: 'fld_doj',
    key: 'dateOfJoining',
    label: 'Date of Joining',
    section: 'Job Details',
    type: 'date',
    required: true,
    isSystem: true,
    order: 7,
  },
  {
    id: 'fld_crm',
    key: 'hasCrmAccess',
    label: 'Grant Connect (CRM) Pipeline Access',
    section: 'Access Flags',
    type: 'boolean',
    required: false,
    isSystem: true,
    order: 8,
  },
  {
    id: 'fld_is_manager',
    key: 'isManager',
    label: 'Designate as People Manager (Direct Reports)',
    section: 'Access Flags',
    type: 'boolean',
    required: false,
    isSystem: true,
    order: 9,
  },
  {
    id: 'fld_blood_group',
    key: 'bloodGroup',
    label: 'Blood Group',
    section: 'Custom Attributes',
    type: 'select',
    required: false,
    options: ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'],
    isSystem: false,
    order: 10,
  },
  {
    id: 'fld_tshirt_size',
    key: 'merchandiseSize',
    label: 'Corporate Kit Size',
    section: 'Custom Attributes',
    type: 'select',
    required: false,
    options: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
    isSystem: false,
    order: 11,
  },
];

const BOOTSTRAP_FLAG_KEY = 'gs_enterprise_bootstrapped_v1';

export async function initializeSeedData(): Promise<void> {
  const deletedDocs = getDeletedDocsMap();

  // 0. Ensure all 14 core Grattitude Synergy employees (EMP-001 + 13 GSL* employees)
  //    and their Auth credentials exist in local persistent storage on every device/browser.
  for (const seedEmp of SEED_INITIAL_EMPLOYEES) {
    if (deletedDocs[`employees:${seedEmp.id}`]) continue;

    const defaultPwd =
      seedEmp.id === 'EMP-001' ? DEFAULT_ADMIN_PASSWORD : DEFAULT_EMPLOYEE_PASSWORD;

    AuthEngine.ensureBootstrapAdminAuth(seedEmp.id, seedEmp.email, defaultPwd, {
      skipCloudPush: true,
    });

    const existingEmp = await FirestoreEngine.getDocument<Employee>('employees', seedEmp.id);
    if (!existingEmp) {
      await FirestoreEngine.setDocument('employees', seedEmp.id, seedEmp, {
        skipCloudPush: true,
      });
    } else if (
      seedEmp.id === '#GSL014' &&
      !existingEmp.shiftConfig &&
      seedEmp.shiftConfig
    ) {
      await FirestoreEngine.setDocument(
        'employees',
        seedEmp.id,
        {
          ...existingEmp,
          personal: {
            ...existingEmp.personal,
            dateOfBirth: existingEmp.personal?.dateOfBirth || seedEmp.personal.dateOfBirth,
          },
          shiftConfig: seedEmp.shiftConfig,
          shiftHistory: seedEmp.shiftHistory,
        },
        { skipCloudPush: true }
      );
    }

    const existingBalance = await FirestoreEngine.getDocument(
      'showup_leave_balances',
      seedEmp.id
    );
    if (!existingBalance) {
      await FirestoreEngine.setDocument(
        'showup_leave_balances',
        seedEmp.id,
        {
          id: seedEmp.id,
          employeeId: seedEmp.id,
          balances: {
            EL: 1.5,
            CSL: 1.0,
            CL: SEED_SHOWUP_POLICY.clQuotaPerYear ?? 12,
            SL: SEED_SHOWUP_POLICY.slQuotaPerYear ?? 12,
            Optional: SEED_SHOWUP_POLICY.optionalHolidaysPerYear ?? 4,
            Maternity: SEED_SHOWUP_POLICY.maternityQuotaDays ?? 180,
            Paternity: SEED_SHOWUP_POLICY.paternityQuotaDays ?? 15,
            'Special Leave': 5,
            LWP: SEED_SHOWUP_POLICY.lwpQuotaDays ?? 90,
          },
          elOpeningBalance: 0,
          elMonthlyCredits: 1.5,
          elCarriedForward: 0,
          elLapsedAtYearEnd: 0,
          elUsed: 0,
          elAvailable: 1.5,
          cslOpeningBalance: 0,
          cslMonthlyCredits: 0,
          cslUsed: 0,
          cslLateDeductions: 0,
          cslLapsedAtYearEnd: 0,
          cslAvailable: 0,
          lastAccruedMonth: new Date().toISOString().slice(0, 7),
          lastYearEndProcessed: new Date().getFullYear(),
          lateMarksCount: 0,
          lateLeaveDeducted: 0,
          transactions: [
            {
              id: `tx_init_el_${seedEmp.id}`,
              employeeId: seedEmp.id,
              employeeName: seedEmp.name,
              section: 'EL',
              leaveType: 'EL',
              transactionType: 'MONTHLY_CREDIT',
              amount: 1.5,
              balanceAfter: 1.5,
              effectiveDate: `${new Date().toISOString().slice(0, 7)}-01`,
              monthKey: new Date().toISOString().slice(0, 7),
              remark: `Automated monthly EL accrual (+1.5 EL for ${new Date().toISOString().slice(0, 7)})`,
              createdBy: 'HRMS Accrual Engine',
              createdAt: '2026-11-01T00:00:00.000Z',
            },
          ],
          updatedAt: '2026-11-04T00:00:00.000Z',
        },
        { skipCloudPush: true }
      );
    }
  }

  // Ensure default Additional Leave Types (AL) exist in showup_additional_leave_types
  const existingAlTypes = await FirestoreEngine.getCollection('showup_additional_leave_types');
  if (existingAlTypes.length === 0) {
    for (const alType of SEED_ADDITIONAL_LEAVE_TYPES) {
      await FirestoreEngine.setDocument(
        'showup_additional_leave_types',
        alType.id,
        alType,
        { skipCloudPush: true }
      );
    }
  }

  // Ensure default_policy in showup_policy has standardHours = 8.0 (8 mandatory working hours)
  const existingPolicyDoc = await FirestoreEngine.getDocument<ShowupPolicyConfig>(
    'showup_policy',
    'default_policy'
  );
  if (existingPolicyDoc && existingPolicyDoc.standardHours === 9) {
    await FirestoreEngine.setDocument(
      'showup_policy',
      'default_policy',
      {
        ...existingPolicyDoc,
        standardHours: 8.0,
        halfDayMinHours: 4.0,
        fullDayMinHours: 8.0,
      },
      { skipCloudPush: true }
    );
  }

  // Ensure Grattitude Accounts profile (ACC-001) & its Admin-controlled access config exist
  const deletedMap = getDeletedDocsMap();
  if (!deletedMap['employees:ACC-001']) {
    const existingAccEmp = await FirestoreEngine.getDocument<Employee>(
      'employees',
      'ACC-001'
    );
    if (!existingAccEmp) {
      await FirestoreEngine.setDocument(
        'employees',
        SEED_ACCOUNTS_EMPLOYEE.id,
        SEED_ACCOUNTS_EMPLOYEE,
        { skipCloudPush: true }
      );
      AuthEngine.ensureBootstrapAdminAuth(
        SEED_ACCOUNTS_EMPLOYEE.id,
        SEED_ACCOUNTS_EMPLOYEE.email,
        DEFAULT_ACCOUNTS_PASSWORD,
        { skipCloudPush: true }
      );
    }
  }
  const existingAccAccess =
    await FirestoreEngine.getDocument<GrattitudeAccountsAccessConfig>(
      'app_settings',
      'grattitude_accounts_access'
    );
  if (!existingAccAccess) {
    await FirestoreEngine.setDocument(
      'app_settings',
      'grattitude_accounts_access',
      SEED_GRATTITUDE_ACCOUNTS_ACCESS,
      { skipCloudPush: true }
    );
  }

  // Ensure Prachi Jaiswal (#GSL001) profile & auth credentials exist
  if (!deletedMap['employees:#GSL001']) {
    const existingPrachi = await FirestoreEngine.getDocument<Employee>(
      'employees',
      '#GSL001'
    );
    if (!existingPrachi) {
      await FirestoreEngine.setDocument(
        'employees',
        SEED_PRACHI_EMPLOYEE.id,
        SEED_PRACHI_EMPLOYEE,
        { skipCloudPush: true }
      );
      AuthEngine.ensureBootstrapAdminAuth(
        SEED_PRACHI_EMPLOYEE.id,
        SEED_PRACHI_EMPLOYEE.email,
        DEFAULT_EMPLOYEE_PASSWORD,
        { skipCloudPush: true }
      );
    }
  }

  // Apply finalized employee leave balances (2026-12) once per device/database
  const FINALIZED_BALANCES_KEY = 'gs_finalized_leave_balances_2026_12_v3';
  if (localStorage.getItem(FINALIZED_BALANCES_KEY) !== 'applied') {
    const nowIso = new Date().toISOString();
    const effDate = '2026-12-04';
    const currMonth = new Date().toISOString().slice(0, 7);
    const allEmps = await FirestoreEngine.getCollection<Employee>('employees');
    const norm = (s?: string) => (s || '').trim().toUpperCase().replace(/^#/, '');

    for (const row of FINALIZED_EMPLOYEE_LEAVE_BALANCES_2026_12) {
      const matchedEmp = allEmps.find(
        (e) =>
          (e.name || '').trim().toLowerCase() ===
            row.employeeName.trim().toLowerCase() ||
          norm(e.id) === norm(row.employeeId) ||
          norm(e.ecode) === norm(row.ecode) ||
          norm(e.id) === norm(row.ecode)
      );
      const targetId = matchedEmp?.id || row.employeeId;
      const targetEcode = matchedEmp?.ecode || row.ecode;

      const existingOpening = await FirestoreEngine.getDocument<any>(
        'showup_opening_leave_balances',
        `opening_${targetId}`
      );
      const existingBal = await FirestoreEngine.getDocument<any>(
        'showup_leave_balances',
        targetId
      );

      const carryForward = row.alAfterDeduction >= 0 ? row.alAfterDeduction : 0;
      const leavesDeducted =
        row.alAfterDeduction < 0 ? Math.abs(row.alAfterDeduction) : 0;

      const alMap: Record<string, number> = {
        Maternity: 180,
        Paternity: 15,
        Optional: 4,
        'Special Leave': 5,
        LWP: 90,
        ...(existingOpening?.openingAL || {}),
        'Carryforward Leaves': carryForward,
        'Leaves Deducted': leavesDeducted,
        'Additional Leaves': row.alAfterDeduction,
      };

      await FirestoreEngine.setDocument(
        'showup_opening_leave_balances',
        `opening_${targetId}`,
        {
          id: `opening_${targetId}`,
          employeeId: targetId,
          employeeName: row.employeeName,
          employeeEcode: targetEcode,
          openingEL: row.el,
          openingCSL: row.cl,
          openingAL: alMap,
          effectiveDate: effDate,
          remark: 'Finalized Leave Balance Update (Dec 2026)',
          addedBy: 'Corporate Super Admin',
          addedById: 'EMP-001',
          addedAt: existingOpening?.addedAt || nowIso,
          updatedAt: nowIso,
        },
        { skipCloudPush: true }
      );

      const prevTx = (existingBal?.transactions || []).filter(
        (t: any) =>
          t?.transactionType !== 'OPENING_BALANCE' &&
          t?.id !== `tx_open_cf_el_${targetId}` &&
          !(t?.section === 'CSL' && t?.transactionType === 'MONTHLY_CREDIT')
      );

      await FirestoreEngine.setDocument(
        'showup_leave_balances',
        targetId,
        {
          ...(existingBal || {}),
          id: targetId,
          employeeId: targetId,
          balances: {
            ...(existingBal?.balances || {}),
            ...alMap,
            EL: row.el,
            CSL: row.cl,
          },
          elOpeningBalance: row.el,
          elMonthlyCredits: 0,
          elCarriedForward: 0,
          elUsed: 0,
          elAvailable: row.el,
          cslOpeningBalance: row.cl,
          cslMonthlyCredits: 0,
          cslUsed: 0,
          cslAvailable: row.cl,
          lastAccruedMonth: currMonth,
          lateMarksCount: 0,
          lateLeaveDeducted: 0,
          transactions: [
            {
              id: `tx_open_el_${targetId}`,
              employeeId: targetId,
              employeeName: row.employeeName,
              section: 'EL',
              leaveType: 'EL',
              transactionType: 'OPENING_BALANCE',
              amount: row.el,
              balanceAfter: row.el,
              effectiveDate: effDate,
              remark: 'Finalized EL Balance Update (Dec 2026)',
              createdBy: 'Corporate Super Admin',
              createdAt: nowIso,
            },
            {
              id: `tx_open_csl_${targetId}`,
              employeeId: targetId,
              employeeName: row.employeeName,
              section: 'CSL',
              leaveType: 'CSL',
              transactionType: 'OPENING_BALANCE',
              amount: row.cl,
              balanceAfter: row.cl,
              effectiveDate: effDate,
              remark: 'Finalized CL/CSL Balance Update (Dec 2026)',
              createdBy: 'Corporate Super Admin',
              createdAt: nowIso,
            },
            ...prevTx,
          ],
          updatedAt: nowIso,
        },
        { skipCloudPush: true }
      );
    }

    localStorage.setItem(FINALIZED_BALANCES_KEY, 'applied');
  }

  // Migrate all existing Perform module KPI records from FY 2025-26 -> FY 2026-27
  // Preserves 100% of targets, weightages, employee assignments, actuals, scores, and comments.
  const PERFORM_FY_MIGRATION_KEY = 'gs_perform_fy_2025_26_to_2026_27_v1';
  if (localStorage.getItem(PERFORM_FY_MIGRATION_KEY) !== 'applied') {
    const nowIso = new Date().toISOString();

    // 1. Migrate perform_scorecards (both assigned sheets & Admin drafts)
    const allScorecards = await FirestoreEngine.getCollection<any>('perform_scorecards');
    for (const sc of allScorecards) {
      if (
        sc &&
        (sc.fiscalYear === 'FY 2025-26' ||
          sc.fiscalYear === '2025-26' ||
          String(sc.id || '').includes('FY 2025-26'))
      ) {
        const newId = String(sc.id).replace(/FY 2025-26/g, 'FY 2026-27');
        const alreadyExistsAtTarget =
          newId !== sc.id
            ? await FirestoreEngine.getDocument('perform_scorecards', newId)
            : null;
        if (!alreadyExistsAtTarget) {
          const migrated = {
            ...sc,
            id: newId,
            fiscalYear: 'FY 2026-27',
            updatedAt: sc.updatedAt || nowIso,
          };
          await FirestoreEngine.setDocument('perform_scorecards', newId, migrated, {
            skipCloudPush: true,
          });
        }
        if (newId !== sc.id) {
          await FirestoreEngine.deleteDocument('perform_scorecards', sc.id);
        }
      }
    }

    // 2. Migrate perform_comments scorecard references
    const allComments = await FirestoreEngine.getCollection<any>('perform_comments');
    for (const c of allComments) {
      if (c && String(c.scorecardId || '').includes('FY 2025-26')) {
        await FirestoreEngine.setDocument(
          'perform_comments',
          c.id,
          {
            ...c,
            scorecardId: String(c.scorecardId).replace(/FY 2025-26/g, 'FY 2026-27'),
          },
          { skipCloudPush: true }
        );
      }
    }

    // 3. Migrate perform_tasks, perform_training_plans, perform_meetings if tagged FY 2025-26
    for (const col of ['perform_tasks', 'perform_training_plans', 'perform_meetings']) {
      const docs = await FirestoreEngine.getCollection<any>(col);
      for (const d of docs) {
        if (d && (d.fiscalYear === 'FY 2025-26' || d.fiscalYear === '2025-26')) {
          await FirestoreEngine.setDocument(
            col,
            d.id,
            {
              ...d,
              fiscalYear: 'FY 2026-27',
              updatedAt: d.updatedAt || nowIso,
            },
            { skipCloudPush: true }
          );
        }
      }
    }

    // 4. Update active fiscal_settings from FY 2025-26 -> FY 2026-27
    const activeFiscal = await FirestoreEngine.getDocument<FiscalSettings>(
      'app_settings',
      'fiscal_settings'
    );
    if (!activeFiscal || activeFiscal.fiscalYear === 'FY 2025-26') {
      await FirestoreEngine.setDocument(
        'app_settings',
        'fiscal_settings',
        {
          id: 'fiscal_settings',
          fiscalYear: 'FY 2026-27',
          quarter: activeFiscal?.quarter || 'Q1',
          updatedAt: nowIso,
          updatedBy: 'EMP-001',
        },
        { skipCloudPush: true }
      );
    }
    try {
      const localFiscalRaw = localStorage.getItem('gs_active_fiscal_context_v1');
      if (localFiscalRaw) {
        const parsed = JSON.parse(localFiscalRaw);
        if (parsed?.fiscalYear === 'FY 2025-26') {
          localStorage.setItem(
            'gs_active_fiscal_context_v1',
            JSON.stringify({ ...parsed, fiscalYear: 'FY 2026-27' })
          );
        }
      }
    } catch {
      // Ignore storage error
    }

    localStorage.setItem(PERFORM_FY_MIGRATION_KEY, 'applied');
  }

  // Ensure quarterly_weightage config exists in perform_config
  const existingQuarterlyWeightage =
    await FirestoreEngine.getDocument<PerformQuarterlyWeightageConfig>(
      'perform_config',
      'quarterly_weightage'
    );
  if (!existingQuarterlyWeightage) {
    await FirestoreEngine.setDocument(
      'perform_config',
      'quarterly_weightage',
      SEED_QUARTERLY_WEIGHTAGE_CONFIG,
      { skipCloudPush: true }
    );
  }

  // Remove any previously allocated monthly CSL credits from every employee's leave balance quota
  const allLeaveBalances = await FirestoreEngine.getCollection<any>('showup_leave_balances');
  for (const bal of allLeaveBalances) {
    const hasMonthlyCslTx = Array.isArray(bal.transactions) &&
      bal.transactions.some((t: any) => t?.section === 'CSL' && t?.transactionType === 'MONTHLY_CREDIT');
    if ((bal.cslMonthlyCredits ?? 0) > 0 || hasMonthlyCslTx) {
      const cleanedTx = Array.isArray(bal.transactions)
        ? bal.transactions.filter(
            (t: any) => !(t?.section === 'CSL' && t?.transactionType === 'MONTHLY_CREDIT')
          )
        : [];
      const nextCsl = Math.max(
        0,
        Math.round(
          ((bal.cslOpeningBalance ?? 0) -
            (bal.cslUsed ?? 0) -
            (bal.lateLeaveDeducted ?? 0)) *
            100
        ) / 100
      );
      await FirestoreEngine.setDocument(
        'showup_leave_balances',
        bal.id,
        {
          ...bal,
          balances: {
            ...(bal.balances || {}),
            CSL: nextCsl,
          },
          cslMonthlyCredits: 0,
          cslAvailable: nextCsl,
          transactions: cleanedTx,
          updatedAt: new Date().toISOString(),
        },
        { skipCloudPush: true }
      );
    }
  }

  // Synchronize with Central Cloud Database & Local Server to pull any new employees or password updates
  await synchronizeWithCentralDatabase();

  const alreadyBootstrapped = localStorage.getItem(BOOTSTRAP_FLAG_KEY);
  if (alreadyBootstrapped === 'true') {
    return;
  }

  // 1. Seed 75 Master KPIs (perform_kpi_masters)
  const existingKpis = await FirestoreEngine.getCollection('perform_kpi_masters');
  if (existingKpis.length === 0) {
    for (const kpi of KPI_MASTER_SEED) {
      await FirestoreEngine.setDocument('perform_kpi_masters', kpi.id, kpi, {
        skipCloudPush: true,
      });
    }
  }

  // 2. Seed Perform Grade Config & Perform Lock Config (perform_config)
  const existingGradeCfg = await FirestoreEngine.getDocument('perform_config', 'grade_cutoffs');
  if (!existingGradeCfg) {
    await FirestoreEngine.setDocument('perform_config', 'grade_cutoffs', SEED_GRADE_CONFIG, {
      skipCloudPush: true,
    });
  }
  const existingPerformLock = await FirestoreEngine.getDocument('perform_config', 'perform_lock');
  if (!existingPerformLock) {
    await FirestoreEngine.setDocument('perform_config', 'perform_lock', SEED_PERFORM_LOCK, {
      skipCloudPush: true,
    });
  }

  // 3. Seed 4 Department Intern Roadmaps (perform_intern_roadmaps)
  const existingRoadmaps = await FirestoreEngine.getCollection('perform_intern_roadmaps');
  if (existingRoadmaps.length === 0) {
    for (const roadmap of SEED_INTERN_ROADMAPS) {
      await FirestoreEngine.setDocument('perform_intern_roadmaps', roadmap.id, roadmap, {
        skipCloudPush: true,
      });
    }
  }

  // 4. Seed Show Up HRMS Policy (showup_policy)
  const existingPolicy = await FirestoreEngine.getDocument('showup_policy', 'default_policy');
  if (!existingPolicy) {
    await FirestoreEngine.setDocument('showup_policy', 'default_policy', SEED_SHOWUP_POLICY, {
      skipCloudPush: true,
    });
  }

  // 5. Seed Compensation Lock Config (showup_compensation_lock)
  const existingLock = await FirestoreEngine.getDocument(
    'showup_compensation_lock',
    'global_lock'
  );
  if (!existingLock) {
    await FirestoreEngine.setDocument(
      'showup_compensation_lock',
      'global_lock',
      SEED_COMPENSATION_LOCK,
      { skipCloudPush: true }
    );
  }

  // 6. Seed App Settings (fiscal_settings & employee_form_schema)
  const existingFiscal = await FirestoreEngine.getDocument('app_settings', 'fiscal_settings');
  if (!existingFiscal) {
    await FirestoreEngine.setDocument('app_settings', 'fiscal_settings', SEED_FISCAL_SETTINGS, {
      skipCloudPush: true,
    });
  }

  const existingFormSchema = await FirestoreEngine.getDocument(
    'app_settings',
    'employee_form_schema'
  );
  if (!existingFormSchema) {
    await FirestoreEngine.setDocument(
      'app_settings',
      'employee_form_schema',
      {
        id: 'employee_form_schema',
        fields: SEED_DEFAULT_FORM_FIELDS,
        updatedAt: new Date().toISOString(),
      },
      { skipCloudPush: true }
    );
  }

  localStorage.setItem(BOOTSTRAP_FLAG_KEY, 'true');
  // Run cloud sync in background so the portal renders immediately from local cache
  // and streams live cloud updates seamlessly into subscribed views.
  void synchronizeWithCentralDatabase();
}
