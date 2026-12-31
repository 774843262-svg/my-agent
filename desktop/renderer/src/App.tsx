import { Globe, PanelLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { AgentBridge, BrowserState, BuddyState, Plugins, SessionSummary, Settings } from "./bridge/types";
import { AccessMenu } from "./components/AccessMenu";
import { BrowserPane } from "./components/BrowserPane";
import { BuddyPage } from "./components/BuddyPage";
import { Composer } from "./components/Composer";
import { FolderMenu } from "./components/FolderMenu";
import { Home } from "./components/Home";
import { ModelMenu } from "./components/ModelMenu";
import { Notice } from "./components/Notice";
import { NotebookPage } from "./components/NotebookPage";
import { PluginsPage } from "./components/PluginsPage";
import { PrivacyPage } from "./components/PrivacyPage";
import type { SessionActions } from "./components/SessionRow";
import { SessionView, type FirstMessage } from "./components/SessionView";
import { FeedbackDialog } from "./components/FeedbackDialog";
import { SettingsDialog, type SettingsSection } from "./components/SettingsDialog";
import { Sidebar, type View } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { Toast } from "./components/Toast";
import { reason } from "./lib/reason";
import type { CommandId } from "./lib/commands";
import { withFiles } from "./lib/files";
import { PrefsContext, useLook } from "./hooks/usePrefs";
import { useTheme } from "./hooks/useTheme";
import { I18nProvider, useI18n } from "./i18n/I18nContext";

export function App({ bridge }: { bridge: AgentBridge }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => { void bridge.getSettings().then(setSettings); }, [bridge]);
  useTheme(settings?.appearance ?? "system");
  useLook(settings ?? undefined);

  const language = settings?.language;
  useEffect(() => {
    if (language) document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
  }, [language]);

  if (!settings) return null;
  return (
    <I18nProvider lang={settings.language}>
      <PrefsContext value={settings}><Shell bridge={bridge} settings={settings} onSettings={setSettings} /></PrefsContext>
    </I18nProvider>
  );
}

const NO_FILES: string[] = [];
const HOME_COMMANDS: readonly CommandId[] = ["file", "goal", "plan", "feedback", "permission", "model"];

interface ShellProps { bridge: AgentBridge; settings: Settings; onSettings(settings: Settings): void }

function Shell({ bridge, settings, onSettings }: ShellProps) {
  const { t, lang } = useI18n();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [view, setView] = useState<View>("chat");
  const [settingsAt, setSettingsAt] = useState<SettingsSection>();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  // 没发出的文字按会话保存，新会话用空字符串作键。
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const setDraft = useCallback((id: string, text: string) => setDrafts((all) => ({ ...all, [id]: text })), []);
  const draft = drafts[""] ?? "";
  // 附件同样按会话保存，发出后清空。
  const [attached, setAttached] = useState<Record<string, string[]>>({});
  const attach = async (id: string, folder: string, files?: File[]) => {
    const paths = await bridge.attach(folder, files);
    setAttached((all) => ({ ...all, [id]: [...new Set([...(all[id] ?? []), ...paths])] }));
  };
  const detach = (id: string, path?: string) => setAttached((all) => ({ ...all, [id]: path === undefined ? [] : (all[id] ?? []).filter((item) => item !== path) }));
  // 没做成的事要说出来，不能像没点到一样。
  const [problem, setProblem] = useState<string>();
  const report = useCallback((error: unknown) => setProblem(reason(error)), []);
  const closeProblem = useCallback(() => setProblem(undefined), []);

  const first = useRef<{ id: string; message: FirstMessage } | null>(null);
  // 首页还没有会话，计划模式先记着，建好会话再打开。
  const [planFirst, setPlanFirst] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const giveFeedback = useCallback((text: string) => { if (text) bridge.sendFeedback(text).catch(report); else setFeedback(true); }, [bridge, report]);
  const composer = useRef<HTMLTextAreaElement>(null);

  const refresh = useCallback(() => { void bridge.listSessions().then(setSessions); }, [bridge]);
  useEffect(refresh, [refresh, lang]);

  const [plugins, setPlugins] = useState<Plugins>();
  const [pluginsFailed, setPluginsFailed] = useState<string>();
  const loadPlugins = useCallback(() => bridge.getPlugins().then((next) => { setPlugins(next); setPluginsFailed(undefined); }), [bridge]);
  useEffect(() => {
    // 去系统设置里给了权限再回来，也要更新。读不出来时只是没有技能菜单，插件页会显示原因。
    const load = () => { loadPlugins().catch((error: unknown) => setPluginsFailed(reason(error))); };
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [loadPlugins]);
  const skills = plugins?.skills.filter((skill) => skill.on) ?? [];

  const current = sessions.find((session) => session.id === currentId);
  const folders = [...new Set([...(picked ? [picked] : []), ...sessions.map((session) => session.workspace)])];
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
  const [buddy, setBuddy] = useState<BuddyState>();
  const loadBuddy = useCallback(() => { bridge.getBuddy().then(setBuddy, report); }, [bridge, report]);
  const [browser, setBrowser] = useState<BrowserState>();
  const [terminal, setTerminal] = useState(false);
  const [searches, setSearches] = useState(0);
  // 应用菜单、菜单栏图标和通知都从这里进来。
  useEffect(() => {
    loadBuddy();
    bridge.getBrowser().then(setBrowser, report);
    return bridge.watch((event) => {
      if (event.type === "browser") { setBrowser(event.state); return; }
      if (event.type === "terminal") { setTerminal(event.state.open); return; }
      if (event.type === "buddy") loadBuddy();
      else if (event.view === "new") openNew();
      else if (event.view === "settings") setSettingsAt("general");
      else if (event.view === "search") { setSidebarOpen(true); setSearches((count) => count + 1); }
      else setView("buddy");
    });
  }, [bridge, loadBuddy, openNew, report]);
  const pick = async () => {
    const chosen = await bridge.pickWorkspace();
    if (chosen) setPicked(chosen);
    return chosen;
  };
  const [startError, setStartError] = useState<string>();
  const starting = useRef(false);
  const start = async (goal?: string, asked?: string) => {
    if (starting.current) return;
    starting.current = true;
    setStartError(undefined);
    const text = goal ?? asked ?? draft.trim();
    const plan = planFirst || asked !== undefined;
    const files = attached[""] ?? [];
    // 发送时就清空：之后选工作区、建会话期间打的字都算下一句。
    setDraft("", "");
    let created = false;
    try {
      const target = workspace ?? await pick();
      if (!target) return;
      const session = await bridge.createSession(target);
      if (plan) await bridge.setMode(session.id, { plan: true });
      created = true;
      setPlanFirst(false);
      first.current = { id: session.id, message: goal === undefined ? { text: withFiles(text, files) } : { goal } };
      detach("");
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
      if (!created) setDrafts((all) => ({ ...all, "": (goal === undefined ? "" : "/goal ") + text + (all[""] ?? "") }));
    }
  };
  const takeFirst = useCallback((id: string) => {
    if (first.current?.id !== id) return undefined;
    const { message } = first.current;
    first.current = null;
    return message;
  }, []);

  const inSession = view === "chat" || view === "privacy" ? current : undefined;
  const actions: SessionActions = {
    onOpen: (id) => { setCurrentId(id); setView("chat"); },
    onRename: (id, title) => { void bridge.renameSession(id, title).catch(report).then(refresh); },
    onPin: (id, pinned) => { void bridge.pinSession(id, pinned).catch(report).then(refresh); },
    onDelete: (id) => {
      bridge.deleteSession(id).then((gone) => {
        if (gone && id === currentId) openNew();
        refresh();
      }, (error: unknown) => { openNew(); setStartError(error instanceof Error ? error.message : String(error)); });
    },
  };
  const access = <AccessMenu bridge={bridge} settings={settings} onSettings={onSettings} />;
  const model = <ModelMenu bridge={bridge} settings={settings} onSettings={onSettings} onManage={() => setSettingsAt("model")} />;

  const browsing = browser?.open ?? false;
  // 窗口窄时，打开浏览器就先收起左栏，给聊天留地方。
  useEffect(() => { if (browsing && window.innerWidth < 1200) setSidebarOpen(false); }, [browsing]);
  const globe = <button type="button" className="topbar__project" aria-pressed={browsing} onClick={() => { void bridge.browse(browsing ? ":close" : ":open").catch(report); }}><Globe size={15} aria-hidden /><span>{t("browserTitle")}</span></button>;

  return (
    <div className={browsing ? "app app--browsing" : "app"}>
      {sidebarOpen ? (
        <Sidebar
          sessions={sessions}
          name={settings.name}
          avatar={settings.avatar}
          buddyName={settings.buddyName}
          unread={(buddy?.unread ?? false) && view !== "buddy"}
          searches={searches}
          currentId={currentId}
          view={view}
          onHide={() => setSidebarOpen(false)}
          onNew={openNew}
          onNewIn={(path) => { setPicked(path); openNew(); }}
          actions={actions}
          onView={setView}
          onSettings={() => setSettingsAt("general")}
        />
      ) : <div />}
      <div className="pane">
        {view !== "buddy" && <TitleBar
          session={inSession}
          tail={globe}
          actions={actions}
          sidebarOpen={sidebarOpen}
          onSidebar={() => setSidebarOpen(true)}
          onShowProject={(id) => bridge.showProject(id)}
          onBack={view === "chat" ? undefined : () => setView("chat")}
          terminal={terminal}
          onTerminal={(id) => { (terminal ? bridge.closeTerminal() : bridge.openTerminal(id)).catch(report); }}
        />}
        {view === "buddy" ? (
          <BuddyPage
            bridge={bridge}
            buddy={buddy}
            avatar={settings.avatar}
            name={settings.buddyName}
            onRename={(buddyName) => bridge.saveSettings({ buddyName }).then(onSettings)}
            tail={globe}
            lead={!sidebarOpen && <button type="button" className="iconbtn" aria-label={t("sidebarShow")} title={t("sidebarShow")} onClick={() => setSidebarOpen(true)}><PanelLeft size={16} aria-hidden /></button>}
            model={model}
            access={access}
            skills={skills}
            draft={drafts.buddy ?? ""}
            onDraft={(text) => setDraft("buddy", text)}
            files={attached.buddy ?? NO_FILES}
            onAttach={(folder, files) => attach("buddy", folder, files)}
            onDetach={(path) => detach("buddy", path)}
            onChange={loadBuddy}
            onFeedback={giveFeedback}
          />
        ) : view === "plugins" ? (
          <PluginsPage bridge={bridge} plugins={plugins} failed={pluginsFailed} onChange={loadPlugins} onUse={({ name }) => { setDraft("", `/${name} `); openNew(); }} />
        ) : view === "notebook" ? <NotebookPage bridge={bridge} workspace={current?.workspace ?? workspace} />
          : current ? (
            <SessionView
              key={current.id}
              bridge={bridge}
              session={current}
              model={model}
              settings={settings}
              onSettings={onSettings}
              onProblem={report}
              access={access}
              skills={skills}
              view={view === "privacy" ? "privacy" : "chat"}
              draft={drafts[current.id] ?? ""}
              onDraft={(text) => setDraft(current.id, text)}
              files={attached[current.id] ?? NO_FILES}
              onAttach={(files) => attach(current.id, current.workspace, files)}
              onDetach={(path) => detach(current.id, path)}
              takeFirst={takeFirst}
              terminal={terminal}
              onFeedback={giveFeedback}
              onChange={refresh}
              onNewSession={openNew}
            />
          ) : view === "privacy" ? <PrivacyPage bridge={bridge} settings={settings} onSettings={onSettings} events={null} /> : (
            <Home>
              {!settings.hasApiKey && <Notice title={t("modelsNoKey")} hint={t("homeNoKey")}><button type="button" className="btn btn--sm" onClick={() => setSettingsAt("model")}>{t("homeAddKey")}</button></Notice>}
              {startError !== undefined && <Notice bad title={t("startFailed")} detail={startError} />}
              <Composer
                ref={composer}
                value={draft}
                onChange={(text) => setDraft("", text)}
                onSend={() => { void start(); }}
                commands={HOME_COMMANDS}
                onImprove={(text) => bridge.improvePrompt(text, null)}
                planning={planFirst}
                onCommand={(id, rest) => {
                  if (id === "goal") void start(rest);
                  else if (id === "plan" && rest && rest !== "off") void start(undefined, rest);
                  else if (id === "plan") setPlanFirst(rest !== "off" && !planFirst);
                  else if (id === "feedback") giveFeedback(rest);
                }}
                model={model}
                access={access}
                skills={skills}
                files={attached[""] ?? NO_FILES}
                onAttach={async (files) => {
                  const folder = workspace ?? await pick();
                  if (folder) await attach("", folder, files);
                }}
                onDetach={(path) => detach("", path)}
                folder={<FolderMenu workspace={workspace} folders={folders} onChoose={(path) => { if (path !== workspace) detach(""); setPicked(path); }} onBrowse={() => { void pick(); }} />}
              />
            </Home>
          )}
      </div>
      {browser?.open && <BrowserPane bridge={bridge} state={browser} covered={!!settingsAt || feedback} onProblem={report} />}
      {feedback && <FeedbackDialog onSend={(text) => bridge.sendFeedback(text)} onClose={() => setFeedback(false)} />}
      {problem !== undefined && <Toast text={problem} onClose={closeProblem} />}
      {settingsAt && <SettingsDialog bridge={bridge} settings={settings} initial={settingsAt} onSaved={onSettings} onClose={() => setSettingsAt(undefined)} />}
    </div>
  );
}
