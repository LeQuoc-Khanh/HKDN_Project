import type {
  FailureCategory,
  HttpMethod,
  OverallStatus,
  TeardownStatus,
  TestType,
  ValidationStatus,
} from "../types/contracts";

const METHOD_STYLES: Record<HttpMethod, string> = {
  GET: "bg-sky-50 text-sky-700 border-sky-200",
  POST: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PUT: "bg-amber-50 text-amber-700 border-amber-200",
  PATCH: "bg-violet-50 text-violet-700 border-violet-200",
  DELETE: "bg-rose-50 text-rose-700 border-rose-200",
};

export function MethodBadge({ method }: { method: HttpMethod }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded border px-2 py-0.5 text-[11px] font-bold tracking-wider ${METHOD_STYLES[method]}`}
    >
      {method}
    </span>
  );
}

const VALIDATION_STYLES: Record<ValidationStatus, { cls: string; label: string }> = {
  Valid: {
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    label: "Valid (Ready)",
  },
  Warning: {
    cls: "bg-amber-50 text-amber-700 border-amber-200",
    label: "Warning (Review)",
  },
  "Invalid Schema": {
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    label: "Invalid Schema",
  },
};

export function ValidationBadge({ status }: { status: ValidationStatus }) {
  const cfg = VALIDATION_STYLES[status] || VALIDATION_STYLES.Warning;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}

const TEST_TYPE_STYLES: Record<TestType, string> = {
  positive: "bg-blue-50 text-blue-700 border-blue-200",
  boundary: "bg-purple-50 text-purple-700 border-purple-200",
  negative: "bg-orange-50 text-orange-700 border-orange-200",
};

export function TestTypeBadge({ type }: { type: TestType }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold uppercase ${TEST_TYPE_STYLES[type]}`}
    >
      {type}
    </span>
  );
}

const RUN_STATUS_STYLES: Record<OverallStatus, string> = {
  PASS: "bg-emerald-100 text-emerald-800 border-emerald-300",
  FAIL: "bg-rose-100 text-rose-800 border-rose-300",
  ERROR: "bg-slate-200 text-slate-800 border-slate-300",
};

export function RunStatusBadge({ status }: { status: OverallStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${RUN_STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

const TEARDOWN_STYLES: Record<TeardownStatus, string> = {
  CLEANED: "bg-teal-50 text-teal-700 border-teal-200",
  SKIPPED: "bg-slate-100 text-slate-600 border-slate-200",
  FAILED: "bg-rose-50 text-rose-700 border-rose-200",
};

export function TeardownBadge({ status }: { status: TeardownStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium ${TEARDOWN_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

const FAILURE_CATEGORY_STYLES: Record<
  Exclude<FailureCategory, "NONE">,
  { cls: string; label: string }
> = {
  SETUP_ERROR: {
    cls: "bg-amber-100 text-amber-800 border-amber-300",
    label: "SETUP ERROR",
  },
  UNEXPECTED_FAILURE: {
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    label: "UNEXPECTED FAIL",
  },
  INTENTIONAL_INCOMPATIBILITY: {
    cls: "bg-violet-50 text-violet-700 border-violet-200",
    label: "BREAKING CHANGE",
  },
};

export function FailureCategoryBadge({ category }: { category?: FailureCategory }) {
  if (!category || category === "NONE") return null;
  const cfg = FAILURE_CATEGORY_STYLES[category];
  if (!cfg) return null;
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold tracking-wide ${cfg.cls}`}
    >
      {cfg.label}
    </span>
  );
}
