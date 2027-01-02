"use client";

import { Button } from "@heroui/react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  DEFAULT_SETTINGS,
  STORAGE_KEY,
  buildSegments,
  formatRemaining,
  parseSaved,
  phaseCue,
  phaseLabel,
  settingsForPreset,
  type Preset,
  type Sport,
  type TimerSettings,
  type TimerStatus,
} from "@/lib/interval-timer";

const SPORTS: { id: Sport; label: string }[] = [
  { id: "bike", label: "單車" },
  { id: "run", label: "跑步" },
];

const PRESETS: { id: Preset; label: string }[] = [
  { id: "four", label: "4×4" },
  { id: "beginner", label: "入門版" },
  { id: "custom", label: "自訂" },
];

type TimerDraft = {
  settings: TimerSettings;
  segmentIndex: number;
  remainingMs: number;
  status: TimerStatus;
};

function subscribeStorage() {
  return () => {};
}

function readStorage() {
  return window.localStorage.getItem(STORAGE_KEY);
}

export function IntervalTimer() {
  const storedRaw = useSyncExternalStore(subscribeStorage, readStorage, () => null);
  const restored = useMemo(() => parseSaved(storedRaw), [storedRaw]);
  const [draft, setDraft] = useState<{
    settings: TimerSettings;
    segmentIndex: number;
    remainingMs: number;
    status: TimerStatus;
  } | null>(null);

  const restoredSegments = restored ? buildSegments(restored.settings) : buildSegments(DEFAULT_SETTINGS);
  const settings = draft?.settings ?? restored?.settings ?? DEFAULT_SETTINGS;
  const segmentIndex = draft?.segmentIndex ?? restored?.segmentIndex ?? 0;
  const remainingMs =
    draft?.remainingMs ??
    (restored
      ? restored.status === "idle"
        ? restoredSegments[0].durationSec * 1000
        : restored.remainingMs
      : DEFAULT_SETTINGS.warmupMin * 60 * 1000);
  const status = draft?.status ?? restored?.status ?? "idle";

  const endAtRef = useRef<number | null>(null);
  const remainingRef = useRef(remainingMs);
  const indexRef = useRef(segmentIndex);
  const statusRef = useRef(status);
  const settingsRef = useRef(settings);

  useEffect(() => {
    remainingRef.current = remainingMs;
    indexRef.current = segmentIndex;
    statusRef.current = status;
    settingsRef.current = settings;
  }, [remainingMs, segmentIndex, status, settings]);

  const segments = useMemo(() => buildSegments(settings), [settings]);
  const segment = segments[Math.min(segmentIndex, Math.max(0, segments.length - 1))];
  const locked = status === "running" || status === "paused";

  useEffect(() => {
    if (!draft) return;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        settings: draft.settings,
        segmentIndex: draft.segmentIndex,
        remainingMs: draft.remainingMs,
        status: draft.status,
      }),
    );
  }, [draft]);

  useEffect(() => {
    const save = () => {
      if (statusRef.current !== "running" || endAtRef.current == null) return;
      const left = Math.max(0, endAtRef.current - Date.now());
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          settings: settingsRef.current,
          segmentIndex: indexRef.current,
          remainingMs: left,
          status: "paused",
        }),
      );
    };
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, []);

  useEffect(() => {
    if (status !== "running") {
      endAtRef.current = null;
      return;
    }
    endAtRef.current = Date.now() + remainingRef.current;
    const id = window.setInterval(() => {
      const endAt = endAtRef.current;
      if (endAt == null) return;
      const left = endAt - Date.now();
      if (left > 0) {
        setDraft({
          settings: settingsRef.current,
          segmentIndex: indexRef.current,
          remainingMs: left,
          status: "running",
        });
        return;
      }
      const list = buildSegments(settingsRef.current);
      let index = indexRef.current;
      let overflow = -left;
      while (index < list.length - 1 && overflow >= list[index + 1].durationSec * 1000) {
        index += 1;
        overflow -= list[index].durationSec * 1000;
      }
      if (index >= list.length - 1 && overflow >= 0 && left <= 0 && index === list.length - 1) {
        setDraft({
          settings: settingsRef.current,
          segmentIndex: index,
          remainingMs: 0,
          status: "done",
        });
        endAtRef.current = null;
        return;
      }
      const nextIndex = index + 1;
      if (nextIndex >= list.length) {
        setDraft({
          settings: settingsRef.current,
          segmentIndex: list.length - 1,
          remainingMs: 0,
          status: "done",
        });
        endAtRef.current = null;
        return;
      }
      const nextDuration = list[nextIndex].durationSec * 1000;
      const nextLeft = Math.max(0, nextDuration - overflow);
      indexRef.current = nextIndex;
      remainingRef.current = nextLeft;
      endAtRef.current = Date.now() + nextLeft;
      setDraft({
        settings: settingsRef.current,
        segmentIndex: nextIndex,
        remainingMs: nextLeft,
        status: nextLeft === 0 && nextIndex === list.length - 1 ? "done" : "running",
      });
    }, 200);
    return () => window.clearInterval(id);
  }, [status]);

  function commit(next: TimerDraft) {
    setDraft(next);
  }

  function applySettings(next: TimerSettings) {
    const list = buildSegments(next);
    commit({
      settings: next,
      segmentIndex: 0,
      remainingMs: (list[0]?.durationSec ?? 0) * 1000,
      status: "idle",
    });
  }

  function start() {
    if (segments.length === 0) return;
    const restart = status === "done";
    commit({
      settings,
      segmentIndex: restart ? 0 : segmentIndex,
      remainingMs: restart ? segments[0].durationSec * 1000 : remainingMs,
      status: "running",
    });
  }

  function pause() {
    if (status !== "running") return;
    const left = endAtRef.current != null ? Math.max(0, endAtRef.current - Date.now()) : remainingMs;
    commit({ settings, segmentIndex, remainingMs: left, status: "paused" });
  }

  function resume() {
    if (status !== "paused") return;
    commit({ settings, segmentIndex, remainingMs, status: "running" });
  }

  function reset() {
    commit({
      settings,
      segmentIndex: 0,
      remainingMs: (segments[0]?.durationSec ?? 0) * 1000,
      status: "idle",
    });
  }

  const phase = segment ? phaseLabel(segment.kind) : "熱身";
  const cue = segment ? phaseCue(segment.kind, settings.sport) : "";

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">計時</h1>
        <p className="mt-1 text-muted">單車同跑步間歇。暫停或者重新整理之後，都可以由停低嗰度再開始。</p>
      </div>

      <ChoiceRow
        label="項目"
        options={SPORTS}
        value={settings.sport}
        disabled={locked}
        onChange={(sport) => applySettings({ ...settings, sport })}
      />
      <ChoiceRow
        label="設定"
        options={PRESETS}
        value={settings.preset}
        disabled={locked}
        onChange={(preset) => applySettings(settingsForPreset(preset, settings.sport, settings))}
      />

      <SettingsFields settings={settings} disabled={locked} onChange={applySettings} />

      <section className="rounded-2xl border border-border bg-surface px-4 py-8 text-center">
        <p className="text-sm text-muted">
          {settings.sport === "bike" ? "單車" : "跑步"} · {presetLabel(settings.preset)}
          {segment?.kind === "hard" || segment?.kind === "recovery"
            ? ` · 第 ${segment.round} / ${segment.rounds} 次`
            : ""}
        </p>
        <p className="mt-3 text-6xl font-semibold tracking-tight sm:text-7xl">{phase}</p>
        <p className="mt-4 font-mono text-5xl tabular-nums sm:text-6xl">{formatRemaining(remainingMs)}</p>
        <p className="mt-4 text-lg">{status === "done" ? "完成" : cue}</p>
        {status === "paused" ? <p className="mt-2 text-sm text-muted">已暫停，撳繼續由呢度再開始。</p> : null}
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Button size="lg" variant="primary" isDisabled={status === "running" || status === "paused"} onPress={start}>
          開始
        </Button>
        <Button size="lg" variant="secondary" isDisabled={status !== "running"} onPress={pause}>
          暫停
        </Button>
        <Button size="lg" variant="secondary" isDisabled={status !== "paused"} onPress={resume}>
          繼續
        </Button>
        <Button size="lg" variant="tertiary" onPress={reset}>
          重設
        </Button>
      </div>
    </div>
  );
}

function presetLabel(preset: Preset): string {
  if (preset === "beginner") return "入門版";
  if (preset === "custom") return "自訂";
  return "4×4";
}

function ChoiceRow<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">{label}</p>
      <div className="grid grid-cols-3 gap-2">
        {options.map((option) => (
          <Button
            key={option.id}
            variant={option.id === value ? "primary" : "secondary"}
            isDisabled={disabled}
            onPress={() => onChange(option.id)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

function SettingsFields({
  settings,
  disabled,
  onChange,
}: {
  settings: TimerSettings;
  disabled: boolean;
  onChange: (settings: TimerSettings) => void;
}) {
  const preset = settings.preset;
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField
        label="熱身（分鐘）"
        value={settings.warmupMin}
        min={preset === "custom" ? 0 : 8}
        max={preset === "custom" ? 60 : 10}
        step={1}
        disabled={disabled}
        onChange={(warmupMin) => onChange(settingsForPreset(preset, settings.sport, { ...settings, warmupMin }))}
      />
      <NumberField
        label="辛苦（分鐘）"
        value={settings.hardMin}
        min={preset === "custom" ? 0.5 : settings.hardMin}
        max={preset === "custom" ? 30 : settings.hardMin}
        step={preset === "custom" ? 0.5 : 1}
        disabled={disabled || preset !== "custom"}
        onChange={(hardMin) => onChange(settingsForPreset(preset, settings.sport, { ...settings, hardMin }))}
      />
      <NumberField
        label="次數"
        value={settings.hardCount}
        min={preset === "beginner" ? 6 : preset === "custom" ? 1 : 4}
        max={preset === "beginner" ? 8 : preset === "custom" ? 20 : 4}
        step={1}
        disabled={disabled || preset === "four"}
        onChange={(hardCount) => onChange(settingsForPreset(preset, settings.sport, { ...settings, hardCount }))}
      />
      <NumberField
        label="恢復（分鐘）"
        value={settings.recoveryMin}
        min={preset === "four" ? 3 : preset === "beginner" ? 1 : 0}
        max={preset === "four" ? 4 : preset === "beginner" ? 2 : 30}
        step={1}
        disabled={disabled}
        onChange={(recoveryMin) => onChange(settingsForPreset(preset, settings.sport, { ...settings, recoveryMin }))}
      />
      <NumberField
        label="冷身（分鐘）"
        value={settings.cooldownMin}
        min={preset === "custom" ? 0 : 5}
        max={preset === "custom" ? 60 : 5}
        step={1}
        disabled={disabled || preset !== "custom"}
        onChange={(cooldownMin) => onChange(settingsForPreset(preset, settings.sport, { ...settings, cooldownMin }))}
      />
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted">{label}</span>
      <input
        className="rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground disabled:opacity-60"
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
