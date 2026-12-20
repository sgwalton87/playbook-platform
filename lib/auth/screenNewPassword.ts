// The range API requires SHA-1 for lookup only. Supabase handles password storage.
const unavailable = "We couldn't check this password for known breaches. Please try again.";
const compromised = "This password appeared in a data breach. Choose a different password.";

export async function screenNewPassword(password: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
    const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const response = await fetch("https://api.pwnedpasswords.com/range/" + hex.slice(0, 5), {
      headers: { "Add-Padding": "true" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status !== 200) return unavailable;
    const entries = (await response.text()).trim().split(/\r?\n/);
    let populated = false;
    for (const entry of entries) {
      const match = /^([A-F0-9]{35}):(\d+)$/i.exec(entry);
      if (!match) return unavailable;
      if (Number(match[2]) === 0) continue;
      populated = true;
      if (match[1].toUpperCase() === hex.slice(5)) return compromised;
    }
    return populated ? null : unavailable;
  } catch {
    return unavailable;
  } finally {
    clearTimeout(timer);
  }
}
