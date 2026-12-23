"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Pole hasła z przyciskiem „pokaż / ukryj”. */
export function PasswordInput(
  props: Omit<React.ComponentProps<"input">, "type">,
) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="flex gap-2">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label="Pokaż hasło"
        aria-pressed={visible}
        onClick={() => setVisible((value) => !value)}
      >
        <Icon aria-hidden />
      </Button>
    </div>
  );
}
