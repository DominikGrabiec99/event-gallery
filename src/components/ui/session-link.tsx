import { ADMIN_SESSION_MESSAGE } from "@/lib/api/admin-session";

/** Przy komunikacie o wygasłej sesji: logowanie bez utraty otwartej strony. */
export function SessionLink({ message }: { message: unknown }) {
  if (message !== ADMIN_SESSION_MESSAGE) return null;
  return (
    <a
      href="/admin"
      target="_blank"
      rel="noopener"
      className="flex min-h-11 w-fit items-center font-medium text-foreground underline underline-offset-4"
    >
      Zaloguj się w nowej karcie
    </a>
  );
}
