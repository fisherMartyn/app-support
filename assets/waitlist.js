(function (global) {
  "use strict";

  const ENDPOINT_PLACEHOLDER = "FORMSPREE_ENDPOINT_PENDING";

  function getConfiguredEndpoint(endpoint) {
    if (typeof endpoint !== "string") return null;
    const value = endpoint.trim();
    if (!value || value === ENDPOINT_PLACEHOLDER) return null;
    try {
      const url = new URL(value);
      const isFormspree = url.protocol === "https:" &&
        url.hostname === "formspree.io" &&
        /^\/f\/[^/]+\/?$/.test(url.pathname);
      return isFormspree ? url.href : null;
    } catch {
      return null;
    }
  }

  function normalizeEntry(entry) {
    const value = String(entry || "").trim();
    if (value.endsWith("_PENDING")) return null;
    if (/^entry\.\d+$/.test(value)) return value;
    if (/^\d+$/.test(value)) return `entry.${value}`;
    if (/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(value)) return value;
    return null;
  }

  function getGoogleFormConfig(config) {
    if (!config || typeof config.endpoint !== "string") return null;
    try {
      const url = new URL(config.endpoint.trim());
      const isGoogleForm = url.protocol === "https:" &&
        url.hostname === "docs.google.com" &&
        /^\/forms\/d\/e\/[^/]+\/viewform\/?$/.test(url.pathname);
      const isNetlifyForm = url.protocol === "https:" &&
        url.hostname.endsWith(".netlify.app") && url.pathname === "/";
      if (!isGoogleForm && !isNetlifyForm) return null;

      const emailEntry = normalizeEntry(config.emailEntry);
      const productEntry = normalizeEntry(config.productEntry);
      const sourceEntry = normalizeEntry(config.sourceEntry);
      if (!emailEntry || !productEntry || !sourceEntry) return null;
      return {
        endpoint: url.href,
        emailEntry,
        productEntry,
        sourceEntry,
        provider: isNetlifyForm ? "netlify" : "google"
      };
    } catch {
      return null;
    }
  }

  function createGoogleFormUrl(config, fields) {
    const google = getGoogleFormConfig(config);
    const email = String(fields.email || "").trim();
    if (!google || !email) return null;

    const url = new URL(google.endpoint);
    const params = new URLSearchParams(url.search);
    params.set(google.emailEntry, email);
    params.set(google.productEntry, String(config.product || ""));
    params.set(google.sourceEntry, String(fields.source || "").slice(0, 200));
    url.search = params.toString();
    return url.href;
  }

  function sourceFromSearch(search, fallback) {
    const params = new URLSearchParams(search || "");
    return (params.get("utm_content") || params.get("utm_source") || fallback || "").slice(0, 200);
  }

  function createReservation(options) {
    const endpoint = getConfiguredEndpoint(options.endpoint);
    const google = getGoogleFormConfig(options);
    const onState = typeof options.onState === "function" ? options.onState : () => {};
    const track = typeof options.track === "function" ? options.track : null;

    return async function reserve(fields) {
      if (!endpoint && !google) return "unconfigured";
      if (fields.honeypot) return "ignored";

      const email = String(fields.email || "").trim();
      if (!email) {
        onState("error");
        return "error";
      }

      if (google) {
        try {
          options.navigate(createGoogleFormUrl(options, fields));
        } catch {
          onState("error");
          return "error";
        }
        return "opened";
      }

      onState("submitting");
      try {
        const response = await options.fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Accept": "application/json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            email,
            product: options.product,
            source: String(fields.source || "").slice(0, 200),
            _gotcha: ""
          })
        });
        if (!response || !response.ok) throw new Error("Reservation request failed");
      } catch {
        onState("error");
        return "error";
      }

      onState("success");
      if (track) track(options.successEvent);
      return "success";
    };
  }

  function initWaitlist(doc) {
    const config = global.WAITLIST_CONFIG || {};
    const endpoint = getConfiguredEndpoint(config.endpoint);
    const google = getGoogleFormConfig(config);
    const enabled = Boolean(endpoint || google);

    doc.querySelectorAll("[data-waitlist-form]").forEach((form) => {
      const controls = form.querySelector("[data-waitlist-controls]");
      const emailInput = form.querySelector('input[name="email"]');
      const sourceInput = form.querySelector('input[name="source"]');
      const honeypot = form.querySelector('input[name="_gotcha"]');
      const submitButton = form.querySelector('[type="submit"]');
      const status = form.querySelector("[data-waitlist-status]");
      const fallback = form.querySelector("[data-waitlist-fallback]");
      const googlePrivacy = form.querySelector("[data-waitlist-google-privacy]");
      const formspreePrivacy = form.querySelector("[data-waitlist-formspree-privacy]");
      const netlifyPrivacy = form.querySelector("[data-waitlist-netlify-privacy]");
      const primary = doc.querySelector("[data-waitlist-primary]");
      const defaultLabel = submitButton.textContent;
      const submittingMessage = form.getAttribute("data-submitting-message") || "Submitting your reservation…";
      const errorMessage = form.getAttribute("data-error-message") || "We couldn't send your reservation. Try again, or use the email link below.";
      const trackedEvents = new Set();

      const trackOnce = (eventName) => {
        if (trackedEvents.has(eventName)) return;
        trackedEvents.add(eventName);
        if (global.umami && typeof global.umami.track === "function") {
          global.umami.track(eventName);
        }
      };

      const setState = (state) => {
        form.dataset.state = state;
        form.setAttribute("aria-busy", String(state === "submitting"));
        controls.hidden = state === "success";
        emailInput.readOnly = state === "submitting";
        submitButton.disabled = state === "submitting" || state === "success";
        submitButton.textContent = state === "submitting" ? "Submitting…" : defaultLabel;
        fallback.hidden = state !== "error";
        status.textContent = {
          submitting: submittingMessage,
          success: form.getAttribute("data-success-message"),
          error: errorMessage
        }[state] || "";
      };

      sourceInput.value = sourceFromSearch(
        global.location && global.location.search,
        sourceInput.value
      );
      googlePrivacy.hidden = !google || google.provider !== "google";
      formspreePrivacy.hidden = !endpoint;
      if (netlifyPrivacy) netlifyPrivacy.hidden = !google || google.provider !== "netlify";

      const reserve = createReservation({
        endpoint: config.endpoint || "",
        emailEntry: config.emailEntry,
        productEntry: config.productEntry,
        sourceEntry: config.sourceEntry,
        product: form.getAttribute("data-product"),
        successEvent: form.getAttribute("data-success-event"),
        fetchImpl: global.fetch ? global.fetch.bind(global) : null,
        navigate: (url) => global.location.assign(url),
        onState: setState,
        track: trackOnce
      });
      const ctaEvent = form.getAttribute("data-cta-event");

      submitButton.addEventListener("click", () => trackOnce(ctaEvent));
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        trackOnce(ctaEvent);
        if (!enabled) return;
        if (!form.checkValidity()) {
          form.reportValidity();
          return;
        }
        await reserve({
          email: emailInput.value,
          source: sourceInput.value,
          honeypot: honeypot.value
        });
      });

      if (enabled) {
        form.hidden = false;
        if (primary) primary.hidden = true;
      }
    });
  }

  const api = {
    getConfiguredEndpoint,
    getGoogleFormConfig,
    createGoogleFormUrl,
    sourceFromSearch,
    createReservation,
    initWaitlist
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.Waitlist = api;

  if (typeof document !== "undefined") initWaitlist(document);
})(typeof globalThis !== "undefined" ? globalThis : this);
