import Link from "next/link";

export function PrivacyLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center self-center text-sm text-muted-foreground underline underline-offset-4"
    >
      Twoje zdjęcia i dane
    </Link>
  );
}
