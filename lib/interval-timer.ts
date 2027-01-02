export type Sport = "bike" | "run";
export type Preset = "four" | "beginner" | "custom";
export type PhaseKind = "warmup" | "hard" | "recovery" | "cooldown";
export type TimerStatus = "idle" | "running" | "paused" | "done";

export type TimerSettings = {
  sport: Sport;
  preset: Preset;
  warmupMin: number;
  hardMin: number;
  hardCount: number;
  recoveryMin: number;
  cooldownMin: number;
};

export type Segment = {
  kind: PhaseKind;
  durationSec: number;
  round: number;
  rounds: number;
};

export type SavedTimer = {
  settings: TimerSettings;
  segmentIndex: number;
  remainingMs: number;
  status: TimerStatus;
};

export const STORAGE_KEY = "grok-bot-interval-timer-v1";

export const DEFAULT_SETTINGS: TimerSettings = {
  sport: "bike",
  preset: "four",
  warmupMin: 10,
  hardMin: 4,
  hardCount: 4,
  recoveryMin: 3,
  cooldownMin: 5,
};

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function settingsForPreset(preset: Preset, sport: Sport, current?: TimerSettings): TimerSettings {
  if (preset === "four") {
    return {
      sport,
      preset,
      warmupMin: current?.preset === "four" ? clamp(current.warmupMin, 8, 10) : 10,
      hardMin: 4,
      hardCount: 4,
      recoveryMin: current?.preset === "four" ? clamp(current.recoveryMin, 3, 4) : 3,
      cooldownMin: 5,
    };
  }
  if (preset === "beginner") {
    return {
      sport,
      preset,
      warmupMin: current?.preset === "beginner" ? clamp(current.warmupMin, 8, 10) : 10,
      hardMin: 1,
      hardCount: current?.preset === "beginner" ? clamp(current.hardCount, 6, 8) : 6,
      recoveryMin: current?.preset === "beginner" ? clamp(current.recoveryMin, 1, 2) : 1,
      cooldownMin: 5,
    };
  }
  const base = current ?? DEFAULT_SETTINGS;
  return {
    sport,
    preset: "custom",
    warmupMin: clamp(base.warmupMin, 0, 60),
    hardMin: clamp(base.hardMin, 0.5, 30),
    hardCount: Math.round(clamp(base.hardCount, 1, 20)),
    recoveryMin: clamp(base.recoveryMin, 0, 30),
    cooldownMin: clamp(base.cooldownMin, 0, 60),
  };
}

export function buildSegments(settings: TimerSettings): Segment[] {
  const segments: Segment[] = [];
  const rounds = Math.max(1, Math.round(settings.hardCount));
  if (settings.warmupMin > 0) {
    segments.push({
      kind: "warmup",
      durationSec: Math.round(settings.warmupMin * 60),
      round: 0,
      rounds,
    });
  }
  for (let round = 1; round <= rounds; round += 1) {
    segments.push({
      kind: "hard",
      durationSec: Math.round(settings.hardMin * 60),
      round,
      rounds,
    });
    if (round < rounds && settings.recoveryMin > 0) {
      segments.push({
        kind: "recovery",
        durationSec: Math.round(settings.recoveryMin * 60),
        round,
        rounds,
      });
    }
  }
  if (settings.cooldownMin > 0) {
    segments.push({
      kind: "cooldown",
      durationSec: Math.round(settings.cooldownMin * 60),
      round: rounds,
      rounds,
    });
  }
  return segments;
}

export function phaseLabel(kind: PhaseKind): string {
  if (kind === "warmup") return "熱身";
  if (kind === "hard") return "辛苦";
  if (kind === "recovery") return "恢復";
  return "冷身";
}

export function phaseCue(kind: PhaseKind, sport: Sport): string {
  if (sport === "bike") {
    if (kind === "hard") return "踩快啲／加大阻力";
    return "慢慢踩";
  }
  if (kind === "hard") return "跑到好辛苦，講唔到完整句。跑步機可以用斜坡";
  if (kind === "recovery") return "行或者慢跑，唔好繼續辛苦跑";
  return "輕鬆跑或者行";
}

export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function parseSaved(raw: string | null): SavedTimer | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<SavedTimer>;
    if (!data.settings || typeof data.segmentIndex !== "number" || typeof data.remainingMs !== "number") {
      return null;
    }
    const sport: Sport = data.settings.sport === "run" ? "run" : "bike";
    const preset: Preset =
      data.settings.preset === "beginner" || data.settings.preset === "custom" ? data.settings.preset : "four";
    const settings = settingsForPreset(preset, sport, {
      sport,
      preset,
      warmupMin: Number(data.settings.warmupMin),
      hardMin: Number(data.settings.hardMin),
      hardCount: Number(data.settings.hardCount),
      recoveryMin: Number(data.settings.recoveryMin),
      cooldownMin: Number(data.settings.cooldownMin),
    });
    const segments = buildSegments(settings);
    if (segments.length === 0) return null;
    const segmentIndex = Math.min(Math.max(0, Math.floor(data.segmentIndex)), segments.length - 1);
    const status: TimerStatus =
      data.status === "running" || data.status === "paused" || data.status === "done" ? data.status : "idle";
    const remainingMs = Math.min(
      Math.max(0, data.remainingMs),
      segments[segmentIndex].durationSec * 1000,
    );
    return {
      settings,
      segmentIndex,
      remainingMs,
      status: status === "running" ? "paused" : status,
    };
  } catch {
    return null;
  }
}
