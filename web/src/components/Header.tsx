import { useState } from "react";
import type { SessionStats } from "../../../server/src/shared/protocol.ts";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import { NATIVE_COMMANDS, runNativeCommand } from "../nativeCommands.ts";
import { IconHelp, IconPanelLeft, IconPanelRight, IconX } from "./icons.tsx";
import { ChatMenu } from "./ChatMenu.tsx";
import { ChatSettingsPopover } from "./ChatSettingsPopover.tsx";
import { CommandsDialog } from "./CommandsDialog.tsx";

function ContextMeter({ stats }: { stats: SessionStats }) {
  const pct = stats.contextUsage?.percent ?? null;
  const r = 8;
  const c = 2 * Math.PI * r;
  const shown = pct === null ? 0 : Math.min(100, Math.max(0, pct));
  const tone = shown >= 85 ? "text-rose" : shown >= 65 ? "text-accent" : "text-sage";
  const cost = stats.cost > 0 ? ` · $${stats.cost.toFixed(2)}` : "";
  const label =
    pct === null
      ? `context unknown${cost}`
      : `context ${Math.round(shown)}% (${(stats.contextUsage?.tokens ?? 0).toLocaleString()} / ${(stats.contextUsage?.contextWindow ?? 0).toLocaleString()} tokens)${cost}`;
  return (
    <span className="flex items-center gap-1.5" title={label}>
      <svg width="20" height="20" viewBox="0 0 20 20" className="-rotate-90">
        <circle cx="10" cy="10" r={r} fill="none" stroke="var(--color-surface3)" strokeWidth="2.5" />
        <circle
          cx="10"
          cy="10"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (shown / 100) * c}
          className={`${tone} transition-all duration-500`}
        />
      </svg>
      <span className="hidden text-[11px] tabular-nums text-faint md:inline">{pct === null ? "—" : `${Math.round(shown)}%`}</span>
    </span>
  );
}

export function Header() {
  const { leftOpen, rightOpen, toggleLeft, toggleRight, activeChatId, liveChats, views, history, appView, setAppView } = useLounge();
  const [commandsOpen, setCommandsOpen] = useState(false);
  const view = activeChatId ? views[activeChatId] : null;
  const isLive = !!activeChatId && liveChats.some((c) => c.chatId === activeChatId);

  const title =
    appView === "knowledge"
      ? "Knowledge"
      : appView === "schedules"
        ? "Schedules"
        : appView === "settings"
          ? "Settings"
          : appView === "skills"
            ? "Skills"
            : appView === "specialists"
              ? "Specialists"
            : appView === "memory"
            ? "Memory"
            : appView === "system"
              ? "System"
              : (view?.title ?? view?.sessionName ?? history?.summary.title ?? "New chat");
  const running = view?.running ?? false;

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-edge bg-base/85 px-3 backdrop-blur-xl">
      {!leftOpen && (
        <button onClick={toggleLeft} className="icon-btn" title="open sidebar">
          <IconPanelLeft size={17} />
        </button>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {appView === "chats" && (
          <button
            onClick={() => setCommandsOpen(true)}
            className="icon-btn h-7 w-7 shrink-0"
            title="commands & shortcuts"
          >
            <IconHelp size={16} />
          </button>
        )}
        <h1 className="truncate text-[13.5px] font-medium tracking-[-0.005em] text-ink">{title}</h1>
        {running && (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent">
            <span className="h-1 w-1 rounded-full bg-accent dot-pulse" />
            working
          </span>
        )}
        {view?.status && (
          <span className="hidden max-w-[300px] truncate text-[11px] text-faint lg:inline">{view.status}</span>
        )}
      </div>

      {view?.stats && <ContextMeter stats={view.stats} />}
      {view?.model && (
        <span className="chip hidden sm:inline-flex" title="model · thinking">
          <span className="h-1.5 w-1.5 rounded-full bg-sage" />
          {view.model.name ?? view.model.id}
          {view.thinkingLevel && view.thinkingLevel !== "off" ? ` · ${view.thinkingLevel}` : ""}
        </span>
      )}
      {appView === "chats" && isLive && activeChatId && <ChatSettingsPopover chatId={activeChatId} />}
      {(view || history) && appView === "chats" && <ChatMenu variant={view ? "live" : "history"} />}
      {appView !== "chats" && (
        <button onClick={() => setAppView("chats")} className="icon-btn" title="back to chat">
          <IconX size={17} />
        </button>
      )}
      {appView === "chats" && (
        <button
          onClick={toggleRight}
          className={`icon-btn ${rightOpen ? "text-muted" : ""}`}
          title="workspace files"
        >
          <IconPanelRight size={17} />
        </button>
      )}
      {commandsOpen && (
        <CommandsDialog
          chatId={isLive && activeChatId ? activeChatId : null}
          onClose={() => setCommandsOpen(false)}
          onRun={(name, source) => {
            if (!activeChatId || !isLive) {
              useLounge.getState().toast("Open a live chat to use commands");
              setCommandsOpen(false);
              return;
            }
            if (source === "lounge") {
              const def = NATIVE_COMMANDS.find((c) => c.name === name);
              if (def?.takesArgs) useLounge.getState().insertCommand(activeChatId, `/${name} `);
              else void runNativeCommand(activeChatId, name, "");
            } else {
              useLounge.getState().noteCommandSent(activeChatId);
              wsSend({ t: "prompt", chatId: activeChatId, message: `/${name}` });
            }
            setCommandsOpen(false);
          }}
        />
      )}
    </header>
  );
}
