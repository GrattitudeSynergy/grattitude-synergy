import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Network,
  Users,
  Search,
  ChevronDown,
  ChevronRight,
  Building2,
  ShieldAlert,
  ShieldCheck,
  Maximize2,
  Minimize2,
  GitBranch,
  ListTree,
  Mail,
  Phone,
  MapPin,
  Calendar,
  Edit3,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Scan,
  Move,
} from 'lucide-react';
import {
  Card,
  Button,
  Badge,
  Modal,
  EmptyState,
} from '../components/DesignSystem';
import { PermissionsService } from '../services/permissionsService';
import { STANDARD_DEPARTMENTS } from '../seedData';
import type { Employee } from '../types';

interface OrgNode {
  employee: Employee;
  children: OrgNode[];
  depth: number;
  totalDescendants: number;
}

interface OrgStructureTreeProps {
  currentEmployee: Employee;
  employees: Employee[];
  onEditEmployee?: (emp: Employee) => void;
}

const ROLE_ACCENT_BAR: Record<string, string> = {
  CEO: 'bg-neutral-900',
  Admin: 'bg-sky-600',
  Manager: 'bg-emerald-600',
  Advisor: 'bg-amber-500',
  Employee: 'bg-neutral-400',
  Intern: 'bg-neutral-300',
  Accounts: 'bg-indigo-600',
};

const ROLE_BADGE_VARIANT: Record<
  string,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  CEO: 'neutral',
  Admin: 'info',
  Manager: 'success',
  Advisor: 'warning',
  Employee: 'neutral',
  Intern: 'neutral',
  Accounts: 'info',
};

function getInitials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export const OrgStructureTree: React.FC<OrgStructureTreeProps> = ({
  currentEmployee,
  employees,
  onEditEmployee,
}) => {
  const canView = PermissionsService.isAdminOrCEO(currentEmployee);
  const isAdmin = PermissionsService.isAdmin(currentEmployee);

  const [viewMode, setViewMode] = useState<'diagram' | 'hierarchy'>('diagram');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [selectedEmp, setSelectedEmp] = useState<Employee | null>(null);

  // Interactive Canvas Zoom & Pan State
  const [zoom, setZoom] = useState<number>(0.9);
  const [isPanning, setIsPanning] = useState(false);
  const [contentSize, setContentSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const treeContentRef = useRef<HTMLDivElement | null>(null);
  const panStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(null);

  const clampZoom = (z: number) => Math.min(1.5, Math.max(0.3, Math.round(z * 100) / 100));
  const handleZoomIn = () => setZoom((z) => clampZoom(z + 0.1));
  const handleZoomOut = () => setZoom((z) => clampZoom(z - 0.1));
  const handleZoomReset = () => setZoom(1);

  const handleFitToScreen = useCallback(() => {
    const vp = viewportRef.current;
    const content = treeContentRef.current;
    if (!vp || !content) return;
    const naturalW = content.scrollWidth;
    const naturalH = content.scrollHeight;
    if (naturalW <= 0 || naturalH <= 0) return;
    const availW = Math.max(200, vp.clientWidth - 48);
    const availH = Math.max(200, vp.clientHeight - 48);
    const fitScale = Math.min(availW / naturalW, availH / naturalH, 1);
    setZoom(clampZoom(fitScale));
    vp.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const el = treeContentRef.current;
    if (!el || viewMode !== 'diagram') return;
    const measure = () => {
      setContentSize({ w: el.scrollWidth, h: el.scrollHeight });
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [viewMode, collapsedIds, employees, search, deptFilter, includeInactive]);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('[data-org-card="true"]')) return;
    const vp = viewportRef.current;
    if (!vp) return;
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    };
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isPanning || !panStartRef.current || !viewportRef.current) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    viewportRef.current.scrollLeft = panStartRef.current.scrollLeft - dx;
    viewportRef.current.scrollTop = panStartRef.current.scrollTop - dy;
  };

  const handleCanvasMouseUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.08 : -0.08;
      setZoom((z) => clampZoom(z + delta));
    }
  };

  const visibleEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (e.role === 'Accounts' || e.id === 'ACC-001') return false;
      if (!includeInactive && (e.status === 'Inactive' || e.status === 'Exited')) {
        return false;
      }
      return true;
    });
  }, [employees, includeInactive]);

  // Build normalized lookup & reporting tree
  const { roots, maxDepth, managersCount, employeeById } = useMemo(() => {
    const byNormKey = new Map<string, Employee>();
    const byId = new Map<string, Employee>();
    visibleEmployees.forEach((emp) => {
      byId.set(emp.id, emp);
      const nid = PermissionsService.normalizeEmpId(emp.id);
      const nec = PermissionsService.normalizeEmpId(emp.ecode);
      if (nid) byNormKey.set(nid, emp);
      if (nec) byNormKey.set(nec, emp);
    });

    const childrenMap = new Map<string, Employee[]>();
    const rootEmps: Employee[] = [];

    visibleEmployees.forEach((emp) => {
      const mgrNorm = PermissionsService.normalizeEmpId(emp.reportingManagerId);
      const mgr = mgrNorm ? byNormKey.get(mgrNorm) : undefined;
      if (mgr && mgr.id !== emp.id) {
        const list = childrenMap.get(mgr.id) || [];
        list.push(emp);
        childrenMap.set(mgr.id, list);
      } else {
        rootEmps.push(emp);
      }
    });

    const sortEmployees = (list: Employee[]) =>
      [...list].sort((a, b) => {
        if (a.role === 'CEO' && b.role !== 'CEO') return -1;
        if (b.role === 'CEO' && a.role !== 'CEO') return 1;
        if (b.level !== a.level) return b.level - a.level;
        return a.name.localeCompare(b.name);
      });

    let deepest = 0;
    const visited = new Set<string>();

    const buildNode = (emp: Employee, depth: number): OrgNode => {
      visited.add(emp.id);
      if (depth + 1 > deepest) deepest = depth + 1;
      const rawChildren = sortEmployees(childrenMap.get(emp.id) || []);
      const childNodes: OrgNode[] = [];
      let descendants = 0;
      for (const child of rawChildren) {
        if (visited.has(child.id)) continue; // cycle guard
        const built = buildNode(child, depth + 1);
        childNodes.push(built);
        descendants += 1 + built.totalDescendants;
      }
      return {
        employee: emp,
        children: childNodes,
        depth,
        totalDescendants: descendants,
      };
    };

    const builtRoots = sortEmployees(rootEmps)
      .filter((r) => !visited.has(r.id))
      .map((r) => buildNode(r, 0));

    // Attach any disconnected cycle members as roots so nobody is ever dropped
    visibleEmployees.forEach((emp) => {
      if (!visited.has(emp.id)) {
        builtRoots.push(buildNode(emp, 0));
      }
    });

    const mgrCount = visibleEmployees.filter(
      (e) => (childrenMap.get(e.id)?.length || 0) > 0
    ).length;

    return {
      roots: builtRoots,
      maxDepth: deepest,
      managersCount: mgrCount,
      employeeById: byId,
    };
  }, [visibleEmployees]);

  // Determine search/department matching IDs and ancestor paths
  const { matchingIds, hasFilter } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const active = q !== '' || deptFilter !== 'ALL';
    if (!active) return { matchingIds: new Set<string>(), hasFilter: false };
    const matched = new Set<string>();
    visibleEmployees.forEach((e) => {
      const matchesDept = deptFilter === 'ALL' || e.department === deptFilter;
      const matchesQuery =
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.ecode.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q);
      if (matchesDept && matchesQuery) {
        matched.add(e.id);
      }
    });
    return { matchingIds: matched, hasFilter: true };
  }, [search, deptFilter, visibleEmployees]);

  // Filter tree to keep matching nodes + their ancestors
  const filteredRoots = useMemo(() => {
    if (!hasFilter) return roots;
    const prune = (node: OrgNode): OrgNode | null => {
      const keptChildren = node.children
        .map(prune)
        .filter((n): n is OrgNode => n !== null);
      if (matchingIds.has(node.employee.id) || keptChildren.length > 0) {
        return { ...node, children: keptChildren };
      }
      return null;
    };
    return roots.map(prune).filter((n): n is OrgNode => n !== null);
  }, [roots, hasFilter, matchingIds]);

  const toggleCollapse = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAll = () => setCollapsedIds({});
  const collapseAll = () => {
    const next: Record<string, boolean> = {};
    const collect = (node: OrgNode) => {
      if (node.children.length > 0 && node.depth >= 0) {
        next[node.employee.id] = true;
      }
      node.children.forEach(collect);
    };
    roots.forEach(collect);
    setCollapsedIds(next);
  };

  if (!canView) {
    return (
      <Card
        title="Access Restricted — Admin & CEO Only"
        subtitle="Organisation Structure is strictly restricted to Admin and CEO users."
      >
        <div className="p-6 flex items-center gap-3 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl text-xs font-medium">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>
            You do not have permission to view the Organisation Structure diagram.
          </span>
        </div>
      </Card>
    );
  }

  // Recursive Proper Org-Chart Tree Diagram Node (non-wrapping siblings with crisp orthogonal connectors)
  const renderDiagramNode = (node: OrgNode) => {
    const emp = node.employee;
    const hasChildren = node.children.length > 0;
    const isCollapsed = !hasFilter && Boolean(collapsedIds[emp.id]);
    const isHighlighted = hasFilter && matchingIds.has(emp.id);
    const effRole = PermissionsService.getEffectiveRole(emp);
    const accent = ROLE_ACCENT_BAR[effRole] || 'bg-neutral-400';

    return (
      <div key={emp.id} className="flex flex-col items-center shrink-0">
        {/* Node Card */}
        <div
          data-org-card="true"
          onClick={() => setSelectedEmp(emp)}
          className={`group relative w-56 bg-white rounded-xl border transition-all cursor-pointer overflow-hidden shadow-xs hover:shadow-md ${
            isHighlighted
              ? 'border-sky-500 ring-2 ring-sky-500/25'
              : 'border-neutral-200 hover:border-neutral-400'
          }`}
        >
          <div className={`h-1.5 w-full ${accent}`} />
          <div className="p-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-neutral-900 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {getInitials(emp.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-neutral-900 truncate">
                  {emp.name}
                </div>
                <div className="text-[11px] text-neutral-600 truncate">
                  {emp.designation}
                </div>
              </div>
            </div>

            <div className="mt-2 pt-2 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-1">
              <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-neutral-100 text-neutral-700 border border-neutral-200 rounded">
                {emp.ecode}
              </span>
              <Badge
                variant={ROLE_BADGE_VARIANT[effRole] || 'neutral'}
                className="text-[10px] px-1.5 py-0"
              >
                {effRole} • L{emp.level}
              </Badge>
            </div>

            <div className="mt-1.5 text-[10px] text-neutral-500 flex items-center gap-1 truncate">
              <Building2 className="w-3 h-3 shrink-0 text-neutral-400" />
              <span className="truncate">{emp.department || 'Unassigned'}</span>
            </div>
          </div>

          {hasChildren && (
            <button
              type="button"
              onClick={(e) => toggleCollapse(emp.id, e)}
              className="w-full px-3 py-1.5 bg-neutral-50 hover:bg-neutral-100 border-t border-neutral-200 flex items-center justify-between text-[10px] font-bold text-neutral-700 transition-colors cursor-pointer"
            >
              <span>
                {node.children.length} direct report
                {node.children.length === 1 ? '' : 's'}
                {node.totalDescendants > node.children.length
                  ? ` (${node.totalDescendants} total)`
                  : ''}
              </span>
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 text-neutral-500" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-neutral-500" />
              )}
            </button>
          )}
        </div>

        {/* Children Branch with True Orthogonal Tree Connectors */}
        {hasChildren && !isCollapsed && (
          <div className="flex flex-col items-center">
            {/* Vertical stem down from parent */}
            <div className="w-0.5 h-6 bg-neutral-300" />

            {/* Non-wrapping horizontal sibling row */}
            <div className="flex flex-nowrap items-start">
              {node.children.map((child, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === node.children.length - 1;
                const isOnly = node.children.length === 1;
                return (
                  <div
                    key={child.employee.id}
                    className="flex flex-col items-center relative px-3"
                  >
                    {/* Top horizontal connector + vertical drop to child */}
                    <div className="relative w-full h-6 flex justify-center">
                      {!isOnly && (
                        <>
                          {!isFirst && (
                            <div className="absolute top-0 left-0 right-1/2 h-0.5 bg-neutral-300" />
                          )}
                          {!isLast && (
                            <div className="absolute top-0 left-1/2 right-0 h-0.5 bg-neutral-300" />
                          )}
                        </>
                      )}
                      <div className="w-0.5 h-full bg-neutral-300" />
                    </div>
                    {renderDiagramNode(child)}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Recursive Indented Hierarchy Tree Node
  const renderHierarchyNode = (node: OrgNode) => {
    const emp = node.employee;
    const hasChildren = node.children.length > 0;
    const isCollapsed = !hasFilter && Boolean(collapsedIds[emp.id]);
    const isHighlighted = hasFilter && matchingIds.has(emp.id);
    const effRole = PermissionsService.getEffectiveRole(emp);

    return (
      <div key={emp.id} className="space-y-1.5">
        <div
          onClick={() => setSelectedEmp(emp)}
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-white rounded-lg border transition-colors cursor-pointer ${
            isHighlighted
              ? 'border-sky-500 bg-sky-50/40'
              : 'border-neutral-200 hover:border-neutral-400 hover:bg-neutral-50/70'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => toggleCollapse(emp.id, e)}
                className="p-1 rounded hover:bg-neutral-200/70 text-neutral-600 cursor-pointer"
                aria-label="Toggle branch"
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-5.5 inline-block" />
            )}

            <div className="w-8 h-8 rounded-lg bg-neutral-900 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
              {getInitials(emp.name)}
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-neutral-900">
                  {emp.name}
                </span>
                <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-neutral-100 text-neutral-700 border border-neutral-200 rounded">
                  {emp.ecode}
                </span>
                <Badge
                  variant={ROLE_BADGE_VARIANT[effRole] || 'neutral'}
                  className="text-[10px] px-1.5 py-0"
                >
                  {effRole} • L{emp.level}
                </Badge>
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                {emp.designation} • {emp.department || 'Unassigned'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            {hasChildren && (
              <span className="px-2 py-0.5 rounded-md bg-neutral-100 border border-neutral-200 font-mono font-semibold text-neutral-700">
                {node.children.length} direct • {node.totalDescendants} team
              </span>
            )}
            <span className="text-xs font-semibold text-sky-700 hover:underline">
              Details
            </span>
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div className="ml-5 pl-4 border-l-2 border-neutral-200 space-y-1.5">
            {node.children.map(renderHierarchyNode)}
          </div>
        )}
      </div>
    );
  };

  const selectedManager = selectedEmp?.reportingManagerId
    ? employeeById.get(selectedEmp.reportingManagerId) ||
      employees.find(
        (e) =>
          PermissionsService.normalizeEmpId(e.id) ===
            PermissionsService.normalizeEmpId(selectedEmp.reportingManagerId) ||
          PermissionsService.normalizeEmpId(e.ecode) ===
            PermissionsService.normalizeEmpId(selectedEmp.reportingManagerId)
      )
    : null;

  const selectedDirectReports = selectedEmp
    ? PermissionsService.getDirectReports(selectedEmp, visibleEmployees)
    : [];

  return (
    <div className="space-y-5">
      {/* Header & KPI Strip */}
      <div className="bg-white border border-neutral-200 rounded-xl shadow-2xs overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 bg-neutral-50/70 border-b border-neutral-200">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-neutral-900 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Network className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-neutral-900 tracking-tight">
                  Organisation Structure
                </h2>
                <Badge variant="neutral">
                  <ShieldCheck className="w-3 h-3 text-neutral-600" />
                  Admin &amp; CEO Only
                </Badge>
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                Live reporting tree diagram generated directly from the Employee Directory. Click any employee card to inspect details.
              </p>
            </div>
          </div>

          {/* View Mode Toggle + Expand/Collapse */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-neutral-300 bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setViewMode('diagram')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  viewMode === 'diagram'
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                Tree Diagram
              </button>
              <button
                type="button"
                onClick={() => setViewMode('hierarchy')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  viewMode === 'hierarchy'
                    ? 'bg-neutral-900 text-white'
                    : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
                }`}
              >
                <ListTree className="w-3.5 h-3.5" />
                Hierarchy List
              </button>
            </div>

            <Button
              size="xs"
              variant="outline"
              icon={<Maximize2 className="w-3 h-3" />}
              onClick={expandAll}
            >
              Expand All
            </Button>
            <Button
              size="xs"
              variant="outline"
              icon={<Minimize2 className="w-3 h-3" />}
              onClick={collapseAll}
            >
              Collapse All
            </Button>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 bg-white">
          <div className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                Total People
              </div>
              <div className="text-xl font-mono font-extrabold text-neutral-900 mt-0.5">
                {visibleEmployees.length}
              </div>
            </div>
            <Users className="w-5 h-5 text-sky-600" />
          </div>
          <div className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                People Managers
              </div>
              <div className="text-xl font-mono font-extrabold text-emerald-700 mt-0.5">
                {managersCount}
              </div>
            </div>
            <GitBranch className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                Hierarchy Depth
              </div>
              <div className="text-xl font-mono font-extrabold text-neutral-900 mt-0.5">
                {maxDepth} {maxDepth === 1 ? 'level' : 'levels'}
              </div>
            </div>
            <Network className="w-5 h-5 text-neutral-600" />
          </div>
          <div className="p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                Departments
              </div>
              <div className="text-xl font-mono font-extrabold text-amber-700 mt-0.5">
                {STANDARD_DEPARTMENTS.length}
              </div>
            </div>
            <Building2 className="w-5 h-5 text-amber-600" />
          </div>
        </div>
      </div>

      {/* Filter Bar + Tree Canvas */}
      <Card bodyClassName="p-0">
        <div className="px-5 py-3 bg-neutral-50/70 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search person, role, code..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900/10"
              />
            </div>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-semibold border border-neutral-300 rounded-lg bg-white text-neutral-800"
            >
              <option value="ALL">All Departments</option>
              {STANDARD_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            {hasFilter && (
              <Button
                size="xs"
                variant="ghost"
                icon={<X className="w-3 h-3" />}
                onClick={() => {
                  setSearch('');
                  setDeptFilter('ALL');
                }}
              >
                Reset
              </Button>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-neutral-600 cursor-pointer">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="rounded border-neutral-300"
            />
            <span>Include Inactive / Exited</span>
          </label>
        </div>

        {/* Role Legend + Zoom Controls */}
        <div className="px-5 py-2.5 bg-white border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3 text-[11px] text-neutral-600">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-neutral-500 uppercase tracking-wider text-[10px]">
              Role Legend:
            </span>
            {[
              { label: 'CEO', color: 'bg-neutral-900' },
              { label: 'Admin', color: 'bg-sky-600' },
              { label: 'Manager', color: 'bg-emerald-600' },
              { label: 'Advisor', color: 'bg-amber-500' },
              { label: 'Employee', color: 'bg-neutral-400' },
              { label: 'Intern', color: 'bg-neutral-300' },
            ].map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-xs ${item.color}`} />
                <span>{item.label}</span>
              </span>
            ))}
          </div>

          {viewMode === 'diagram' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-neutral-400 mr-1">
                <Move className="w-3 h-3" />
                Drag canvas or scroll • Ctrl+Scroll to zoom
              </span>
              <div className="inline-flex items-center rounded-lg border border-neutral-300 bg-neutral-50 p-0.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={zoom <= 0.3}
                  title="Zoom Out"
                  className="p-1.5 rounded-md text-neutral-700 hover:bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleZoomReset}
                  title="Reset to 100%"
                  className="px-2 py-1 text-[11px] font-mono font-bold text-neutral-800 hover:bg-white rounded-md cursor-pointer min-w-[48px] text-center"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={zoom >= 1.5}
                  title="Zoom In"
                  className="p-1.5 rounded-md text-neutral-700 hover:bg-white disabled:opacity-40 cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
              <Button
                size="xs"
                variant="outline"
                icon={<Scan className="w-3 h-3" />}
                onClick={handleFitToScreen}
              >
                Fit
              </Button>
              <Button
                size="xs"
                variant="ghost"
                icon={<RotateCcw className="w-3 h-3" />}
                onClick={handleZoomReset}
              >
                100%
              </Button>
            </div>
          )}
        </div>

        {/* Interactive 2D Scrollable & Zoomable Tree Canvas */}
        {filteredRoots.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No Matching Employees in Organisation Tree"
              description="Adjust your search or department filter to view the reporting hierarchy."
            />
          </div>
        ) : viewMode === 'diagram' ? (
          <div
            ref={viewportRef}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={handleCanvasMouseUp}
            onWheel={handleCanvasWheel}
            className={`relative w-full h-[68vh] min-h-[520px] overflow-auto select-none ${
              isPanning ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            style={{
              backgroundColor: '#f8fafc',
              backgroundImage:
                'radial-gradient(#cbd5e1 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            <div
              className="p-10 min-w-full min-h-full flex justify-center"
              style={{
                width:
                  contentSize.w > 0
                    ? `${Math.max(contentSize.w * zoom + 80, 900)}px`
                    : 'max-content',
                height:
                  contentSize.h > 0
                    ? `${Math.max(contentSize.h * zoom + 80, 500)}px`
                    : 'auto',
              }}
            >
              <div
                ref={treeContentRef}
                className="w-max h-max flex flex-nowrap items-start gap-12"
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top center',
                }}
              >
                {filteredRoots.map((root) => renderDiagramNode(root))}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-5 bg-neutral-50/40 min-h-[360px]">
            <div className="space-y-2.5 max-w-4xl mx-auto">
              {filteredRoots.map(renderHierarchyNode)}
            </div>
          </div>
        )}
      </Card>

      {/* Employee Quick Inspector Modal */}
      <Modal
        isOpen={Boolean(selectedEmp)}
        onClose={() => setSelectedEmp(null)}
        size="md"
        title={
          selectedEmp
            ? `${selectedEmp.name} (${selectedEmp.ecode})`
            : 'Employee Details'
        }
        subtitle={
          selectedEmp
            ? `${selectedEmp.designation} • ${selectedEmp.department}`
            : ''
        }
      >
        {selectedEmp && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={ROLE_BADGE_VARIANT[PermissionsService.getEffectiveRole(selectedEmp)] || 'neutral'}>
                {PermissionsService.getEffectiveRole(selectedEmp)} • Level {selectedEmp.level}
              </Badge>
              <Badge
                variant={selectedEmp.status === 'Active' ? 'success' : 'warning'}
              >
                {selectedEmp.status}
              </Badge>
              {selectedEmp.isManager && <Badge variant="success">People Manager</Badge>}
            </div>

            <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
              <div className="flex items-center gap-2 text-neutral-700">
                <Mail className="w-3.5 h-3.5 text-neutral-400" />
                <span className="font-mono">{selectedEmp.email}</span>
              </div>
              {selectedEmp.personal?.phone && (
                <div className="flex items-center gap-2 text-neutral-700">
                  <Phone className="w-3.5 h-3.5 text-neutral-400" />
                  <span className="font-mono">{selectedEmp.personal.phone}</span>
                </div>
              )}
              {selectedEmp.employment?.workLocation && (
                <div className="flex items-center gap-2 text-neutral-700">
                  <MapPin className="w-3.5 h-3.5 text-neutral-400" />
                  <span>{selectedEmp.employment.workLocation}</span>
                </div>
              )}
              <div className="flex items-center gap-2 text-neutral-700">
                <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                <span>Joined: {selectedEmp.dateOfJoining || '—'}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                <div className="text-[10px] font-bold uppercase text-neutral-500 mb-1">
                  Reports To
                </div>
                {selectedManager ? (
                  <button
                    type="button"
                    onClick={() => setSelectedEmp(selectedManager)}
                    className="text-left hover:underline cursor-pointer"
                  >
                    <div className="font-bold text-neutral-900">
                      {selectedManager.name} ({selectedManager.ecode})
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      {selectedManager.designation}
                    </div>
                  </button>
                ) : (
                  <div className="text-neutral-500">Top of Hierarchy</div>
                )}
              </div>

              <div className="p-3 bg-white border border-neutral-200 rounded-xl">
                <div className="text-[10px] font-bold uppercase text-neutral-500 mb-1">
                  Direct Reports ({selectedDirectReports.length})
                </div>
                {selectedDirectReports.length === 0 ? (
                  <div className="text-neutral-500">No direct reports</div>
                ) : (
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {selectedDirectReports.map((dr) => (
                      <button
                        key={dr.id}
                        type="button"
                        onClick={() => setSelectedEmp(dr)}
                        className="px-2 py-0.5 text-[11px] font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded border border-neutral-200 cursor-pointer"
                      >
                        {dr.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
              {isAdmin && onEditEmployee && (
                <Button
                  size="sm"
                  variant="outline"
                  icon={<Edit3 className="w-3.5 h-3.5" />}
                  onClick={() => {
                    const target = selectedEmp;
                    setSelectedEmp(null);
                    onEditEmployee(target);
                  }}
                >
                  Edit Employee
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                onClick={() => setSelectedEmp(null)}
              >
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
