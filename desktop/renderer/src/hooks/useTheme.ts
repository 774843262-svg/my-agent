import { useEffect } from "react";
import type { Settings } from "../bridge/types";

export function useTheme(appearance: Settings["appearance"]): void {
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const system = dark.matches ? "dark" : "light";
      document.documentElement.dataset["theme"] = appearance === "system" ? system : appearance;
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [appearance]);
}
