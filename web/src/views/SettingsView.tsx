import { useEffect, useState } from "react";
import { useLounge } from "../store.ts";
import { wsSend } from "../ws.ts";
import {
  fetchAdaptiveReasoning,
  fetchSampler,
  fetchTitles,
  saveAdaptiveReasoning,
  saveSampler,
  saveTitles,
  type TitlesSettings,
} from "../api.ts";
import type {
  AdaptiveReasoningConfig,
  AdaptiveReasoningSettings,
  SamplerSettings,
  ThinkingLevel,
} from "../../../server/src/shared/protocol.ts";
import {
  IconCheck,
  IconMoon,
  IconSettings,
  IconSliders,
  IconSparkles,
  IconSun,
  IconUsers,
  IconX,
} from "../components/icons.tsx";
import { ModelPicker } from "../components/ModelPicker.tsx";
import { canInstall, isIos, isStandalone, onInstallChange, promptInstall } from "../pwa.ts";

/** Settings — a real page, not a transparent popover. */
export function SettingsView() {
  const { theme, setTheme, prefs, setPref, defaultWorkspace, saveWorkspace, activeChatId, liveChats, views, modelsPayload, thinkingLevelsPayload, toast, setAppView } =
    useLounge();
  const [ws, setWs] = useState(defaultWorkspace ?? "");
  const [wsSaved, setWsSaved] = useState(false);
  const [installable, setInstallable] = useState(canInstall());
  const [installed, setInstalled] = useState(isStandalone());
  const [titles, setTitles] = useState<TitlesSettings | null>(null);
  const [titlesBusy, setTitlesBusy] = useState(false);
  const [titleModelManual, setTitleModelManual] = useState(false);
  const [titleModelDraft, setTitleModelDraft] = useState("");
  const [adaptive, setAdaptive] = useState<AdaptiveReasoningSettings | null>(null);
  const [adaptiveDraft, setAdaptiveDraft] = useState<AdaptiveReasoningConfig | null>(null);
  const [adaptiveBusy, setAdaptiveBusy] = useState(false);
  const [adaptiveError, setAdaptiveError] = useState<string | null>(null);
  const [adaptiveSaved, setAdaptiveSaved] = useState(false);
  const [sourceManual, setSourceManual] = useState(false);
  const [sourceDraft, setSourceDraft] = useState("");
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [apiKeyClear, setApiKeyClear] = useState(false);
  const [sampler, setSampler] = useState<SamplerSettings | null>(null);
  const [samplerDraft, setSamplerDraft] = useState({ topP: "", temperature: "" });
  const [samplerBusy, setSamplerBusy] = useState(false);
  const [samplerError, setSamplerError] = useState<string | null>(null);
  const [samplerSaved, setSamplerSaved] = useState(false);

  useEffect(() => {
    return onInstallChange(() => {
      setInstallable(canInstall());
      setInstalled(isStandalone());
    });
  }, []);
  const isLive = !!activeChatId && liveChats.some((c) => c.chatId === activeChatId);
  const view = isLive && activeChatId ? (views[activeChatId] ?? null) : null;

  useEffect(() => {
    setWs(defaultWorkspace ?? "");
  }, [defaultWorkspace]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAppView("chats");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setAppView]);

  useEffect(() => {
    if (!activeChatId || !isLive) return;
    wsSend({ t: "models", chatId: activeChatId });
    wsSend({ t: "thinking_levels", chatId: activeChatId });
    wsSend({ t: "stats", chatId: activeChatId });
  }, [activeChatId, isLive]);

  // pi-ete-titles settings: global config + the active chat's override.
  useEffect(() => {
    let alive = true;
    fetchTitles(isLive && activeChatId ? activeChatId : undefined)
      .then((t) => {
        if (!alive) return;
        setTitles(t);
        setTitleModelDraft(t.config.model ?? "");
        setTitleModelManual(false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activeChatId, isLive]);

  // pi-ete-adaptive-reasoning: the extension re-reads its file per prompt.
  useEffect(() => {
    let alive = true;
    fetchAdaptiveReasoning()
      .then((a) => {
        if (!alive) return;
        setAdaptive(a);
        setAdaptiveDraft(a.config);
        setSourceDraft(
          a.config.source.provider && a.config.source.model
            ? `${a.config.source.provider}/${a.config.source.model}`
            : "",
        );
        setSourceManual(false);
        setApiKeyDraft("");
        setApiKeyClear(false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // pi-ete-sampler-enforcer: persistent values, pushed into live chats on save.
  useEffect(() => {
    let alive = true;
    fetchSampler()
      .then((s) => {
        if (!alive) return;
        setSampler(s);
        setSamplerDraft({
          topP: String(s.config.topP),
          temperature: String(s.config.temperature),
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const saveTitlesPatch = async (patch: {
    auto?: boolean;
    model?: string | null;
    chatAuto?: "on" | "off" | "inherit";
  }) => {
    setTitlesBusy(true);
    try {
      const next = await saveTitles({
        ...patch,
        ...(isLive && activeChatId ? { chatId: activeChatId } : {}),
      });
      setTitles(next);
      setTitleModelDraft(next.config.model ?? "");
      if (patch.model !== undefined) setTitleModelManual(false);
    } catch (e: any) {
      toast(e.message ?? "Could not save title settings");
    } finally {
      setTitlesBusy(false);
    }
  };

  const onTitleModelSelect = (value: string) => {
    if (value === "__custom__") {
      setTitleModelManual(true);
      setTitleModelDraft(titles?.config.model ?? "");
      return;
    }
    setTitleModelManual(false);
    void saveTitlesPatch({ model: value === "" ? null : value });
  };

  const updateAdaptive = (patch: Partial<AdaptiveReasoningConfig>) =>
    setAdaptiveDraft((d) => (d ? { ...d, ...patch } : d));

  const toggleAdaptiveLevel = (
    key: "targetLevels" | "protectedLevels",
    level: ThinkingLevel,
  ) => {
    setAdaptiveDraft((d) => {
      if (!d) return d;
      const list = d[key];
      return {
        ...d,
        [key]: list.includes(level) ? list.filter((l) => l !== level) : [...list, level],
      };
    });
  };

  const onSourceSelect = (value: string) => {
    if (value === "__custom__") {
      setSourceManual(true);
      return;
    }
    setSourceManual(false);
    setSourceDraft(value);
  };

  const saveAdaptive = async () => {
    if (!adaptiveDraft) return;
    setAdaptiveBusy(true);
    setAdaptiveError(null);
    try {
      const source: { type: string; provider?: string; model?: string; baseUrl?: string } = {
        type: adaptiveDraft.source.type,
        baseUrl: adaptiveDraft.source.baseUrl?.trim() ?? "",
      };
      if (adaptiveDraft.source.type !== "current") {
        const ref = sourceDraft.trim();
        const slash = ref.indexOf("/");
        if (slash <= 0 || slash === ref.length - 1) {
          throw new Error("Decision source must look like provider/model.");
        }
        source.provider = ref.slice(0, slash);
        source.model = ref.slice(slash + 1);
      }
      const next = await saveAdaptiveReasoning({
        enabled: adaptiveDraft.enabled,
        scope: adaptiveDraft.scope,
        targetLevels: adaptiveDraft.targetLevels,
        protectedLevels: adaptiveDraft.protectedLevels,
        chatReasoning: adaptiveDraft.chatReasoning,
        timeoutMs: adaptiveDraft.timeoutMs,
        maxPromptChars: adaptiveDraft.maxPromptChars,
        source,
        ...(apiKeyClear ? { apiKey: null } : apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
      });
      setAdaptive(next);
      setAdaptiveDraft(next.config);
      setSourceDraft(
        next.config.source.provider && next.config.source.model
          ? `${next.config.source.provider}/${next.config.source.model}`
          : "",
      );
      setSourceManual(false);
      setApiKeyDraft("");
      setApiKeyClear(false);
      setAdaptiveSaved(true);
      setTimeout(() => setAdaptiveSaved(false), 1800);
    } catch (e: any) {
      setAdaptiveError(e?.message ?? "Could not save adaptive reasoning settings");
    } finally {
      setAdaptiveBusy(false);
    }
  };

  const saveSamplerValues = async (reset: boolean) => {
    setSamplerBusy(true);
    setSamplerError(null);
    try {
      let patch: { topP?: number; temperature?: number; reset?: boolean };
      if (reset) {
        patch = { reset: true };
      } else {
        const topP = Number(samplerDraft.topP);
        const temperature = Number(samplerDraft.temperature);
        if (!Number.isFinite(topP) || topP < 0 || topP > 1) {
          throw new Error("top_p must be a number between 0 and 1.");
        }
        if (!Number.isFinite(temperature) || temperature < 0 || temperature > 1) {
          throw new Error("temperature must be a number between 0 and 1.");
        }
        patch = { topP, temperature };
      }
      const next = await saveSampler(patch);
      setSampler(next);
      setSamplerDraft({
        topP: String(next.config.topP),
        temperature: String(next.config.temperature),
      });
      setSamplerSaved(true);
      setTimeout(() => setSamplerSaved(false), 1800);
      if (next.appliedToLive) {
        toast(`Sampler applied to ${next.appliedToLive} live chat${next.appliedToLive === 1 ? "" : "s"}`);
      }
    } catch (e: any) {
      setSamplerError(e?.message ?? "Could not save sampler settings");
    } finally {
      setSamplerBusy(false);
    }
  };

  const titleModels = titles?.models ?? [];
  const adaptiveModels = adaptive?.models ?? [];
  const sourceKnown = adaptiveModels.some((m) => m.ref === sourceDraft);
  const titleModelValue = titles?.config.model ?? "";
  const titleModelKnown = titleModels.some((m) => m.ref === titleModelValue);
  const chatAuto =
    titles?.override?.auto === undefined ? "inherit" : titles.override.auto ? "on" : "off";

  const models = modelsPayload?.chatId === activeChatId ? modelsPayload.models : null;
  const scopedModels = modelsPayload?.chatId === activeChatId ? modelsPayload.scopedModels : null;
  const levels = thinkingLevelsPayload?.chatId === activeChatId ? thinkingLevelsPayload.levels : null;
  const stats = view?.stats;

  const saveWs = async () => {
    if (!ws.trim()) return;
    try {
      await saveWorkspace(ws.trim());
      setWsSaved(true);
      toast("Default workspace saved");
      setTimeout(() => setWsSaved(false), 1800);
    } catch (e: any) {
      toast(e.message ?? "could not save");
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl px-5 py-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-edge bg-surface text-accent">
            <IconSettings size={19} />
          </span>
          <div>
            <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">Settings</h2>
            <p className="mt-0.5 text-[13px] text-muted">Make the room yours. Preferences sync across your devices.</p>
          </div>
          <button onClick={() => setAppView("chats")} className="icon-btn ml-auto" title="close settings">
            <IconX size={18} />
          </button>
        </div>

        <div className="space-y-4">
          <Card title="Appearance" description="One room, two lights.">
            <div className="flex gap-2">
              <Choice active={theme === "dark"} onClick={() => setTheme("dark")} icon={<IconMoon size={14} />} label="Dark" />
              <Choice active={theme === "light"} onClick={() => setTheme("light")} icon={<IconSun size={14} />} label="Light" />
            </div>
          </Card>

          <Card title="Install" description="Pi Lounge is a PWA — install it like a native app, with its own window and icon.">
            {installed ? (
              <div className="text-[12.5px] text-sage">Running as an installed app.</div>
            ) : installable ? (
              <button
                onClick={() => void promptInstall()}
                className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink"
              >
                Install Pi Lounge
              </button>
            ) : isIos() ? (
              <div className="text-[12.5px] leading-relaxed text-muted">
                On iPhone/iPad: tap <span className="text-ink">Share</span> → <span className="text-ink">Add to Home Screen</span>.
              </div>
            ) : (
              <div className="text-[12.5px] leading-relaxed text-muted">
                Use your browser's install icon in the address bar, or its menu → <span className="text-ink">Install Pi Lounge</span>.
              </div>
            )}
          </Card>

          <Card title="Chat display" description="How much of the assistant's working you see by default. You can still toggle any pill individually.">
            <div className="divide-y divide-edge">
              <ToggleRow
                label="Working notes always open"
                sub="Text the assistant writes between tool calls"
                value={prefs.notesOpen}
                onChange={(v) => void setPref("notesOpen", v)}
              />
              <ToggleRow
                label="Thinking always open"
                sub="Reasoning blocks, when the model shares them"
                value={prefs.thinkingOpen}
                onChange={(v) => void setPref("thinkingOpen", v)}
              />
              <ToggleRow
                label="Tool calls always open"
                sub="Arguments and results of every tool call"
                value={prefs.toolsOpen}
                onChange={(v) => void setPref("toolsOpen", v)}
              />
            </div>
          </Card>

          <Card
            title="Session titles"
            description="pi-ete-titles names each chat after its first exchange. Pick the model that writes the titles — a cheap one is usually enough."
          >
            <div className="divide-y divide-edge">
              <ToggleRow
                label="Auto-title new chats"
                sub="Generate a title once a chat has content and no name"
                value={titles?.config.auto ?? true}
                onChange={(v) => void saveTitlesPatch({ auto: v })}
              />
            </div>
            <div className="mt-4">
              <Label>Title model</Label>
              {!titles ? (
                <div className="text-[12px] text-faint">loading…</div>
              ) : (
                <>
                  <select
                    value={titleModelManual ? "__custom__" : titleModelValue}
                    onChange={(e) => onTitleModelSelect(e.target.value)}
                    disabled={titlesBusy}
                    className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50 disabled:opacity-60"
                  >
                    <option value="">Session model (default)</option>
                    {titleModels.map((m) => (
                      <option key={m.ref} value={m.ref}>
                        {m.label} — {m.ref}
                      </option>
                    ))}
                    {titleModelValue && !titleModelKnown && (
                      <option value={titleModelValue}>{titleModelValue} (current)</option>
                    )}
                    <option value="__custom__">Enter manually…</option>
                  </select>
                  {titleModelManual && (
                    <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                      <input
                        value={titleModelDraft}
                        onChange={(e) => setTitleModelDraft(e.target.value)}
                        placeholder="provider/model-id"
                        className="h-10 min-w-0 flex-1 rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                      />
                      <button
                        onClick={() => void saveTitlesPatch({ model: titleModelDraft.trim() || null })}
                        disabled={titlesBusy}
                        className="flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-[13px] font-semibold text-accent-ink disabled:opacity-60"
                      >
                        Save
                      </button>
                    </div>
                  )}
                  <div className="mt-2 text-[11.5px] text-faint">
                    {titleModelValue
                      ? `Titles use ${titleModelValue}.`
                      : "Titles use the chat's current model."}
                    {titles.path ? ` Config: ${titles.path}` : ""}
                  </div>
                </>
              )}
            </div>
          </Card>

          <Card
            title="Adaptive reasoning"
            description="pi-ete-adaptive-reasoning picks a thinking level for each eligible prompt. It re-reads its config per prompt, so changes apply on the next message — no reload."
          >
            {!adaptive || !adaptiveDraft ? (
              <div className="text-[12px] text-faint">loading…</div>
            ) : (
              <div className="space-y-5">
                <ToggleRow
                  label="Enabled"
                  sub="Classify prompts and set the thinking level automatically"
                  value={adaptiveDraft.enabled}
                  onChange={(v) => updateAdaptive({ enabled: v })}
                />

                <div>
                  <Label>Scope</Label>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip
                      active={adaptiveDraft.scope === "first"}
                      onClick={() => updateAdaptive({ scope: "first" })}
                    >
                      first message of each chat
                    </Chip>
                    <Chip
                      active={adaptiveDraft.scope === "all"}
                      onClick={() => updateAdaptive({ scope: "all" })}
                    >
                      every user message
                    </Chip>
                  </div>
                </div>

                <div>
                  <Label>Decision source</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["current", "current chat model"],
                        ["classifier", "classifier"],
                        ["chat", "fixed chat model"],
                      ] as const
                    ).map(([value, label]) => (
                      <Chip
                        key={value}
                        active={adaptiveDraft.source.type === value}
                        onClick={() =>
                          updateAdaptive({ source: { ...adaptiveDraft.source, type: value } })
                        }
                      >
                        {label}
                      </Chip>
                    ))}
                  </div>
                  {adaptiveDraft.source.type !== "current" && (
                    <div className="mt-2">
                      <select
                        value={sourceManual ? "__custom__" : sourceDraft}
                        onChange={(e) => onSourceSelect(e.target.value)}
                        className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                      >
                        <option value="">Choose a model…</option>
                        {adaptiveModels.map((m) => (
                          <option key={m.ref} value={m.ref}>
                            {m.label} — {m.ref}
                          </option>
                        ))}
                        {sourceDraft && !sourceKnown && (
                          <option value={sourceDraft}>{sourceDraft} (current)</option>
                        )}
                        <option value="__custom__">Enter manually…</option>
                      </select>
                      {sourceManual && (
                        <input
                          value={sourceDraft}
                          onChange={(e) => setSourceDraft(e.target.value)}
                          placeholder="provider/model"
                          className="mt-2 h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                        />
                      )}
                    </div>
                  )}
                  <div className="mt-2 text-[11.5px] text-faint">
                    {adaptiveDraft.source.type === "current"
                      ? "Uses the chat's current model for the small decision call."
                      : "Only the current prompt, its image count and whether prior conversation exists are sent."}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>API key override</Label>
                    <input
                      type="password"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      placeholder={apiKeyClear ? "will be cleared" : adaptive.apiKeyMasked}
                      className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                    />
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-faint">
                      <span>
                        {apiKeyClear
                          ? "Override will be cleared on save."
                          : "Leave blank to keep the current key."}
                      </span>
                      {adaptive.apiKeySet && !apiKeyClear && (
                        <button
                          onClick={() => setApiKeyClear(true)}
                          className="underline decoration-edge underline-offset-2 hover:text-muted"
                        >
                          clear
                        </button>
                      )}
                      {apiKeyClear && (
                        <button
                          onClick={() => setApiKeyClear(false)}
                          className="underline decoration-edge underline-offset-2 hover:text-muted"
                        >
                          undo
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <Label>Base URL override</Label>
                    <input
                      value={adaptiveDraft.source.baseUrl ?? ""}
                      onChange={(e) =>
                        updateAdaptive({
                          source: { ...adaptiveDraft.source, baseUrl: e.target.value },
                        })
                      }
                      placeholder="https://… (blank = model endpoint)"
                      className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                    />
                  </div>
                </div>

                <div>
                  <Label>Automatic choices</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {adaptive.levels.map((level) => (
                      <Chip
                        key={level}
                        active={adaptiveDraft.targetLevels.includes(level)}
                        onClick={() => toggleAdaptiveLevel("targetLevels", level)}
                      >
                        {level}
                      </Chip>
                    ))}
                  </div>
                  <div className="mt-1.5 text-[11px] text-faint">
                    Levels the decision model may choose from.
                  </div>
                </div>

                <div>
                  <Label>Protected levels</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {adaptive.levels.map((level) => (
                      <Chip
                        key={level}
                        active={adaptiveDraft.protectedLevels.includes(level)}
                        onClick={() => toggleAdaptiveLevel("protectedLevels", level)}
                      >
                        {level}
                      </Chip>
                    ))}
                  </div>
                  <div className="mt-1.5 text-[11px] text-faint">
                    When the chat is already at one of these, no decision request is made.
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label>Chat decision reasoning</Label>
                    <select
                      value={adaptiveDraft.chatReasoning}
                      onChange={(e) =>
                        updateAdaptive({ chatReasoning: e.target.value as ThinkingLevel })
                      }
                      className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                    >
                      {adaptive.levels.map((level) => (
                        <option key={level} value={level}>
                          {level}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label>Timeout (ms)</Label>
                    <input
                      type="number"
                      min={100}
                      max={120000}
                      step={100}
                      value={adaptiveDraft.timeoutMs}
                      onChange={(e) => updateAdaptive({ timeoutMs: Number(e.target.value) })}
                      className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                    />
                  </div>
                  <div>
                    <Label>Prompt limit (chars)</Label>
                    <input
                      type="number"
                      min={1000}
                      max={100000}
                      step={1000}
                      value={adaptiveDraft.maxPromptChars}
                      onChange={(e) => updateAdaptive({ maxPromptChars: Number(e.target.value) })}
                      className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                    />
                  </div>
                </div>

                {adaptiveError && <div className="text-[12px] text-rose">{adaptiveError}</div>}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={() => void saveAdaptive()}
                    disabled={adaptiveBusy}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-[13px] font-semibold text-accent-ink disabled:opacity-60"
                  >
                    {adaptiveSaved ? <IconCheck size={14} /> : null}
                    {adaptiveSaved ? "Saved" : adaptiveBusy ? "Saving…" : "Save changes"}
                  </button>
                  <span className="min-w-0 truncate text-[11px] text-faint">{adaptive.path}</span>
                </div>
              </div>
            )}
          </Card>

          <Card
            title="Sampling"
            description="pi-ete-sampler-enforcer forces temperature and top_p on outgoing provider requests. Saving also pushes the values into open chats through /sampler."
          >
            {!sampler ? (
              <div className="text-[12px] text-faint">loading…</div>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>top_p</Label>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      value={samplerDraft.topP}
                      onChange={(e) => setSamplerDraft((d) => ({ ...d, topP: e.target.value }))}
                      className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                    />
                  </div>
                  <div>
                    <Label>temperature</Label>
                    <input
                      type="number"
                      min={0}
                      max={1}
                      step={0.01}
                      value={samplerDraft.temperature}
                      onChange={(e) =>
                        setSamplerDraft((d) => ({ ...d, temperature: e.target.value }))
                      }
                      className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
                    />
                  </div>
                </div>
                <div className="text-[11.5px] text-faint">
                  Defaults: top_p {sampler.defaults.topP}, temperature {sampler.defaults.temperature}.
                  Values are clamped to 0–1.
                </div>
                {samplerError && <div className="text-[12px] text-rose">{samplerError}</div>}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => void saveSamplerValues(false)}
                    disabled={samplerBusy}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-[13px] font-semibold text-accent-ink disabled:opacity-60"
                  >
                    {samplerSaved ? <IconCheck size={14} /> : <IconSliders size={14} />}
                    {samplerSaved ? "Saved" : samplerBusy ? "Saving…" : "Save"}
                  </button>
                  <button
                    onClick={() => void saveSamplerValues(true)}
                    disabled={samplerBusy}
                    className="flex h-10 items-center justify-center rounded-xl border border-edge bg-surface px-4 text-[13px] font-medium text-muted transition-colors hover:border-edge-strong hover:text-ink disabled:opacity-60"
                  >
                    Reset to defaults
                  </button>
                  <span className="min-w-0 truncate text-[11px] text-faint">{sampler.path}</span>
                </div>
              </div>
            )}
          </Card>

          <Card title="Default workspace" description="Where the big New Chat button starts. The folder button beside it can override per chat.">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={ws}
                onChange={(e) => setWs(e.target.value)}
                placeholder="~/Workspace"
                className="h-10 min-w-0 flex-1 rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
              />
              <button
                onClick={() => void saveWs()}
                className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-[13px] font-semibold text-accent-ink"
              >
                {wsSaved ? <IconCheck size={14} /> : null}
                {wsSaved ? "Saved" : "Save"}
              </button>
            </div>
          </Card>

          <Card title="Skills" description="See the skills pi can load, and choose which ones it may invoke on its own.">
            <button
              onClick={() => setAppView("skills")}
              className="flex items-center gap-2 rounded-xl border border-edge bg-surface px-4 py-2 text-[13px] font-medium text-muted transition-colors hover:border-edge-strong hover:text-ink"
            >
              <IconSparkles size={15} className="text-accent" />
              Manage skills →
            </button>
          </Card>

          <Card
            title="Specialists"
            description="pi-ete-specialists turns Markdown definitions in ~/.agents into subagent tools. Browse, read, create and edit them here."
          >
            <button
              onClick={() => setAppView("specialists")}
              className="flex items-center gap-2 rounded-xl border border-edge bg-surface px-4 py-2 text-[13px] font-medium text-muted transition-colors hover:border-edge-strong hover:text-ink"
            >
              <IconUsers size={15} className="text-accent" />
              Manage specialists →
            </button>
          </Card>

          <Card title="System prompt" description="Edit SYSTEM.md and the pi-ete-variables profile — the prompt your assistant wakes up with.">
            <button
              onClick={() => setAppView("system")}
              className="rounded-xl border border-edge bg-surface px-4 py-2 text-[13px] font-medium text-muted transition-colors hover:border-edge-strong hover:text-ink"
            >
              Open System editor →
            </button>
          </Card>

          <Card
            title="Active chat"
            description={view ? "Model and behavior for the conversation you have open." : "Open a chat to change its model and behavior."}
          >
            {!view && <div className="text-[12.5px] text-faint">No live chat selected.</div>}
            {view && (
              <div className="space-y-5">
                <div>
                  <ModelPicker
                    models={models}
                    scopedModels={scopedModels}
                    current={view.model}
                    layout="grid"
                    onPick={(m) => wsSend({ t: "set_model", chatId: view.chatId, provider: m.provider, modelId: m.id })}
                  />
                </div>

                <div>
                  <Label>Thinking</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {levels?.map((l) => (
                      <Chip key={l} active={view.thinkingLevel === l} onClick={() => wsSend({ t: "set_thinking", chatId: view.chatId, level: l })}>
                        {l}
                      </Chip>
                    ))}
                  </div>
                </div>

                <div>
                  <Label>Steering</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {(["one-at-a-time", "all"] as const).map((mode) => (
                      <Chip
                        key={mode}
                        active={(view.steeringMode ?? "one-at-a-time") === mode}
                        onClick={() => wsSend({ t: "set_steering_mode", chatId: view.chatId, mode })}
                      >
                        {mode}
                      </Chip>
                    ))}
                  </div>
                </div>

                <ToggleRow
                  label="Auto-compaction"
                  sub="Compact the context automatically as it fills"
                  value={view.autoCompaction ?? true}
                  onChange={(v) => wsSend({ t: "set_auto_compaction", chatId: view.chatId, enabled: v })}
                />

                {titles && (
                  <div>
                    <Label>Auto-title (this chat)</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {(["inherit", "on", "off"] as const).map((v) => (
                        <Chip
                          key={v}
                          active={chatAuto === v}
                          onClick={() => void saveTitlesPatch({ chatAuto: v })}
                        >
                          {v === "inherit" ? `inherit (${titles.effectiveAuto ? "on" : "off"})` : v}
                        </Chip>
                      ))}
                    </div>
                  </div>
                )}

                {stats && (
                  <div className="grid grid-cols-2 gap-3 rounded-2xl border border-edge bg-surface p-4 sm:grid-cols-4">
                    <Stat label="Messages" value={String(stats.totalMessages)} />
                    <Stat label="Tool calls" value={String(stats.toolCalls)} />
                    <Stat label="Tokens" value={formatTokens(stats.tokens.total)} />
                    <Stat label="Cost" value={stats.cost > 0 ? `$${stats.cost.toFixed(3)}` : "—"} />
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Card({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <h3 className="text-[14.5px] font-semibold text-ink">{title}</h3>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{description}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">{children}</div>;
}

function Choice({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-[13px] transition-colors ${
        active ? "border-accent/50 bg-accent-soft text-ink" : "border-edge bg-surface text-muted hover:text-ink"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-[12px] transition-colors ${
        active ? "border-accent/50 bg-accent-soft text-accent" : "border-edge bg-surface text-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

function ToggleRow({ label, sub, value, onChange }: { label: string; sub: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-ink">{label}</div>
        <div className="mt-0.5 text-[11.5px] text-faint">{sub}</div>
      </div>
      <button
        onClick={() => onChange(!value)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${value ? "bg-accent" : "bg-surface3"}`}
        role="switch"
        aria-checked={value}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${value ? "left-[22px]" : "left-0.5"}`}
        />
      </button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[16px] font-semibold tabular-nums text-ink">{value}</div>
      <div className="mt-0.5 text-[10px] uppercase tracking-[0.07em] text-faint">{label}</div>
    </div>
  );
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}