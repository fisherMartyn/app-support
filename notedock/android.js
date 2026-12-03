(() => {
  const analyticsEvents = new Set();
  const trackOnce = (eventName) => {
    if (analyticsEvents.has(eventName)) return;
    analyticsEvents.add(eventName);
    if (window.umami && typeof window.umami.track === "function") {
      window.umami.track(eventName);
    }
  };
  document.querySelectorAll('a[href^="mailto:"]').forEach((link) => {
    link.addEventListener("click", () => trackOnce("notedock_cta_click"));
  });

  const button = document.querySelector("[data-copy-application]");
  const status = document.querySelector("[data-copy-status]");
  if (!button || !status) return;

  const checklist = `Notedock Android Tester

Device and Android version:
NAS model and DSM version:
Note Station version:
How I use Note Station (devices, library size, attachments, encrypted notes, offline needs):
I can test for 14 consecutive days (yes/no):

I understand that I must not send my NAS password, API keys, session tokens, 2FA codes, recovery codes, or private note content.`;

  const fallbackCopy = () => {
    const field = document.createElement("textarea");
    field.value = checklist;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  };

  button.addEventListener("click", async () => {
    trackOnce("notedock_copy_application");
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(checklist);
        copied = true;
      } else {
        copied = fallbackCopy();
      }
    } catch {
      copied = fallbackCopy();
    }

    status.textContent = copied
      ? "Checklist copied. Paste it into your email—never add passwords, keys, tokens, or private notes."
      : "Copy was unavailable. Please use the four-item checklist above in your email.";
    if (copied) button.textContent = "Application checklist copied";
  });
})();
