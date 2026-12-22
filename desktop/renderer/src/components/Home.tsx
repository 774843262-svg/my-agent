import { BookOpen, Bug, Clock, FileText, FlaskConical, NotebookPen, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useI18n } from "../i18n/I18nContext";
import type { MessageKey } from "../i18n/messages";
import { Logo } from "./Logo";

const GREETINGS: readonly MessageKey[] = ["homeGreeting1", "homeGreeting2", "homeGreeting3"];
const CHIPS: readonly { icon: LucideIcon; label: MessageKey; text: MessageKey }[] = [
  { icon: BookOpen, label: "chipExplain", text: "chipExplainText" },
  { icon: FlaskConical, label: "chipTest", text: "chipTestText" },
  { icon: Bug, label: "chipBug", text: "chipBugText" },
  { icon: FileText, label: "chipDocs", text: "chipDocsText" },
  { icon: Clock, label: "chipRemind", text: "chipRemindText" },
  { icon: NotebookPen, label: "chipRemember", text: "chipRememberText" },
];

export function Home({ children, onExample }: { children: ReactNode; onExample(text: string): void }) {
  const { t } = useI18n();
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)] ?? "homeGreeting1");
  return (
    <main className="home">
      <Logo size={46} />
      <h1 className="home__title">{t(greeting)}</h1>
      <div className="home__composer">{children}</div>
      <div className="home__chips">
        {CHIPS.map(({ icon: Icon, label, text }) => (
          <button key={label} type="button" className="chip" onClick={() => onExample(t(text))}><Icon size={15} aria-hidden />{t(label)}</button>
        ))}
      </div>
    </main>
  );
}
