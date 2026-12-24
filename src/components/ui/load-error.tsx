import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { FormError } from "@/components/ui/field-error";
import { SessionLink } from "@/components/ui/session-link";

function RetryButton({
  onRetry,
  ...props
}: { onRetry: () => void } & React.ComponentProps<typeof Button>) {
  return (
    <Button {...props} onClick={onRetry}>
      Spróbuj ponownie
    </Button>
  );
}

/** Nie udało się wczytać listy (nie ma czego pokazać). */
export function LoadError({
  title,
  message,
  icon,
  onRetry,
}: {
  title: string;
  message: string | null;
  icon?: React.ReactNode;
  onRetry: () => void;
}) {
  return (
    <Empty className="flex-none border">
      <EmptyHeader>
        {icon && <EmptyMedia variant="icon">{icon}</EmptyMedia>}
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{message}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <SessionLink message={message} />
        <RetryButton onRetry={onRetry} />
      </EmptyContent>
    </Empty>
  );
}

/** Nie udało się odświeżyć albo doczytać listy, która ma już elementy. */
export function InlineLoadError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-4">
      <FormError>{message}</FormError>
      <RetryButton variant="outline" onRetry={onRetry} />
    </div>
  );
}
