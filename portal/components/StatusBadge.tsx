import { STATUS_LABELS, type DisplayStatus } from "@/lib/invoices";

export function StatusBadge({ status }: { status: DisplayStatus }) {
  return <span className={`badge ${status}`}>{STATUS_LABELS[status]}</span>;
}
