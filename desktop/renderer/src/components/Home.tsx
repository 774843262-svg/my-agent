import { useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { Logo } from "./Logo";

const GREETINGS: readonly MessageKey[] = ["homeGreeting1", "homeGreeting2", "homeGreeting3"];

export function Home({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)] ?? "homeGreeting1");
  return (
    <main className="home">
      <Logo size={46} />
      <h1 className="home__title">{t(greeting)}</h1>
      <div className="home__composer">{children}</div>
    </main>
  );
}
