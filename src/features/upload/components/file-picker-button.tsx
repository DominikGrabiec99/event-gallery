"use client";

import { ImagePlus } from "lucide-react";
import { useId } from "react";
import { buttonVariants } from "@/components/ui/button";
import { useEarlyInput } from "@/lib/hooks/use-early-input";
import { cn } from "@/lib/utils/cn";
import { useUploads } from "../upload-context";

/**
 * Przycisk wyboru zdjęć i filmów: etykieta połączona z ukrytym (ale dostępnym
 * z klawiatury) polem pliku, bo tylko bezpośrednie kliknięcie otwiera galerię telefonu.
 */
export function FilePickerButton({
  children,
  variant = "default",
  className,
  onPicked,
}: {
  children: React.ReactNode;
  variant?: "default" | "outline";
  className?: string;
  onPicked?: () => void;
}) {
  const id = useId();
  const { addFiles } = useUploads();

  function pick(element: HTMLInputElement) {
    if (element.files?.length) {
      void addFiles(element.files);
      onPicked?.();
    }
    element.value = "";
  }
  const input = useEarlyInput<HTMLInputElement>(pick);

  return (
    <>
      <input
        id={id}
        ref={input}
        type="file"
        accept="image/*,video/*"
        multiple
        className="peer sr-only"
        onChange={(event) => pick(event.target)}
      />
      <label
        htmlFor={id}
        className={cn(
          buttonVariants({ variant, size: "lg" }),
          "w-full cursor-pointer peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
          className,
        )}
      >
        <ImagePlus aria-hidden />
        {children}
      </label>
    </>
  );
}
