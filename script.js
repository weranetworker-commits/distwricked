
// DISTWRICKED — Supabase-powered WHO ICD-11 database
// Includes CMS-powered published articles and anonymous search analytics.

const PAGE_SIZE = 50;
const SEARCH_LIMIT = 12;
const RELEASE_VERSION = "2025-01";

// SUPABASE CONNECTION
const supabaseClient = (() => {
  if (!window.supabase?.createClient) {
    console.error("Supabase library did not load.");
    return null;
  }

  if (
    !window.DISTWRICKED_SUPABASE_URL ||
    !window.DISTWRICKED_SUPABASE_PUBLISHABLE_KEY ||
    window.DISTWRICKED_SUPABASE_PUBLISHABLE_KEY.includes("PASTE_YOUR")
  ) {
    console.error("Check the Supabase URL and Publishable key in supabase-config.js.");
    return null;
  }

  return window.supabase.createClient(
    window.DISTWRICKED_SUPABASE_URL,
    window.DISTWRICKED_SUPABASE_PUBLISHABLE_KEY
  );
})();

// PAGE ELEMENTS
const searchResults = document.getElementById("searchResults");
const resultCount = document.getElementById("resultCount");
const emptyState = document.getElementById("emptyState");
const mainSearchInput = document.getElementById("mainSearchInput");
const heroSearchInput = document.getElementById("heroSearchInput");
const databaseRows = document.getElementById("databaseRows");
const databaseCount = document.getElementById("databaseCount");
const dialog = document.getElementById("recordDialog");
const dialogContent = document.getElementById("dialogContent");

let activeFilter = "all";
let currentDatabasePage = 0;
let searchRequestNumber = 0;
let searchDebounce;

const recordCache = new Map();

// GENERAL HELPERS
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function displayTitle(record) {
  return record.display_title || record.title || "Untitled classification";
}

function typeLabel(value) {
  const labels = {
    category: "Category",
    block: "Block",
    chapter: "Chapter"
  };

  return labels[value] || value || "Unspecified";
}

function setStatus(element, message) {
  if (element) element.textContent = message;
}

function getFilterButtons() {
  return document.querySelectorAll(".filter-button");
}

function updateFilterButtons() {
  getFilterButtons().forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.filter === activeFilter
    );
  });
}

function applyClassFilter(query) {
  if (activeFilter !== "all") {
    return query.eq("class_kind", activeFilter);
  }

  return query;
}

function cleanSearchTerm(value) {
  return String(value || "")
    .trim()
    .replace(/[(),.%'"\\]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 100);
}

function rememberRecords(records) {
  records.forEach(record => {
    recordCache.set(String(record.id), record);
  });
}

// SEARCH MESSAGES
function showSearchMessage(message) {
  if (searchResults) {
    searchResults.innerHTML = "";
    searchResults.hidden = true;
  }

  if (emptyState) {
    emptyState.hidden = false;
    emptyState.textContent = message;
  }
}

// SEARCH RESULTS
function renderSearchCards(records) {
  if (!searchResults) return;

  rememberRecords(records);

  if (emptyState) {
    emptyState.hidden = true;
  }

  searchResults.innerHTML = records.map(record => `
    <article
      class="result-card"
      tabindex="0"
      role="button"
      data-record="${escapeHTML(record.id)}"
      aria-label="View ${escapeHTML(displayTitle(record))} classification"
    >
      <div class="card-top">
        <span class="code-chip">${escapeHTML(record.code || "No code")}</span>
        <span class="record-type">WHO ICD-11</span>
      </div>

      <h3>${escapeHTML(displayTitle(record))}</h3>

      <p>
        ${escapeHTML(typeLabel(record.class_kind))}
        ${record.chapter_no ? ` · Chapter ${escapeHTML(record.chapter_no)}` : ""}
      </p>

      <div class="card-bottom">
        <span>${escapeHTML(record.release_version || RELEASE_VERSION)}</span>
        <span class="card-arrow">↗</span>
      </div>
    </article>
  `).join("");

  searchResults.hidden = records.length === 0;

  bindRecordOpeners(searchResults);
}

async function renderSearch(query = "") {
  if (!supabaseClient) {
    showSearchMessage(
      "Database connection is not configured. Check supabase-config.js."
    );

    setStatus(resultCount, "Database connection unavailable");
    return;
  }

  const requestNumber = ++searchRequestNumber;
  const term = cleanSearchTerm(query);

  if (term.length === 1) {
    showSearchMessage("Enter at least two characters to search.");
    setStatus(resultCount, "Search needs more characters");
    return;
  }

  setStatus(resultCount, "Searching WHO ICD-11 records...");

  let request = supabaseClient
    .from("icd11_records")
    .select(
      "id, title, display_title, code, class_kind, chapter_no, block_id, depth_in_kind, is_residual, is_leaf, primary_tabulation, release_version",
      { count: "exact" }
    )
    .eq("release_version", RELEASE_VERSION)
    .order("display_title", {
      ascending: true,
      nullsFirst: false
    })
    .limit(SEARCH_LIMIT);

  request = applyClassFilter(request);

  if (term) {
    request = request.or(
      `title.ilike.%${term}%,display_title.ilike.%${term}%,code.ilike.%${term}%`
    );
  }

  const { data, error, count } = await request;

  if (requestNumber !== searchRequestNumber) return;

  if (error) {
    console.error("Search error:", error);

    showSearchMessage(
      "We couldn't retrieve search results. Please try again."
    );

    setStatus(resultCount, "Search unavailable");
    return;
  }

  const records = data || [];
  const normalizedTerm = term.toLowerCase().trim();

  const rankedRecords = [...records].sort((a, b) => {
    function score(record) {
      const name = displayTitle(record).toLowerCase().trim();
      const code = String(record.code || "").toLowerCase().trim();

      if (name === normalizedTerm || code === normalizedTerm) return 1;
      if (name.startsWith(normalizedTerm)) return 2;
      if (code.startsWith(normalizedTerm)) return 3;
      if (name.includes(normalizedTerm)) return 4;
      if (code.includes(normalizedTerm)) return 5;

      return 6;
    }

    return score(a) - score(b);
  });

  renderSearchCards(rankedRecords);

  if (records.length === 0) {
    showSearchMessage(
      "No matching WHO ICD-11 records found. Try another search."
    );
  } else if (term) {
    setStatus(
      resultCount,
      `${count ?? records.length} matching record${count === 1 ? "" : "s"}`
    );
  } else {
    setStatus(
      resultCount,
      `Showing ${records.length} records from the WHO ICD-11 database`
    );
  }
}

// DATABASE PAGINATION
function ensurePaginationElement() {
  let pagination = document.getElementById("databasePagination");

  if (!pagination && databaseRows) {
    const tableWrap = databaseRows.closest(".database-table-wrap");

    if (tableWrap) {
      pagination = document.createElement("div");
      pagination.id = "databasePagination";
      pagination.className = "database-pagination";
      pagination.setAttribute("aria-label", "Database pagination");

      tableWrap.appendChild(pagination);
    }
  }

  return pagination;
}

function renderPagination(totalRecords) {
  const pagination = ensurePaginationElement();
  if (!pagination) return;

  const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));

  const firstRecord = totalRecords === 0
    ? 0
    : currentDatabasePage * PAGE_SIZE + 1;

  const lastRecord = Math.min(
    (currentDatabasePage + 1) * PAGE_SIZE,
    totalRecords
  );

  pagination.innerHTML = `
    <button
      type="button"
      class="page-button"
      data-page="previous"
      ${currentDatabasePage === 0 ? "disabled" : ""}
    >
      Previous
    </button>

    <span class="page-status">
      ${firstRecord}–${lastRecord} of ${totalRecords.toLocaleString()}
      · Page ${currentDatabasePage + 1} of ${totalPages}
    </span>

    <button
      type="button"
      class="page-button"
      data-page="next"
      ${currentDatabasePage >= totalPages - 1 ? "disabled" : ""}
    >
      Next
    </button>
  `;

  pagination.querySelector('[data-page="previous"]')
    ?.addEventListener("click", () => {
      if (currentDatabasePage > 0) {
        currentDatabasePage--;
        renderDatabase();
      }
    });

  pagination.querySelector('[data-page="next"]')
    ?.addEventListener("click", () => {
      if (currentDatabasePage < totalPages - 1) {
        currentDatabasePage++;
        renderDatabase();
      }
    });
}

// WHO ICD-11 DATABASE
async function renderDatabase() {
  if (!supabaseClient || !databaseRows) {
    if (databaseRows) {
      databaseRows.innerHTML = `
        <tr>
          <td colspan="4">Database connection is not configured.</td>
        </tr>
      `;
    }

    return;
  }

  databaseRows.innerHTML = `
    <tr>
      <td colspan="4">Loading WHO classification records...</td>
    </tr>
  `;

  let request = supabaseClient
    .from("icd11_records")
    .select(
      "id, title, display_title, code, class_kind, chapter_no, block_id, depth_in_kind, is_residual, is_leaf, primary_tabulation, release_version",
      { count: "exact" }
    )
    .eq("release_version", RELEASE_VERSION)
    .order("title", { ascending: true })
    .range(
      currentDatabasePage * PAGE_SIZE,
      currentDatabasePage * PAGE_SIZE + PAGE_SIZE - 1
    );

  request = applyClassFilter(request);

  const { data, error, count } = await request;

  if (error) {
    console.error("Database loading error:", error);

    databaseRows.innerHTML = `
      <tr>
        <td colspan="4">
          Unable to load records. Please refresh and try again.
        </td>
      </tr>
    `;

    setStatus(databaseCount, "Database unavailable");
    renderPagination(0);

    return;
  }

  const records = data || [];
  const totalRecords = count || 0;

  rememberRecords(records);

  databaseRows.innerHTML = records.map(record => `
    <tr>
      <td>${escapeHTML(displayTitle(record))}</td>

      <td>
        <span class="table-code">
          ${escapeHTML(record.code || "—")}
        </span>
      </td>

      <td>${escapeHTML(typeLabel(record.class_kind))}</td>

      <td>
        <button
          type="button"
          class="row-open"
          data-record="${escapeHTML(record.id)}"
        >
          View record
        </button>
      </td>
    </tr>
  `).join("");

  if (records.length === 0) {
    databaseRows.innerHTML = `
      <tr>
        <td colspan="4">
          No records found in this classification type.
        </td>
      </tr>
    `;
  }

  setStatus(
    databaseCount,
    `${totalRecords.toLocaleString()} RECORDS`
  );

  const allCount = document.getElementById("allCount");

  if (allCount && activeFilter === "all") {
    allCount.textContent = totalRecords.toLocaleString();
  }

  renderPagination(totalRecords);
  bindRecordOpeners(databaseRows);
}

// DATABASE RECORD DETAILS
function bindRecordOpeners(container) {
  container.querySelectorAll("[data-record]").forEach(element => {
    if (element.dataset.bound === "true") return;

    element.dataset.bound = "true";

    const open = () => openRecord(element.dataset.record);

    element.addEventListener("click", open);

    if (element.tagName === "ARTICLE") {
      element.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      });
    }
  });
}

function detailValue(value) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  return String(value);
}

function openRecord(id) {
  const record = recordCache.get(String(id));

  if (!record || !dialog || !dialogContent) return;

  dialogContent.innerHTML = `
    <h2>${escapeHTML(displayTitle(record))}</h2>

    <span class="dialog-code">
      ICD-11 code: ${escapeHTML(detailValue(record.code))}
    </span>

    <div class="record-detail-list">
      <p>
        <strong>Official WHO title:</strong>
        ${escapeHTML(detailValue(record.title))}
      </p>

      <p>
        <strong>Classification type:</strong>
        ${escapeHTML(typeLabel(record.class_kind))}
      </p>

      <p>
        <strong>Chapter:</strong>
        ${escapeHTML(detailValue(record.chapter_no))}
      </p>

      <p>
        <strong>Block ID:</strong>
        ${escapeHTML(detailValue(record.block_id))}
      </p>

      <p>
        <strong>Depth in hierarchy:</strong>
        ${escapeHTML(detailValue(record.depth_in_kind))}
      </p>

      <p>
        <strong>Residual category:</strong>
        ${escapeHTML(detailValue(record.is_residual))}
      </p>

      <p>
        <strong>Leaf record:</strong>
        ${escapeHTML(detailValue(record.is_leaf))}
      </p>

      <p>
        <strong>Primary tabulation:</strong>
        ${escapeHTML(detailValue(record.primary_tabulation))}
      </p>

      <p>
        <strong>WHO release:</strong>
        ${escapeHTML(detailValue(record.release_version))}
      </p>
    </div>

    <p>
      This is a classification record from the WHO ICD-11 MMS.
      It is not, by itself, a complete medical article or treatment guide.
    </p>
  `;

  if (typeof dialog.showModal === "function") {
    dialog.showModal();
  }
}

// SEARCH ACTION
function runSearch(value) {
  activeFilter = "all";
  currentDatabasePage = 0;

  updateFilterButtons();

  if (mainSearchInput) mainSearchInput.value = value;
  if (heroSearchInput) heroSearchInput.value = value;

  const resultsArea = document.getElementById("searchResultsArea");

  if (resultsArea) {
    resultsArea.hidden = false;
  }

  renderSearch(value);

  resultsArea?.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}
// CMS-POWERED PUBLISHED ARTICLES
async function renderArticleCards() {
  const articleContainer = document.getElementById("articleCards");

  if (!articleContainer) return;

  if (!supabaseClient) {
    articleContainer.textContent =
      "Articles are temporarily unavailable.";

    return;
  }

  articleContainer.textContent = "Loading published articles...";

  try {
    const { data, error } = await supabaseClient
      .from("cms_articles")
      .select(`
        title,
        slug,
        category,
        summary,
        thumbnail_url,
        thumbnail_alt,
        updated_at
      `)
      .eq("status", "published")
      .order("updated_at", { ascending: false });

    if (error) {
      console.error("CMS articles loading error:", error);

      articleContainer.textContent =
        "Unable to load articles. Please try again later.";

      return;
    }

    if (!data || data.length === 0) {
      articleContainer.textContent =
        "No published articles available yet.";

      return;
    }

    articleContainer.innerHTML = data.map((item, index) => {
      let thumbnail = "";

      if (item.thumbnail_url) {
        try {
          const imageURL = new URL(item.thumbnail_url);

          if (imageURL.protocol === "https:") {
            thumbnail = `
              <img
                class="article-thumbnail"
                src="${escapeHTML(imageURL.href)}"
                alt="${escapeHTML(
                  item.thumbnail_alt || item.title || "Article image"
                )}"
                loading="lazy"
              >
            `;
          }
        } catch {
          console.warn("Invalid article thumbnail URL.");
        }
      }

      const articleTitle = escapeHTML(
        item.title || "Untitled article"
      );

      const articleCategory = escapeHTML(
        item.category || "KNOWLEDGE"
      );

      const articleSummary = escapeHTML(
        item.summary || ""
      );

      const articleLink = item.slug
        ? `article.html?slug=${encodeURIComponent(item.slug)}`
        : "#articles";

      return `
        <article class="article-card">

          ${thumbnail}

          <div class="article-number">
            ${String(index + 1).padStart(2, "0")} / ${articleCategory}
          </div>

          <h3>${articleTitle}</h3>

          <p>${articleSummary}</p>

          <a
            class="article-read-btn"
            href="${articleLink}"
          >
            Read Article →
          </a>

        </article>
      `;
    }).join("");

    // Hide broken thumbnails without affecting article cards.
    articleContainer.querySelectorAll(".article-thumbnail")
      .forEach(image => {
        image.addEventListener("error", () => {
          image.hidden = true;
        }, { once: true });
      });

  } catch (error) {
    console.error("Unexpected CMS article error:", error);

    articleContainer.textContent =
      "Unable to load articles. Please try again later.";
  }
}

// HERO SEARCH FORM
document.getElementById("heroSearchForm")
  ?.addEventListener("submit", event => {
    event.preventDefault();
    runSearch(heroSearchInput?.value || "");
  });

// MAIN SEARCH FIELD
mainSearchInput?.addEventListener("input", () => {
  clearTimeout(searchDebounce);

  searchDebounce = setTimeout(() => {
    renderSearch(mainSearchInput.value);
  }, 300);
});

// CLEAR SEARCH
document.getElementById("clearSearch")
  ?.addEventListener("click", () => {
    if (mainSearchInput) mainSearchInput.value = "";
    if (heroSearchInput) heroSearchInput.value = "";

    activeFilter = "all";
    currentDatabasePage = 0;

    updateFilterButtons();

    renderSearch("");
    renderDatabase();

    mainSearchInput?.focus();
  });

// SEARCH HINT BUTTONS
document.querySelectorAll("[data-search]").forEach(button => {
  button.addEventListener("click", () => {
    runSearch(button.dataset.search);
  });
});

// DATABASE CLASSIFICATION FILTERS
getFilterButtons().forEach(button => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter || "all";
    currentDatabasePage = 0;

    updateFilterButtons();

    renderSearch(mainSearchInput?.value || "");
    renderDatabase();
  });
});

// OPTIONAL SEARCH LINKS
document.querySelectorAll("[data-search-link]").forEach(link => {
  link.addEventListener("click", () => {
    runSearch(link.dataset.searchLink || "");
  });
});

// RECORD DIALOG
document.getElementById("dialogClose")
  ?.addEventListener("click", () => {
    dialog?.close();
  });

dialog?.addEventListener("click", event => {
  if (event.target === dialog) {
    dialog.close();
  }
});

// MOBILE NAVIGATION
document.getElementById("menuToggle")
  ?.addEventListener("click", () => {
    const nav = document.getElementById("mainNav");
    const toggle = document.getElementById("menuToggle");

    if (!nav || !toggle) return;

    const expanded = nav.classList.toggle("open");

    toggle.setAttribute("aria-expanded", String(expanded));
  });

document.querySelectorAll("#mainNav a").forEach(link => {
  link.addEventListener("click", () => {
    document.getElementById("mainNav")
      ?.classList.remove("open");

    document.getElementById("menuToggle")
      ?.setAttribute("aria-expanded", "false");
  });
});

// INITIAL PAGE SETUP
const yearElement = document.getElementById("year");

if (yearElement) {
  yearElement.textContent = new Date().getFullYear();
}

renderArticleCards();
renderSearch("");
renderDatabase();
