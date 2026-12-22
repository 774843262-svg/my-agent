import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { AgentBridge, SessionSummary, Settings } from "./bridge/types";
import { Composer } from "./components/Composer";
import { EmptyState } from "./components/EmptyState";
import { Notice } from "./components/Notice";
import { NotebookPage } from "./components/NotebookPage";
import { PrivacyPage } from "./components/PrivacyPage";
import { SessionView } from "./components/SessionView";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar, type View } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { useTheme } from "./hooks/useTheme";
import { I18nProvider, useI18n } from "./i18n/I18nContext";

export function App({ bridge }: { bridge: AgentBridge }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => { void bridge.getSettings().then(setSettings); }, [bridge]);
  useTheme(settings?.appearance ?? "system");

  const language = settings?.language;
  useEffect(() => {
    if (language) document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);

  if (!settings) return null;
  return (
    <I18nProvider lang={settings.language}>
      <Shell bridge={bridge} settings={settings} onSettings={setSettings} />
    </I18nProvider>
  );
}

interface ShellProps { bridge: AgentBridge; settings: Settings; onSettings(settings: Settings): void }

function Shell({ bridge, settings, onSettings }: ShellProps) {
  const { t, lang } = useI18n();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [view, setView] = useState<View>("chat");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  // 没发出的文字按会话保存，新会话用空字符串作键。
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const setDraft = useCallback((id: string, text: string) => setDrafts((all) => ({ ...all, [id]: text })), []);
  const draft = drafts[""] ?? "";
  const first = useRef<{ id: string; text: string } | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  const refresh = useCallback(() => { void bridge.listSessions().then(setSessions); }, [bridge]);
  useEffect(refresh, [refresh, lang]);

  const current = sessions.find((session) => session.id === currentId);
  const workspace = picked ?? sessions[0]?.workspace ?? null;

  const openNew = useCallback(() => {
    setCurrentId(null);
    setView("chat");
    requestAnimationFrame(() => {
      const input = composer.current;
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    });
  }, []);
  const pick = async () => {
    const chosen = await bridge.pickWorkspace();
    if (chosen) setPicked(chosen);
    return chosen;
  };
  const [startError, setStartError] = useState<string>();
  const starting = useRef(false);
  const start = async () => {
    if (starting.current) return;
    starting.current = true;
    setStartError(undefined);
    const text = draft.trim();
    // 发送时就清空：之后选工作区、建会话期间打的字都算下一句。
    setDraft("", "");
    let created = false;
    try {
      const target = workspace ?? await pick();
      if (!target) return;
      const session = await bridge.createSession(target);
      created = true;
      first.current = { id: session.id, text };
      // 立刻切换，中间不留会丢字的空隙。
      flushSync(() => {
        setDrafts((all) => ({ ...all, "": "", [session.id]: all[""] ?? "" }));
        setSessions((list) => [session, ...list]);
        setCurrentId(session.id);
      });
    } catch (error) {
      setStartError(error instanceof Error ? error.message : String(error));
    } finally {
      starting.current = false;
      // 没选工作区或创建失败时，把原话放回输入框。
      if (!created) setDrafts((all) => ({ ...all, "": text + (all[""] ?? "") }));
    }
  };
  const takeFirst = useCallback((id: string) => {
    if (first.current?.id !== id) return undefined;
    const { text } = first.current;
    first.current = null;
    return text;
  }, []);

  const title = view === "privacy" ? t("privacyEntry") : view === "notebook" ? t("notebookEntry") : view === "settings" ? t("settingsEntry")
    : current ? current.title || t("newSession") : t("newSession");

  return (
    <div className="app">
      <TitleBar
        title={title}
        workspace={view === "settings" || view === "notebook" ? undefined : current?.workspace}
        sidebarOpen={sidebarOpen}
        onToggle={() => setSidebarOpen(!sidebarOpen)}
      />
      <div className="app__body">
        {sidebarOpen ? (
          <Sidebar
            sessions={sessions}
            currentId={currentId}
            view={view}
            onNew={openNew}
            onOpen={(id) => { setCurrentId(id); setView("chat"); }}
            onView={setView}
          />
        ) : <div />}
        {view === "settings" ? <SettingsPage bridge={bridge} settings={settings} onSaved={onSettings} />
          : view === "notebook" ? <NotebookPage bridge={bridge} workspace={current?.workspace ?? workspace} />
          : current ? (
            <SessionView
              key={current.id}
              bridge={bridge}
              session={current}
              model={settings.model}
              view={view}
              draft={drafts[current.id] ?? ""}
              onDraft={(text) => setDraft(current.id, text)}
              takeFirst={takeFirst}
              onChange={refresh}
              onNewSession={openNew}
            />
          ) : view === "privacy" ? <PrivacyPage events={null} /> : (
            <main className="main">
              <div className="main__scroll main__scroll--empty">
                <div className="main__inner">
                  <EmptyState
                    workspace={workspace}
                    onPick={() => { void pick(); }}
                    onExample={(text) => { setDraft("", text); composer.current?.focus(); }}
                  />
                </div>
              </div>
              <div className="dock">
                <div className="dock__inner">
                  {startError !== undefined && <Notice bad title={t("startFailed")} detail={startError} />}
                  <Composer
                    ref={composer}
                    value={draft}
                    onChange={(text) => setDraft("", text)}
                    onSend={() => { void start(); }}
                    workspace={workspace}
                    model={settings.model}
                  />
                </div>
              </div>
            </main>
          )}
      </div>
    </div>
  );
}
