
/* ==========================================
   DISTWRICKED — PUBLIC WEBSITE ANALYTICS
   Anonymous visitor tracking
========================================== */

(() => {
  "use strict";

  const ENDPOINT =
    "https://nplljqcusvbwekxpkejg.supabase.co/functions/v1/track-event";

  const SUPABASE_KEY =
    window.DISTWRICKED_SUPABASE_PUBLISHABLE_KEY;

  if (!SUPABASE_KEY) {
    console.warn("Distwricked analytics: Supabase key unavailable.");
    return;
  }

  // Generate or retrieve an anonymous visitor ID.
  function getVisitorId() {
    const storageKey = "distwricked_visitor_id";

    try {
      let id = localStorage.getItem(storageKey);

      if (!id) {
        id = crypto.randomUUID
          ? crypto.randomUUID()
          : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
              /[xy]/g,
              c => {
                const r = Math.random() * 16 | 0;
                return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
              }
            );

        localStorage.setItem(storageKey, id);
      }

      return id;
    } catch {
      return crypto.randomUUID
        ? crypto.randomUUID()
        : "visitor-" + Date.now() + "-" + Math.random();
    }
  }

  const visitorId = getVisitorId();

  async function trackEvent(eventType, extra = {}) {
    try {
      const response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPABASE_KEY
        },
        body: JSON.stringify({
          event_type: eventType,
          visitor_id: visitorId,
          page_path: window.location.pathname,
          referrer: document.referrer || "",
          ...extra
        }),
        keepalive: true
      });

      if (!response.ok) {
        console.warn("Distwricked analytics event failed:", response.status);
      }
    } catch (error) {
      console.warn("Distwricked analytics unavailable:", error);
    }
  }

  // Record page visit.
  trackEvent("page_view");

  // Record article visit.
  const currentPage = window.location.pathname.toLowerCase();

  if (currentPage.endsWith("/article.html")) {
    const slug = new URLSearchParams(window.location.search)
      .get("slug");

    if (slug) {
      trackEvent("article_view", {
        article_slug: slug
      });
    }
  }

  // Listen for search events dispatched by the search engine.
  window.addEventListener("distwricked:search", event => {
    const term = event.detail?.search_term;

    if (typeof term === "string" && term.trim().length >= 2) {
      trackEvent("search", {
        search_term: term.trim().slice(0, 100)
      });
    }
  });

  // Optional public interface for other scripts.
  window.DistwrickedAnalytics = {
    trackSearch(term) {
      window.dispatchEvent(
        new CustomEvent("distwricked:search", {
          detail: { search_term: term }
        })
      );
    }
  };
})();
