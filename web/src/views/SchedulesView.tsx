import { useCallback, useEffect, useState } from "react";
import type { ScheduleSummary } from "../../../server/src/shared/protocol.ts";
import { fetchScheduleLogs, fetchScheduleSession, fetchSchedules, scheduleAction } from "../api.ts";
import { fetchSession } from "../api.ts";
import { useLounge } from "../store.ts";
import { tildePath } from "../paths.ts";
import {
  IconArrowUpRight,
  IconClock,
  IconPause,
  IconPlay,
  IconRefresh,
  IconScroll,
  IconX,
} from "../components/icons.tsx";

export function SchedulesView() {
  const [schedules, setSchedules] = useState<ScheduleSummary[] | null>(null);
  const [logsFor, setLogsFor] = useState<ScheduleSummary | null>(null);
  const toast = useLounge((s) => s.toast);

  const refresh = useCallback(async () => {
    try {
      setSchedules(await fetchSchedules());
    } catch (e: any) {
      toast(e.message ?? "schedules unavailable");
    }
  }, [toast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = async (s: ScheduleSummary, action: "run" | "pause" | "resume") => {
    try {
      await scheduleAction(s.id, action);
      toast(action === "run" ? `Started ${s.name}` : action === "pause" ? `Paused ${s.name}` : `Resumed ${s.name}`);
      setTimeout(() => void refresh(), action === "run" ? 1200 : 400);
    } catch (e: any) {
      toast(e.message);
    }
  };

  const openSession = async (s: ScheduleSummary) => {
    try {
      const file = await fetchScheduleSession(s.id);
      if (!file) {
        toast("No session found for this schedule yet");
        return;
      }
      const h = await fetchSession(file);
      useLounge.getState().openHistory(h);
    } catch (e: any) {
      toast(e.message);
    }
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-5xl items-start gap-6 px-5 py-8">
        <div className="min-w-0 flex-1">
        <div className="mb-6 flex items-center gap-3">
          <div>
            <h2 className="font-display text-[26px] font-medium tracking-[-0.01em] text-ink">Schedules</h2>
            <p className="mt-1 text-[13px] text-muted">Headless agent runs on a cadence — digests, watches, chores.</p>
          </div>
          <button onClick={() => void refresh()} className="icon-btn ml-auto" title="refresh">
            <IconRefresh size={16} />
          </button>
        </div>

        {!schedules && <div className="py-10 text-center text-[13px] text-faint">loading…</div>}
        {schedules?.length === 0 && (
          <div className="rounded-2xl border border-dashed border-edge py-14 text-center">
            <IconClock size={22} className="mx-auto mb-3 text-faint" />
            <div className="text-[13.5px] text-muted">No schedules yet</div>
            <div className="mt-1 text-[12px] text-faint">Ask your assistant to schedule something.</div>
          </div>
        )}

        <div className="space-y-3">
          {schedules?.map((s) => (
            <div key={s.id} className="card card-hover p-4">
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                    s.active
                      ? "border-accent/40 bg-accent-soft text-accent"
                      : s.enabled
                        ? "border-edge bg-surface2 text-muted"
                        : "border-edge bg-surface text-faint"
                  }`}
                >
                  <IconClock size={17} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14.5px] font-semibold text-ink">{s.name}</span>
                    <StatusBadge s={s} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-faint">
                    <span className="font-mono">{s.cron ?? s.calendar}</span>
                    {s.model && <span>{s.model}</span>}
                    {s.thinking && <span>thinking {s.thinking}</span>}
                    <span className="truncate">{tildePath(s.cwd)}</span>
                  </div>
                  <div className="mt-2.5 grid gap-2 text-[12px] sm:grid-cols-2">
                    <div className="rounded-xl border border-edge bg-surface px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">Next run</div>
                      <div className="mt-0.5 text-muted">{s.enabled ? (s.nextRun ?? "—") : "paused"}</div>
                    </div>
                    <div className="rounded-xl border border-edge bg-surface px-3 py-2">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">Last run</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-muted">
                        <ResultDot result={s.lastResult} />
                        {s.lastRun ?? "never"}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-edge pt-3">
                <ActionBtn onClick={() => void act(s, "run")} icon={<IconPlay size={12} />} label="Run now" />
                {s.enabled ? (
                  <ActionBtn onClick={() => void act(s, "pause")} icon={<IconPause size={12} />} label="Pause" />
                ) : (
                  <ActionBtn onClick={() => void act(s, "resume")} icon={<IconPlay size={12} />} label="Resume" />
                )}
                <ActionBtn onClick={() => setLogsFor(s)} icon={<IconScroll size={12} />} label="Logs" />
                <ActionBtn onClick={() => void openSession(s)} icon={<IconArrowUpRight size={12} />} label="Last session" />
              </div>
            </div>
          ))}
        </div>
        </div>
        <aside className="hidden w-[280px] shrink-0 lg:block">
          <SchedulerHelp />
        </aside>
      </div>

      <div className="px-5 pb-8 lg:hidden">
        <SchedulerHelp />
      </div>

      {logsFor && <LogsModal schedule={logsFor} onClose={() => setLogsFor(null)} />}
    </div>
  );
}

function SchedulerHelp() {
  return (
    <div className="card space-y-4 p-4 text-[12px] leading-relaxed text-muted">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">How scheduling works</div>
        <p className="mt-1.5">
          Ask your assistant in any chat. Each schedule runs a headless pi agent in its own folder on a systemd user
          timer — no need to touch crontab.
        </p>
      </div>
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">Try saying</div>
        <p className="mt-1.5 rounded-xl border border-edge bg-surface px-3 py-2 font-mono text-[11px] leading-relaxed text-ink">
          “Every Monday at 11:00, run the music digest in ~/Workspace.”
        </p>
      </div>
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">Slash command</div>
        <ul className="mt-1.5 space-y-1">
          <li>
            <code className="font-mono text-[11px] text-accent">/scheduler status</code> — store, units and defaults
          </li>
          <li>
            <code className="font-mono text-[11px] text-accent">/scheduler install</code> — install or repair the systemd
            resources
          </li>
        </ul>
      </div>
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">Assistant tools</div>
        <p className="mt-1.5 font-mono text-[10.5px] leading-relaxed text-faint">
          schedule_list · schedule_create · schedule_update · schedule_pause · schedule_resume · schedule_run ·
          schedule_delete · schedule_logs
        </p>
      </div>
      <p className="text-[11px] text-faint">
        Cadence accepts five-field cron or systemd OnCalendar. Missed runs fire on next login (Persistent=true).
      </p>
    </div>
  );
}

function StatusBadge({ s }: { s: ScheduleSummary }) {
  if (s.active) {
    return (
      <span className="flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
        <span className="h-1 w-1 rounded-full bg-accent dot-pulse" /> running
      </span>
    );
  }
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
        s.enabled ? "border-sage/30 bg-sage/10 text-sage" : "border-edge bg-surface2 text-faint"
      }`}
    >
      {s.enabled ? "enabled" : "paused"}
    </span>
  );
}

function ResultDot({ result }: { result: ScheduleSummary["lastResult"] }) {
  const cls =
    result === "success" ? "bg-sage" : result === "failed" ? "bg-rose" : result === "running" ? "bg-accent dot-pulse" : "bg-faint";
  return <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cls}`} title={result} />;
}

function ActionBtn({ onClick, icon, label }: { onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 rounded-lg border border-edge bg-surface px-2.5 py-1.5 text-[11.5px] text-muted transition-colors hover:border-edge-strong hover:text-ink"
    >
      {icon}
      {label}
    </button>
  );
}

function LogsModal({ schedule, onClose }: { schedule: ScheduleSummary; onClose: () => void }) {
  const [logs, setLogs] = useState<string | null>(null);

  const load = useCallback(() => {
    fetchScheduleLogs(schedule.id, 150)
      .then(setLogs)
      .catch((e) => setLogs(String(e.message ?? e)));
  }, [schedule.id]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-edge bg-elevated shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-edge px-4">
          <IconScroll size={15} className="text-accent" />
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink">{schedule.name}</span>
          <span className="hidden text-[11.5px] text-faint sm:inline">journal · refreshes every 5s</span>
          <button onClick={load} className="icon-btn ml-auto h-8 w-8" title="refresh">
            <IconRefresh size={14} />
          </button>
          <button onClick={onClose} className="icon-btn h-8 w-8">
            <IconX size={15} />
          </button>
        </div>
        <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap bg-codebg p-4 font-mono text-[11px] leading-relaxed text-muted">
          {logs ?? "loading…"}
        </pre>
      </div>
    </div>
  );
}