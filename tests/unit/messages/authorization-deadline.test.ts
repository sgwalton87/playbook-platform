import { expect, it, vi } from "vitest";
import { scheduleAuthorizationDeadline } from "@/lib/messages/authorization-deadline";

it("keeps a timeout for a deadline beyond the maximum browser delay", () => {
  vi.useFakeTimers();
  try {
    const maximumDelay = 2_147_483_647;
    const extraDelay = 3000;
    const onExpire = vi.fn();
    const cancel = scheduleAuthorizationDeadline(Date.now() + maximumDelay + extraDelay, onExpire);

    vi.advanceTimersByTime(maximumDelay);
    expect(onExpire).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(extraDelay);
    expect(onExpire).toHaveBeenCalledTimes(1);
    cancel();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
