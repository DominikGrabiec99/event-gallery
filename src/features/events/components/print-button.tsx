"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PrintButton({
  children = "Drukuj",
  onClick = () => window.print(),
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button type="button" {...props} onClick={onClick}>
      <Printer aria-hidden />
      {children}
    </Button>
  );
}
