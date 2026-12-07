
// DISTWRICKED — Supabase-powered WHO ICD-11 database
// Uses the public read-only access policy configured in Supabase.

const PAGE_SIZE = 50;
const SEARCH_LIMIT = 12;
const RELEASE_VERSION = "2025-01";

const articlePreviews = [
  {
    number: "01",
    title: "Infectious diseases",
    description: "An introduction to diseases caused by infectious agents and how they are classified."
  },
  {
    number: "02",
    title: "Understanding disease classification",
    description: "Learn how structured classification systems organise health conditions."
  },
  {
    number: "03",
    title: "Using medical information responsibly",
    description: "Understand the importance of evidence, references and professional medical guidance."
  }
];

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
  // Remove characters that can interfere with Supabase .or() syntax.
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

function renderSearchCards(records) {
  if (!searchResults) return;

  rememberRecords(records);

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
    showSearchMessage("Database connection is not configured. Check supabase-config.js.");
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
    .order("display_title", { ascending: true, nullsFirst: false })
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
    showSearchMessage("We couldn't retrieve search results. Please try again.");
    setStatus(resultCount, "Search unavailable");
    return;
  }

 const records = data || [];

const normalizedTerm = term.toLowerCase().trim();

const rankedRecords = [...records].sort((a, b) => {
  function score(record) {
    const name = displayTitle(record).toLowerCase().trim();
    const code = String(record.code || "").toLowerCase().trim();

    // Exact disease-name or code match
    if (name === normalizedTerm || code === normalizedTerm) return 1;

    // Disease name begins with the search
    if (name.startsWith(normalizedTerm)) return 2;

    // Code begins with the search
    if (code.startsWith(normalizedTerm)) return 3;

    // Name contains the search
    if (name.includes(normalizedTerm)) return 4;

    // Code contains the search
    if (code.includes(normalizedTerm)) return 5;

    return 6;
  }

  return score(a) - score(b);
});

renderSearchCards(rankedRecords);

  if (records.length === 0) {
    showSearchMessage("No matching WHO ICD-11 records found. Try another search.");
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

async function renderDatabase() {
  if (!supabaseClient || !databaseRows) {
    if (databaseRows) {
      databaseRows.innerHTML = `
        <tr><td colspan="4">Database connection is not configured.</td></tr>
      `;
    }
    return;
  }

  databaseRows.innerHTML = `
    <tr><td colspan="4">Loading WHO classification records...</td></tr>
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
      <tr><td colspan="4">Unable to load records. Please refresh and try again.</td></tr>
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
      <td><span class="table-code">${escapeHTML(record.code || "—")}</span></td>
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
      <tr><td colspan="4">No records found in this classification type.</td></tr>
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
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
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
      <p><strong>Official WHO title:</strong> ${escapeHTML(detailValue(record.title))}</p>
      <p><strong>Classification type:</strong> ${escapeHTML(typeLabel(record.class_kind))}</p>
      <p><strong>Chapter:</strong> ${escapeHTML(detailValue(record.chapter_no))}</p>
      <p><strong>Block ID:</strong> ${escapeHTML(detailValue(record.block_id))}</p>
      <p><strong>Depth in hierarchy:</strong> ${escapeHTML(detailValue(record.depth_in_kind))}</p>
      <p><strong>Residual category:</strong> ${escapeHTML(detailValue(record.is_residual))}</p>
      <p><strong>Leaf record:</strong> ${escapeHTML(detailValue(record.is_leaf))}</p>
      <p><strong>Primary tabulation:</strong> ${escapeHTML(detailValue(record.primary_tabulation))}</p>
      <p><strong>WHO release:</strong> ${escapeHTML(detailValue(record.release_version))}</p>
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

function runSearch(value) {
  activeFilter = "all";
  currentDatabasePage = 0;
  updateFilterButtons();

  if (mainSearchInput) mainSearchInput.value = value;
  if (heroSearchInput) heroSearchInput.value = value;

  renderSearch(value);

  document.getElementById("search")
    ?.scrollIntoView({ behavior: "smooth" });
}

function renderArticleCards() {
  const articleContainer = document.getElementById("articleCards");
  if (!articleContainer) return;

  articleContainer.innerHTML = articlePreviews.map(item => `
    <article class="article-card">
      <div class="article-number">${escapeHTML(item.number)} / KNOWLEDGE</div>
      <h3>${escapeHTML(item.title)}</h3>
      <p>${escapeHTML(item.description)}</p>
      <button
        class="article-read-btn"
        type="button"
        data-article="${escapeHTML(item.number)}"
      >
        Read Article →
      </button>
    </article>
  `).join("");

  articleContainer.querySelectorAll("[data-article]").forEach(button => {
    button.addEventListener("click", () => {
      openArticle(button.dataset.article);
    });
  });
}

function openArticle(articleNumber) {
  window.location.href =
    `article.html?article=${encodeURIComponent(articleNumber)}`;
}

// Hero search form
document.getElementById("heroSearchForm")?.addEventListener("submit", event => {
  event.preventDefault();
  runSearch(heroSearchInput?.value || "");
});

// Main search field — debounce requests while the user types.
mainSearchInput?.addEventListener("input", () => {
  clearTimeout(searchDebounce);

  searchDebounce = setTimeout(() => {
    renderSearch(mainSearchInput.value);
  }, 300);
});

// Clear search
document.getElementById("clearSearch")?.addEventListener("click", () => {
  if (mainSearchInput) mainSearchInput.value = "";
  if (heroSearchInput) heroSearchInput.value = "";

  activeFilter = "all";
  currentDatabasePage = 0;
  updateFilterButtons();

  renderSearch("");
  renderDatabase();
  mainSearchInput?.focus();
});

// Search hint buttons
document.querySelectorAll("[data-search]").forEach(button => {
  button.addEventListener("click", () => {
    runSearch(button.dataset.search);
  });
});

// Database classification filters
getFilterButtons().forEach(button => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.filter || "all";
    currentDatabasePage = 0;

    updateFilterButtons();
    renderSearch(mainSearchInput?.value || "");
    renderDatabase();
  });
});

// Optional article/search links already present in the page
document.querySelectorAll("[data-search-link]").forEach(link => {
  link.addEventListener("click", () => {
    runSearch(link.dataset.searchLink || "");
  });
});

// Record dialog
document.getElementById("dialogClose")?.addEventListener("click", () => {
  dialog?.close();
});

dialog?.addEventListener("click", event => {
  if (event.target === dialog) dialog.close();
});

// Mobile navigation
document.getElementById("menuToggle")?.addEventListener("click", () => {
  const nav = document.getElementById("mainNav");
  const toggle = document.getElementById("menuToggle");

  if (!nav || !toggle) return;

  const expanded = nav.classList.toggle("open");
  toggle.setAttribute("aria-expanded", String(expanded));
});

document.querySelectorAll("#mainNav a").forEach(link => {
  link.addEventListener("click", () => {
    document.getElementById("mainNav")?.classList.remove("open");
    document.getElementById("menuToggle")
      ?.setAttribute("aria-expanded", "false");
  });
});

// Initial page setup
const yearElement = document.getElementById("year");
if (yearElement) yearElement.textContent = new Date().getFullYear();

renderArticleCards();
renderSearch("");
renderDatabase();
