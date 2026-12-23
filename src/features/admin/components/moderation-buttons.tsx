"use client";

import { Check, Eye, EyeOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormError } from "@/components/ui/field-error";
import { useAsyncAction } from "@/lib/hooks/use-async-action";
import type {
  ModerationAction,
  ModerationStatus,
} from "@/lib/validation/moderation";
import { cn } from "@/lib/utils/cn";

type Reversible = Exclude<ModerationAction, "delete">;

const ACTIONS: Record<ModerationStatus, Reversible[]> = {
  pending: ["approve", "hide"],
  visible: ["hide"],
  hidden: ["show"],
};

const BUTTONS = {
  approve: { label: "Zatwierdź", icon: Check },
  hide: { label: "Ukryj", icon: EyeOff },
  show: { label: "Pokaż", icon: Eye },
} as const;

/** Akcje moderacji dla zaznaczonych plików, pliku w podglądzie albo wpisu. */
export function ModerationButtons({
  status,
  placement = "card",
  disabled,
  confirm,
  onAction,
}: {
  status: ModerationStatus;
  /** `bar` = dolny pasek (duże przyciski), `viewer` = ciemne tło podglądu. */
  placement?: "card" | "bar" | "viewer";
  disabled?: boolean;
  /** Treść potwierdzenia usuwania. */
  confirm: { title: string; description: string; label: string };
  onAction: (action: ModerationAction) => Promise<void>;
}) {
  const { busy, error, run } = useAsyncAction();
  const viewer = placement === "viewer";
  const size = placement === "bar" ? "lg" : "default";

  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn(
          "flex flex-wrap gap-2",
          placement === "bar" && "*:flex-1",
        )}
      >
        {ACTIONS[status].map((action, index) => {
          const { label, icon: Icon } = BUTTONS[action];
          return (
            <Button
              key={action}
              size={size}
              variant={viewer ? "inverse" : index === 0 ? "default" : "outline"}
              disabled={disabled || busy}
              onClick={() => void run(() => onAction(action))}
            >
              <Icon aria-hidden />
              {label}
            </Button>
          );
        })}
        <ConfirmDialog
          trigger={
            <Button
              size={size}
              variant={viewer ? "inverse" : "outline"}
              className={viewer ? undefined : "text-destructive"}
              disabled={disabled || busy}
            >
              <Trash2 aria-hidden />
              Usuń
            </Button>
          }
          title={confirm.title}
          description={confirm.description}
          confirmLabel={confirm.label}
          onConfirm={() => onAction("delete")}
        />
      </div>
      <FormError>{error}</FormError>
    </div>
  );
}
