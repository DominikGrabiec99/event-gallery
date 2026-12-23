import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { StatusNotice } from "@/components/ui/status-notice";
import type { ModerationStatus } from "@/lib/validation/moderation";
import { LoadOlderButton } from "./load-older-button";

const EMPTY_TITLES: Record<ModerationStatus, string> = {
  pending: "Nic nie czeka na akceptację",
  visible: "Nie ma tu jeszcze niczego widocznego dla gości",
  hidden: "Nic nie jest ukryte",
};

/** Wspólna część list moderacji: komunikat, pusty stan i starsze pozycje. */
export function ModerationBody({
  status,
  notice,
  isEmpty,
  olderHref,
  children,
}: {
  status: ModerationStatus;
  notice: string | null;
  isEmpty: boolean;
  olderHref: string | null;
  children: React.ReactNode;
}) {
  return (
    <>
      <StatusNotice>{notice}</StatusNotice>
      {isEmpty ? (
        <Empty className="flex-none border bg-background">
          <EmptyHeader>
            <EmptyTitle>{EMPTY_TITLES[status]}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        children
      )}
      {olderHref && <LoadOlderButton href={olderHref} />}
    </>
  );
}
