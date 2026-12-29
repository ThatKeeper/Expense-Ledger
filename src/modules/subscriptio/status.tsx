import { Ban, CircleAlert, CircleCheck, Pause, SkipForward } from "lucide-react";
import { Badge } from "@/components/ui/basics";
import type { Payment, SubscriptionStatus } from "@/types/models";

const SUB = {
  active: { tone: "pos", icon: CircleCheck, label: "Activa" }, paused: { tone: "warn", icon: Pause, label: "Pausada" },
  cancelled: { tone: "neutral", icon: Ban, label: "Cancelada" }, expired: { tone: "neg", icon: CircleAlert, label: "Vencida" },
} as const;
const PAY = {
  completed: { tone: "pos", icon: CircleCheck, label: "Completado" }, skipped: { tone: "neutral", icon: SkipForward, label: "Omitido" }, voided: { tone: "neg", icon: Ban, label: "Anulado" },
} as const;
export const STATUS_LABEL = Object.fromEntries(Object.entries(SUB).map(([k, v]) => [k, v.label])) as Record<SubscriptionStatus, string>;
export const StatusBadge = ({ status }: { status: SubscriptionStatus }) => <Badge tone={SUB[status].tone} icon={SUB[status].icon}>{SUB[status].label}</Badge>;
export const PaymentBadge = ({ status }: { status: Payment["status"] }) => <Badge tone={PAY[status].tone} icon={PAY[status].icon}>{PAY[status].label}</Badge>;
