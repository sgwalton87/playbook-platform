const maxTimerDelay = 2_147_483_647;

export function scheduleAuthorizationDeadline(deadline: number, onExpire: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  function schedule() {
    timer = setTimeout(() => {
      if (Date.now() >= deadline) onExpire();
      else schedule();
    }, Math.min(maxTimerDelay, Math.max(0, deadline - Date.now())));
  }
  schedule();
  return () => clearTimeout(timer);
}
