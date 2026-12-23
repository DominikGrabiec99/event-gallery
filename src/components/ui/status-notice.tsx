import { cn } from "@/lib/utils/cn";

/** Krótkie potwierdzenie albo informacja o zmianie, ogłaszana przez czytniki ekranu. */
export function StatusNotice({
  children,
  className,
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  // Region `status` zostaje w DOM, żeby czytnik ogłosił nową treść.
  return (
    <p
      role="status"
      className={cn(
        "rounded-md bg-secondary px-4 py-2 text-center text-sm font-medium text-foreground empty:sr-only",
        className,
      )}
    >
      {children}
    </p>
  );
}
