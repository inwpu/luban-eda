import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { LcedaCli } from "@luban/eda";

const execFileAsync = promisify(execFile);

export interface HealthCheck {
  id: string;
  name: string;
  ok: boolean;
  detail: string;
}

export interface HealthReport {
  ok: boolean;
  time: string;
  checks: HealthCheck[];
}

export async function collectHealth(): Promise<HealthReport> {
  const checks: HealthCheck[] = [];

  checks.push({
    id: "node",
    name: "Node.js",
    ok: Number(process.versions.node.split(".")[0]) >= 22,
    detail: process.version
  });

  try {
    const { stdout } = await execFileAsync("pi", ["--version"], { timeout: 10_000 });
    const version = stdout.trim();
    checks.push({
      id: "pi",
      name: "Pi runtime",
      ok: version === "1.7.0",
      detail: version === "1.7.0" ? version : `${version} (expected 1.7.0)`
    });
  } catch (error) {
    checks.push({ id: "pi", name: "Pi runtime", ok: false, detail: String(error) });
  }

  try {
    const cli = await LcedaCli.create({ timeoutMs: 30_000 });
    const info = await cli.detect();
    checks.push({
      id: "lceda",
      name: "JLCEDA Pro CLI",
      ok: /^4\./.test(info.version),
      detail: `${info.version} · ${info.edition} · ${info.executable}`
    });
    const doctor = await cli.doctor();
    if (doctor.ok) {
      const value = doctor.value as { endpoint?: string; connected?: boolean; bridgeVersion?: string; versionMatch?: boolean };
      checks.push({
        id: "lceda-bridge",
        name: "Editor bridge",
        ok: Boolean(value.connected),
        detail: value.connected
          ? `${value.endpoint ?? "?"} · bridge ${value.bridgeVersion ?? "?"} · match ${value.versionMatch}`
          : "not connected — open the editor or start a session"
      });
    } else {
      checks.push({
        id: "lceda-bridge",
        name: "Editor bridge",
        ok: false,
        detail: JSON.stringify(doctor.error)
      });
    }
    const mode = await cli.mode();
    checks.push({
      id: "lceda-mode",
      name: "Run mode",
      ok: mode.ok,
      detail: mode.ok ? String((mode.value as { mode?: string }).mode ?? "?") : "unavailable"
    });
  } catch (error) {
    checks.push({ id: "lceda", name: "JLCEDA Pro CLI", ok: false, detail: String(error) });
  }

  checks.push({
    id: "deepseek",
    name: "DeepSeek key",
    ok: Boolean(process.env.DEEPSEEK_API_KEY),
    detail: process.env.DEEPSEEK_API_KEY
      ? `${process.env.DEEPSEEK_API_KEY.slice(0, 4)}…${process.env.DEEPSEEK_API_KEY.slice(-4)}`
      : "not set — reviewers can enter their own key in Settings"
  });

  return {
    ok: checks.every((check) => check.ok || check.id === "deepseek"),
    time: new Date().toISOString(),
    checks
  };
}
