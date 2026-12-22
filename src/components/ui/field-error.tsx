/** Komunikat błędu pod polem formularza (powiązany przez aria-describedby). */
export function FieldError({
  id,
  role,
  errors,
}: {
  id?: string;
  /** „alert”, gdy błąd pojawia się od razu po akcji i ma być ogłoszony. */
  role?: "alert";
  errors?: string[];
}) {
  if (!errors?.length) return null;
  return (
    <p id={id} role={role} className="text-sm text-destructive">
      {errors[0]}
    </p>
  );
}

/** Ogólny komunikat błędu akcji, ogłaszany przez czytniki ekranu. */
export function FormError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}
