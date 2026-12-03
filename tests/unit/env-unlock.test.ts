import { afterEach, describe, expect, it, vi } from "vitest";

async function loadEnv() {
  vi.resetModules();
  return import("@/lib/env");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("isReportUnlockedAll", () => {
  it("returns true only for the exact string '1'", async () => {
    const { isReportUnlockedAll } = await loadEnv();
    vi.stubEnv("REPORT_UNLOCK_ALL", "1");
    expect(isReportUnlockedAll()).toBe(true);
    vi.stubEnv("REPORT_UNLOCK_ALL", "true");
    expect(isReportUnlockedAll()).toBe(false);
    vi.stubEnv("REPORT_UNLOCK_ALL", "0");
    expect(isReportUnlockedAll()).toBe(false);
    vi.stubEnv("REPORT_UNLOCK_ALL", "");
    expect(isReportUnlockedAll()).toBe(false);
    vi.stubEnv("REPORT_UNLOCK_ALL", " 1 ");
    expect(isReportUnlockedAll()).toBe(false);
    vi.unstubAllEnvs();
    expect(isReportUnlockedAll()).toBe(false);
  });

  it("warns exactly once per process in production", async () => {
    vi.stubEnv("REPORT_UNLOCK_ALL", "1");
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { isReportUnlockedAll } = await loadEnv();
    expect(isReportUnlockedAll()).toBe(true);
    expect(isReportUnlockedAll()).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("report_unlock_all_enabled");
  });

  it("does not warn outside production", async () => {
    vi.stubEnv("REPORT_UNLOCK_ALL", "1");
    vi.stubEnv("NODE_ENV", "test");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { isReportUnlockedAll } = await loadEnv();
    expect(isReportUnlockedAll()).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});
