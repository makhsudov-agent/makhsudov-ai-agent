/* Instagram Desktop Pro Studio: rasmiy Graph API + lokal arxiv + Honista-inspired qulay boshqaruv. */
window.InstagramView = (() => {
  const PREFS_KEY = "mk.instagram.prefs.v1";
  const DRAFTS_KEY = "mk.instagram.drafts.v1";
  const DEFAULT_PREFS = {
    theme: "instagram", // instagram | emerald | ocean | gold | minimal
    density: "normal",  // compact | normal | wide
    viewMode: "grid",   // grid | list
    showCaptions: true,
    showStatsOnCards: true,
  };
  const THEMES = [
    ["instagram", "Instagram", "linear-gradient(135deg, #f9ce34, #ee2a7b 55%, #6228d7)", "#d62976", "#6d3bd1"],
    ["emerald", "Zumrad", "linear-gradient(135deg, #10b981, #059669 55%, #047857)", "#10b981", "#059669"],
    ["ocean", "Okean", "linear-gradient(135deg, #38bdf8, #2563eb 55%, #4f46e5)", "#38bdf8", "#2563eb"],
    ["gold", "Oltin", "linear-gradient(135deg, #fbbf24, #d97706 55%, #9a3412)", "#f59e0b", "#b45309"],
    ["minimal", "Minimal", "linear-gradient(135deg, #64748b, #475569 55%, #334155)", "#94a3b8", "#475569"],
  ];

  const loadStorage = (key, fallback) => {
    try {
      if (typeof localStorage === "undefined") return fallback;
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  };
  const saveStorage = (key, value) => {
    try {
      if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(value));
    } catch { /* storage cheklangan bo'lishi mumkin */ }
  };

  const S = {
    active: false,
    bound: false,
    status: null,
    profile: null,
    connected: false,
    media: [],
    stories: [],
    storiesError: "",
    archive: [],
    insights: null,
    insightsPeriod: "day",
    insightsLoading: false,
    insightsError: "",
    tab: "media",
    showSetup: false,
    loading: false,
    loadingMore: false,
    error: "",
    request: 0,
    nextCursor: "",
    feedQuery: "",
    feedFilter: "all",   // all | IMAGE | VIDEO | REELS | CAROUSEL_ALBUM
    feedSort: "newest",  // newest | oldest | likes | comments
    archiveQuery: "",
    archiveFilter: "all", // all | image | video | STORY | PROFILE | missing | expired
    publishType: "REELS",
    carouselSlides: [
      { type: "IMAGE", url: "", thumbnailUrl: "" },
      { type: "IMAGE", url: "", thumbnailUrl: "" },
    ],
    drafts: Array.isArray(loadStorage(DRAFTS_KEY, [])) ? loadStorage(DRAFTS_KEY, []) : [],
    prefs: { ...DEFAULT_PREFS, ...(loadStorage(PREFS_KEY, {}) || {}) },
    preview: null,
    previewMedia: null,
    previewSlideIndex: 0,
    previewInsights: null,
    previewInsightsLoading: false,
    previewInsightsError: "",
    comments: [],
    commentsLoading: false,
    commentsError: "",
    commentsMediaId: "",
    commentsNextCursor: "",
    commentsLoadingMore: false,
    commentRequest: 0,
    replyOpenId: "",
    privateReplyOpenId: "",
    messages: [],
    messagesLoading: false,
    messagesLoaded: false,
    messagesError: "",
    busy: new Set(),
    oauthBusy: false,
    tokenBusy: false,
    oauthDiscovery: null,
  };

  const node = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  const toast = (message, type = "info") => {
    if (typeof showToast === "function") showToast(message, type);
  };
  const api = (name, ...args) => {
    const fn = window.desktopAPI?.[name];
    if (typeof fn !== "function") return Promise.resolve({ ok: false, error: "Desktop API mavjud emas" });
    try { return Promise.resolve(fn(...args)); }
    catch (error) { return Promise.resolve({ ok: false, error: error?.message || "API xatosi" }); }
  };
  const number = (value) => {
    const n = Number(value || 0);
    try { return new Intl.NumberFormat("uz-UZ").format(n); }
    catch { return String(n); }
  };
  const date = (value) => {
    if (!value) return "";
    const n = Number(value);
    const d = Number.isFinite(n) && n > 0 ? new Date(n < 1e12 ? n * 1000 : n) : new Date(value);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("uz-UZ");
  };
  const fileSize = (value) => {
    let size = Number(value || 0);
    if (!Number.isFinite(size) || size <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return `${size.toFixed(unit ? 1 : 0)} ${units[unit]}`;
  };
  const isReelItem = (item) => String(item?.media_product_type || "").toUpperCase() === "REELS";
  const isVideoItem = (item) => {
    const type = String(item?.media_type || "").toUpperCase();
    return type === "VIDEO" || type === "REELS" || isReelItem(item);
  };
  const isCarouselItem = (item) => String(item?.media_type || "").toUpperCase() === "CAROUSEL_ALBUM";
  const carouselChildren = (item) => Array.isArray(item?.children?.data) ? item.children.data : [];
  const typeLabel = (type, productType = "") => {
    const value = String(type || "IMAGE").toUpperCase();
    const product = String(productType || "").toUpperCase();
    if (product === "REELS" || value === "REELS") return "Reels";
    if (value === "VIDEO") return "Video";
    if (value === "CAROUSEL_ALBUM" || value === "CAROUSEL") return "Carousel";
    if (value === "STORY" || value === "STORIES") return "Story";
    if (value === "PROFILE") return "Profil";
    return "Rasm";
  };
  const insightLabel = (name) => ({
    reach: "Qamrov (Reach)",
    views: "Ko‘rishlar (Views)",
    likes: "Layklar",
    comments: "Kommentariyalar",
    shares: "Ulashishlar",
    saved: "Saqlanganlar",
    saves: "Saqlanganlar",
    total_interactions: "Jami faollik",
    accounts_engaged: "Faol akkauntlar",
    profile_views: "Profil ko‘rishlari",
    follower_count: "Obunachi o‘sishi",
    ig_reels_avg_watch_time: "O‘rtacha ko‘rish vaqti (ms)",
    ig_reels_video_view_total_time: "Jami ko‘rish vaqti (ms)",
  })[name] || name;

  const loading = (text = "Yuklanmoqda...") => `<div class="instagram-loading">${esc(text)}</div>`;
  const empty = (text) => `<div class="instagram-empty">${esc(text)}</div>`;
  const notice = (text, kind = "") => `<div class="instagram-notice ${kind}">${esc(text)}</div>`;

  function applyTheme() {
    const view = node("view-instagram");
    if (!view || !view.style) return;
    const preset = THEMES.find((row) => row[0] === S.prefs.theme) || THEMES[0];
    view.style.setProperty?.("--ig-gradient", preset[2]);
    view.style.setProperty?.("--ig-accent", preset[3]);
    view.style.setProperty?.("--ig-accent-2", preset[4]);
    view.dataset && (view.dataset.igTheme = preset[0]);
    view.dataset && (view.dataset.igDensity = S.prefs.density || "normal");
  }

  function statusChip() {
    const chip = node("instagramStatusChip");
    if (!chip) return;
    chip.className = "instagram-status-chip";
    if (S.loading && !S.status) chip.textContent = "Tekshirilmoqda...";
    else if (S.status?.ok === false || S.status?.graphVersionValid === false) {
      chip.textContent = "Sozlama xatosi";
      chip.classList.add("error");
    } else if (S.connected) {
      chip.textContent = `Instagram ulangan · ${S.status?.graphVersion || "v22.0"}`;
      chip.classList.add("connected");
    } else if (S.status?.configured) {
      chip.textContent = "Sozlangan · tekshiring";
    } else {
      chip.textContent = "Ulangan emas";
    }
  }

  function setup() {
    const st = S.status || {};
    const mode = ["manual", "instagram_login", "unified_login"].includes(st.authMode) ? st.authMode : "manual";
    const tokBadge = st.hasToken ? `<span class="ig-pill ok">Saqlangan ✓</span>` : `<span class="ig-pill">Kiritilmagan</span>`;
    const appBadge = st.hasAppId ? `<span class="ig-pill ok">Saqlangan ✓</span>` : `<span class="ig-pill">Kerak</span>`;
    const secBadge = st.hasAppSecret ? `<span class="ig-pill ok">Saqlangan ✓</span>` : `<span class="ig-pill">Kerak</span>`;
    const versionErr = st.graphVersionValid === false ? notice(st.graphVersionError || "Graph versiyasi noto‘g‘ri", "error") : "";
    const expiryBadge = st.tokenExpired
      ? `<span class="ig-pill no">Token muddati tugagan</span>`
      : (st.tokenExpiresAt ? `<span class="ig-pill">Token muddati: ${esc(date(st.tokenExpiresAt))}</span>` : "");
    const modeOptions = [
      ["manual", "Qo‘lda access token (mavjud usul)"],
      ["instagram_login", "Instagram Business Login (Instagram App ID/Secret)"],
      ["unified_login", "Unified Login (Facebook Login for Business, config_id)"],
    ].map(([value, label]) => `<option value="${value}" ${mode === value ? "selected" : ""}>${esc(label)}</option>`).join("");
    const scopesValue = Array.isArray(st.scopes) ? st.scopes.join(",") : "";
    const scopeHint = (Array.isArray(st.scopes) && st.scopes.length ? st.scopes : ["instagram_business_basic"]).join(",");
    const locked = S.oauthBusy ? "disabled" : "";
    const discovery = S.oauthDiscovery;
    const discoveryRows = Array.isArray(discovery?.accounts) ? discovery.accounts : [];
    const discoveryText = discovery
      ? `Meta OAuth (${discovery.mode === "unified_login" ? "Unified Login" : "Instagram Login"}) yakunlandi: @${discovery.username || discovery.accountId || "instagram"} ulandi.${discoveryRows.length > 1 ? " Token biznes portfelidagi barcha ulangan akkauntlar uchun amal qiladi; boshqasini tanlash uchun Business / Creator ID maydoniga uning ID sini yozing." : ""}`
      : "";
    const discoveryHtml = discovery
      ? `<div class="ig-oauth-discovery">${notice(discoveryText, "info")}${discoveryRows.length > 1 ? `<div class="instagram-actions">${discoveryRows.map((row) => `<span class="ig-pill ${String(row.id) === String(st.accountId || "") ? "ok" : ""}">@${esc(row.username || "instagram")} · ${esc(row.id)}</span>`).join("")}</div>` : ""}</div>`
      : "";
    return `<section class="instagram-card instagram-setup">
      <div class="instagram-section-head">
        <div>
          <h3>Instagram’ni rasmiy Meta API orqali ulang</h3>
          <p class="instagram-muted">Bu bo‘lim Instagram web sahifasini yoki norasmiy private API ishlatmaydi. OAuth login Meta’ning rasmiy sahifasida alohida oynada ochiladi; parol, 2FA yoki token chatda so‘ralmaydi.</p>
        </div>
        ${S.connected ? `<button type="button" class="ig-btn" data-ig-action="close-setup">Yopish</button>` : ""}
      </div>
      <ol class="instagram-setup-steps">
        <li><a href="https://developers.facebook.com/" data-ig-action="external" data-url="https://developers.facebook.com/">Meta for Developers</a>’da Business turidagi app yarating. <b>Instagram Business Login</b> uchun Instagram App ID/Secret va ro‘yxatdan o‘tgan HTTPS OAuth Redirect URI oling (Facebook Page shart emas).</li>
        <li><b>Unified Login</b> uchun biznes portfeliga tegishli app, Facebook Login for Business konfiguratsiyasi (<code>config_id</code>) va HTTPS redirect URL kerak; ruxsatlar konfiguratsiyada beriladi. Instagram Login scope’lari: <code>instagram_business_basic</code>, <code>instagram_business_manage_comments</code>, <code>instagram_business_content_publish</code>, <code>instagram_business_manage_insights</code>, <code>instagram_business_manage_messages</code>.</li>
        <li>Quyidagi sozlamalarni kiriting va <b>«Meta orqali rasmiy ulash»</b> tugmasini bosing. Token va app secret faqat main process orqali lokal <code>.env</code> fayliga yoziladi, renderer state’iga yoki logga chiqmaydi. Qo‘lda token kiritish formasi ham saqlanib qolgan.</li>
      </ol>
      ${discoveryHtml}
      ${versionErr}
      <form class="instagram-form" id="instagramConfigForm" data-ig-form="config" autocomplete="off">
        <label class="wide"><span>Rasmiy ulanish rejimi</span><select name="authMode">${modeOptions}</select></label>
        <label><span>Access token ${tokBadge}</span><input name="accessToken" type="password" autocomplete="off" placeholder="${st.hasToken ? "O‘zgartirmaslik uchun bo‘sh qoldiring" : "Qo‘lda kiritish yoki OAuth avtomatik to‘ldiradi"}"></label>
        <label><span>Business / Creator ID ${st.hasAccountId ? `<span class="ig-pill ok">Aniqlangan ✓</span>` : ""}</span><input name="accountId" value="${esc(st.accountId || "")}" placeholder="OAuth avtomatik topadi yoki 178414..."></label>
        <label><span>App ID ${appBadge}</span><input name="appId" placeholder="${st.hasAppId ? "Saqlangan — o‘zgartirish uchun yangisini kiriting" : "Meta App ID yoki Instagram App ID"}"></label>
        <label><span>App Secret ${secBadge}</span><input name="appSecret" type="password" autocomplete="off" placeholder="${st.hasAppSecret ? "Saqlangan — o‘zgartirish uchun yangisini kiriting" : "Meta App Secret yoki Instagram App Secret"}"></label>
        <label class="wide"><span>OAuth Redirect URI (HTTPS)</span><input name="redirectUri" type="url" value="${esc(st.redirectUri || "")}" placeholder="https://example.com/instagram/callback"></label>
        <label><span>Unified Login config_id</span><input name="configId" value="${esc(st.configId || "")}" placeholder="Facebook Login for Business Configuration ID"></label>
        <label><span>Graph versiyasi</span><input name="graphVersion" value="${esc(st.graphVersion || "v22.0")}" pattern="v[0-9]+\\.[0-9]+" placeholder="v22.0"></label>
        <label class="wide"><span>Instagram Login scope’lari (ixtiyoriy, vergul bilan)</span><input name="scopes" value="${esc(scopesValue)}" placeholder="${esc(scopeHint)}"></label>
        <div class="instagram-form-submit wide">
          <button type="submit" class="ig-btn" ${locked}>Saqlash va tekshirish</button>
          <button type="button" class="ig-btn primary" data-ig-action="oauth-start" ${locked}>${S.oauthBusy ? "Meta oynasi ochilmoqda..." : "Meta orqali rasmiy ulash"}</button>
          ${st.configured ? `<button type="button" class="ig-btn" data-ig-action="verify-api" ${locked}>Ulanishni tekshirish</button>` : ""}
          ${st.canRefresh ? `<button type="button" class="ig-btn" data-ig-action="refresh-token" ${S.tokenBusy || S.oauthBusy ? "disabled" : ""}>${S.tokenBusy ? "Yangilanmoqda..." : "Tokenni yangilash"}</button>` : ""}
        </div>
      </form>
      <div class="instagram-actions" style="margin-top:10px">
        ${expiryBadge}
        ${st.apiHost ? `<span class="ig-pill">${esc(st.apiHost)}</span>` : ""}
        ${st.hasAppId ? `<span class="ig-pill ok">App ID saqlangan</span>` : ""}
      </div>
      <p class="instagram-muted" style="margin-top:12px">Instagram Business Login tokeni 60 kun amal qiladi; muddati yaqinlashganda (7 kun oldin) main process uni jimgina yangilaydi. Unified Login tokeni konfiguratsiyaga bog‘liq, yangilash uchun <code>business_management</code> ruxsati kerak. Maxfiy maydonlar bo‘sh qoldirilsa eski qiymat saqlanadi; qo‘lda kiritilgan tokenni avtomatik yangilab bo‘lmaydi.</p>
      ${S.error ? notice(S.error, "error") : ""}
    </section>`;
  }

  function tabs() {
    const storyCount = S.stories.length;
    const archCount = S.archive.length;
    const draftCount = S.drafts.length;
    const rows = [
      ["media", "Lenta"],
      ["reels", "Video / Reels"],
      ["stories", `Stories${storyCount ? ` (${storyCount})` : ""}`],
      ["publish", `Nashr${draftCount ? ` (${draftCount})` : ""}`],
      ["insights", "Statistika"],
      ["archive", `Arxiv (${archCount})`],
      ["messages", "DM & Qo‘ng‘iroqlar"],
      ["appearance", "Ko‘rinish"],
    ];
    return `<nav class="instagram-tabs" aria-label="Instagram bo‘limlari">${rows.map(([id, label]) => `<button type="button" class="instagram-tab ${S.tab === id ? "active" : ""}" data-ig-action="tab" data-tab="${id}" aria-pressed="${S.tab === id}">${esc(label)}</button>`).join("")}</nav>`;
  }

  function profileArchive() {
    if (!S.profile?.id) return null;
    return S.archive.find((row) => row.mediaType === "PROFILE" || row.id === `profile-${S.profile.id}`) || null;
  }

  function profileHero() {
    const p = S.profile;
    if (!p) return "";
    const avatar = profileArchive();
    const initials = Array.from(String(p.name || p.username || "?").trim())[0] || "?";
    return `<section class="instagram-card instagram-hero">
      <div class="instagram-avatar">${avatar && avatar.available !== false ? `<img src="${esc(avatar.url)}" alt="">` : esc(initials.toUpperCase())}</div>
      <div class="instagram-hero-info">
        <div class="instagram-hero-title">
          <div class="instagram-profile-name">${esc(p.name || p.username || "Instagram")}</div>
          <span class="instagram-profile-username">@${esc(p.username || p.id || "")}</span>
        </div>
        ${p.biography ? `<p class="instagram-profile-bio">${esc(p.biography)}</p>` : ""}
        <div class="instagram-actions">
          <button type="button" class="ig-btn" data-ig-action="profile-archive">Profil rasmini arxivga</button>
          <button type="button" class="ig-btn primary" data-ig-action="tab" data-tab="publish">+ Yangi post</button>
          <button type="button" class="ig-btn" data-ig-action="tab" data-tab="insights">Statistika</button>
        </div>
      </div>
      <div class="instagram-stats instagram-hero-stats">
        <div class="ig-kpi"><b>${number(p.followers_count)}</b><span>Obunachilar</span></div>
        <div class="ig-kpi"><b>${number(p.follows_count)}</b><span>Obuna</span></div>
        <div class="ig-kpi"><b>${number(p.media_count)}</b><span>Media</span></div>
        <div class="ig-kpi"><b>${number(S.archive.length)}</b><span>Arxivda</span></div>
      </div>
    </section>`;
  }

  function archiveFor(id, thumbnail = false) {
    const rows = S.archive.filter((row) => String(row.id) === String(id));
    // Thumbnail'ni to‘liq media o‘rnida ochish mumkin emas.
    return rows.find((row) => Boolean(row.thumbnail) === Boolean(thumbnail)) || null;
  }

  function thumbnailFor(id) {
    const rows = S.archive.filter((row) => String(row.id) === String(id));
    return rows.find((row) => row.thumbnail && row.available !== false) || rows.find((row) => row.available !== false) || null;
  }

  function storiesStrip() {
    if (!S.stories.length) return "";
    return `<section class="instagram-stories-strip" aria-label="Faol Stories">
      ${S.stories.map((item) => {
        const sid = String(item.id || "");
        const archived = archiveFor(sid, false);
        const busy = S.busy.has(`story:${sid}`);
        const isVideo = String(item.media_type || "").toUpperCase() === "VIDEO";
        return `<div class="ig-story-pill">
          <button type="button" class="ig-story-ring ${archived ? "is-saved" : ""}" data-ig-action="open-story" data-id="${esc(sid)}" title="Storyni ochish va arxivlash" ${busy ? "disabled" : ""}>
            ${archived && archived.available !== false && archived.mime?.startsWith("image/") ? `<img src="${esc(archived.url)}" alt="">` : `<span>${isVideo ? "▶" : "✦"}</span>`}
          </button>
          <small>${isVideo ? "Video" : "Rasm"} ${archived ? "✓" : ""}</small>
        </div>`;
      }).join("")}
    </section>`;
  }

  function thumbnailContent(thumb, mediaType, productType = "") {
    const video = String(mediaType || "").toUpperCase() === "VIDEO" || String(productType || "").toUpperCase() === "REELS";
    if (!thumb) return `<span class="instagram-media-placeholder"><b>${video ? "▶" : String(mediaType).toUpperCase() === "CAROUSEL_ALBUM" ? "⧉" : "▧"}</b>${esc(typeLabel(mediaType, productType))}<small>Ochish uchun arxivga yuklanadi</small></span>`;
    if (thumb.mime?.startsWith("video/")) return `<video src="${esc(thumb.url)}" muted playsinline></video>`;
    if (thumb.mime?.startsWith("audio/")) return `<span class="instagram-media-placeholder"><b>🎵</b>Audio</span>`;
    return `<img src="${esc(thumb.url)}" alt="">`;
  }

  function filteredMedia(reelsOnly = false) {
    let items = [...S.media];
    if (reelsOnly) items = items.filter((item) => isVideoItem(item));
    const filter = S.feedFilter || "all";
    if (!reelsOnly && filter !== "all") {
      if (filter === "REELS") items = items.filter((item) => isReelItem(item));
      else if (filter === "VIDEO") items = items.filter((item) => isVideoItem(item));
      else items = items.filter((item) => String(item.media_type || "").toUpperCase() === filter);
    }
    const q = S.feedQuery.trim().toLowerCase();
    if (q) {
      items = items.filter((item) => (
        String(item.caption || "").toLowerCase().includes(q)
        || String(item.id || "").toLowerCase().includes(q)
      ));
    }
    const sort = S.feedSort || "newest";
    items.sort((a, b) => {
      if (sort === "likes") return (Number(b.like_count) || 0) - (Number(a.like_count) || 0);
      if (sort === "comments") return (Number(b.comments_count) || 0) - (Number(a.comments_count) || 0);
      const ta = new Date(a.timestamp || 0).getTime() || 0;
      const tb = new Date(b.timestamp || 0).getTime() || 0;
      return sort === "oldest" ? ta - tb : tb - ta;
    });
    return items;
  }

  function mediaCard(item) {
    const id = String(item.id || "");
    const thumb = thumbnailFor(id);
    const video = isVideoItem(item);
    const carousel = isCarouselItem(item);
    const slides = carouselChildren(item).length;
    const busy = S.busy.has(`${id}:thumb`) || S.busy.has(`${id}:full`);
    const label = typeLabel(item.media_type, item.media_product_type);
    return `<article class="instagram-media-card">
      <button type="button" class="instagram-media-visual" data-ig-action="open" data-id="${esc(id)}" aria-label="${video ? "Videoni" : "Rasmni"} ochish">
        ${thumbnailContent(thumb, item.media_type, item.media_product_type)}
        <span class="instagram-media-type">${video ? "▶ " : carousel ? "⧉ " : ""}${esc(label)}${carousel && slides ? ` · ${slides}` : ""}</span>
        ${S.prefs.showStatsOnCards !== false ? `<span class="instagram-media-hover">♥ ${number(item.like_count)} &nbsp; 💬 ${number(item.comments_count)}</span>` : ""}
      </button>
      <div class="instagram-card-body">
        ${S.prefs.showCaptions !== false ? `<p class="instagram-caption">${esc(item.caption || "Izoh yo‘q")}</p>` : ""}
        <div class="instagram-card-meta"><span>♥ ${number(item.like_count)} · 💬 ${number(item.comments_count)}</span><span>${esc(date(item.timestamp))}</span></div>
        <div class="instagram-actions">
          <button type="button" class="ig-btn primary" data-ig-action="open" data-id="${esc(id)}" ${busy ? "disabled" : ""}>${busy ? "Yuklanmoqda..." : "Ochish"}</button>
          <button type="button" class="ig-btn" data-ig-action="archive-thumb" data-id="${esc(id)}" ${busy || thumb ? "disabled" : ""}>${thumb ? "Arxivda" : "Thumb arxivga"}</button>
        </div>
      </div>
    </article>`;
  }

  function feedToolbar(reelsOnly = false) {
    return `<div class="instagram-toolbar">
      <input type="search" class="ig-input" id="instagramFeedSearch" data-ig-input="feed-query" value="${esc(S.feedQuery)}" placeholder="Izoh yoki ID bo‘yicha qidirish..." aria-label="Mediadan qidirish">
      ${!reelsOnly ? `<select class="ig-input" data-ig-change="feed-filter" aria-label="Media turi">
        <option value="all" ${S.feedFilter === "all" ? "selected" : ""}>Barcha turlar</option>
        <option value="IMAGE" ${S.feedFilter === "IMAGE" ? "selected" : ""}>Rasm</option>
        <option value="REELS" ${S.feedFilter === "REELS" ? "selected" : ""}>Reels</option>
        <option value="VIDEO" ${S.feedFilter === "VIDEO" ? "selected" : ""}>Video / Reels</option>
        <option value="CAROUSEL_ALBUM" ${S.feedFilter === "CAROUSEL_ALBUM" ? "selected" : ""}>Carousel</option>
      </select>` : ""}
      <select class="ig-input" data-ig-change="feed-sort" aria-label="Saralash">
        <option value="newest" ${S.feedSort === "newest" ? "selected" : ""}>Eng yangi</option>
        <option value="oldest" ${S.feedSort === "oldest" ? "selected" : ""}>Eng eski</option>
        <option value="likes" ${S.feedSort === "likes" ? "selected" : ""}>Eng ko‘p like</option>
        <option value="comments" ${S.feedSort === "comments" ? "selected" : ""}>Eng ko‘p comment</option>
      </select>
      <div class="ig-segmented" role="group" aria-label="Ko‘rinish">
        <button type="button" class="${S.prefs.viewMode !== "list" ? "active" : ""}" data-ig-action="view-mode" data-mode="grid" title="Grid ko‘rinishi">⊞</button>
        <button type="button" class="${S.prefs.viewMode === "list" ? "active" : ""}" data-ig-action="view-mode" data-mode="list" title="Ro‘yxat ko‘rinishi">☰</button>
      </div>
    </div>`;
  }

  function quickPublishCard() {
    return `<section class="instagram-card">
      <div class="instagram-section-head"><div><h3>Tezkor nashr</h3><p class="instagram-muted">Faqat ochiq HTTPS URL orqali. Reels, Stories va Carousel uchun «Nashr» tabidan foydalaning.</p></div></div>
      <form class="instagram-form" id="instagramPublishForm" data-ig-form="publish" style="margin-top:12px">
        <label>Turi<select name="type"><option value="REELS">Reels (tavsiya etiladi)</option><option value="IMAGE">Rasm</option><option value="STORIES">Story (rasm)</option><option value="VIDEO">Video</option></select></label>
        <label>Ochiq HTTPS havola<input name="url" type="url" required placeholder="https://example.com/media.jpg"></label>
        <label class="wide">Izoh (ixtiyoriy)<textarea name="caption" maxlength="2200" placeholder="Post izohi..."></textarea></label>
        <label class="wide">Cover / Thumbnail havolasi (ixtiyoriy)<input name="thumbnailUrl" type="url" placeholder="https://example.com/cover.jpg"></label>
        <button type="submit" class="ig-btn primary">Publish yuborish</button>
      </form>
      <div class="instagram-actions">
        <button type="button" class="ig-btn" data-ig-action="tab" data-tab="publish">To‘liq Publish Studio →</button>
      </div>
    </section>`;
  }

  function mediaPanel(reels = false) {
    const items = filteredMedia(reels);
    const listClass = S.prefs.viewMode === "list" ? "instagram-list" : `instagram-grid density-${esc(S.prefs.density || "normal")}`;
    const feed = `<section class="instagram-card">
      <div class="instagram-section-head">
        <div>
          <h3>${reels ? "Video / Reels lentasi" : "Mening lentam"}</h3>
          <p class="instagram-muted">${reels ? "Rasmiy Graph API video va Reels obyektlari; Reels effects va audio library API’da mavjud emas." : "Rasm, Reels, Video, Carousel, like/comment sanoqi va lokal arxiv."}</p>
        </div>
        <span class="ig-pill">${items.length} / ${S.media.length} ta</span>
      </div>
      ${feedToolbar(reels)}
      ${items.length ? `<div class="${listClass}" style="margin-top:14px">${items.map(mediaCard).join("")}</div>` : empty(reels ? "Video / Reels obyekti topilmadi." : "Filtrga mos media yo‘q. Yangilash yoki qidiruvni tozalang.")}
      ${S.nextCursor ? `<div class="instagram-actions"><button type="button" class="ig-btn" data-ig-action="load-more" ${S.loadingMore ? "disabled" : ""}>${S.loadingMore ? "Yuklanmoqda..." : "Yana yuklash"}</button></div>` : ""}
    </section>`;
    if (reels) return feed;
    return `${storiesStrip()}<div class="instagram-desktop-columns"><aside class="instagram-publish-column">${quickPublishCard()}</aside><div class="instagram-feed-column">${feed}</div></div>`;
  }

  function storiesPanel() {
    return `<section class="instagram-card">
      <div class="instagram-section-head">
        <div>
          <h3>Faol Stories (24 soat)</h3>
          <p class="instagram-muted">Rasmiy Graph API faqat sizning akkauntingizdagi hozir faol (24 soat o‘tmagan) story’larni qaytaradi. Muddati tugamasdan lokal arxivga saqlab qo‘yishingiz mumkin.</p>
        </div>
        <button type="button" class="ig-btn" data-ig-action="load-stories">↻ Stories yangilash</button>
      </div>
      ${S.storiesError ? notice(S.storiesError, "error") : ""}
      ${S.stories.length ? `<div class="instagram-grid density-normal" style="margin-top:14px">${S.stories.map((item) => {
        const sid = String(item.id || "");
        const archived = archiveFor(sid, false);
        const isVideo = String(item.media_type || "").toUpperCase() === "VIDEO";
        const busy = S.busy.has(`story:${sid}`);
        return `<article class="instagram-media-card">
          <button type="button" class="instagram-media-visual" data-ig-action="open-story" data-id="${esc(sid)}" ${busy ? "disabled" : ""}>
            ${archived && archived.available !== false ? thumbnailContent(archived, item.media_type, "STORY") : thumbnailContent(null, item.media_type, "STORY")}
            <span class="instagram-media-type">${isVideo ? "▶ Story" : "✦ Story"}</span>
          </button>
          <div class="instagram-card-body">
            <div class="instagram-card-meta"><span>${esc(date(item.timestamp))}</span><span>${archived ? "Arxivda ✓" : "Vaqtinchalik"}</span></div>
            <div class="instagram-actions">
              <button type="button" class="ig-btn primary" data-ig-action="open-story" data-id="${esc(sid)}" ${busy ? "disabled" : ""}>${busy ? "Yuklanmoqda..." : "Ochish"}</button>
              <button type="button" class="ig-btn" data-ig-action="archive-story" data-id="${esc(sid)}" ${busy || archived ? "disabled" : ""}>${archived ? "Saqlangan" : "Arxivga saqlash"}</button>
            </div>
          </div>
        </article>`;
      }).join("")}</div>` : empty("Hozircha faol Story yo‘q yoki akkauntda story yuklanmagan.")}
    </section>`;
  }

  function publishStudioPanel() {
    const t = S.publishType || "REELS";
    const slideRows = S.carouselSlides.map((slide, idx) => `<div class="ig-slide-row">
      <span class="ig-slide-index">#${idx + 1}</span>
      <select class="ig-input" data-slide-index="${idx}" data-slide-field="type" aria-label="Slide ${idx + 1} turi">
        <option value="IMAGE" ${slide.type === "IMAGE" ? "selected" : ""}>Rasm</option>
        <option value="VIDEO" ${slide.type === "VIDEO" ? "selected" : ""}>Video</option>
      </select>
      <input class="ig-input" type="url" data-slide-index="${idx}" data-slide-field="url" value="${esc(slide.url)}" placeholder="https://example.com/slide-${idx + 1}.jpg" required>
      ${S.carouselSlides.length > 2 ? `<button type="button" class="ig-btn danger" data-ig-action="remove-slide" data-index="${idx}" title="Slayd o‘chirish">×</button>` : ""}
    </div>`).join("");

    const draftsHtml = S.drafts.length
      ? S.drafts.map((draft) => `<div class="ig-draft-card">
          <div>
            <b>${esc(typeLabel(draft.type))}</b>
            <p>${esc((draft.caption || draft.url || "Izohsiz qoralama").slice(0, 120))}</p>
            <small class="instagram-muted">${esc(date(draft.savedAt))}</small>
          </div>
          <div class="instagram-actions">
            <button type="button" class="ig-btn" data-ig-action="load-draft" data-id="${esc(draft.id)}">Yuklash</button>
            <button type="button" class="ig-btn danger" data-ig-action="delete-draft" data-id="${esc(draft.id)}">O‘chirish</button>
          </div>
        </div>`).join("")
      : `<p class="instagram-muted">Saqlangan qoralamalar yo‘q.</p>`;

    return `<div class="instagram-desktop-columns instagram-studio-grid">
      <section class="instagram-card">
        <h3>Publish Studio (Rasmiy Graph API)</h3>
        <p class="instagram-muted">Lokal Windows faylini Instagram serveri to‘g‘ridan-to‘g‘ri ocholmaydi — ommaviy HTTPS havola kerak. Video, Reels, Carousel va video Story uchun qayta ishlanish (<code>status_code</code>) avtomatik kutiladi.</p>
        <div class="ig-publish-types" role="tablist" aria-label="Nashr turi">
          ${[["REELS", "🎬 Reels"], ["IMAGE", "🖼 Rasm"], ["CAROUSEL", "⧉ Carousel"], ["STORIES", "✦ Story"], ["VIDEO", "▶ Video"]].map(([id, label]) => `<button type="button" class="instagram-tab ${t === id ? "active" : ""}" data-ig-action="publish-type" data-type="${id}">${label}</button>`).join("")}
        </div>
        <form class="instagram-form" id="instagramStudioForm" data-ig-form="studio" style="margin-top:14px">
          <input type="hidden" name="type" value="${esc(t)}">
          ${t === "CAROUSEL" ? `<div class="wide ig-slides-box"><div class="instagram-section-head"><b>Carousel slaydlari (2–10 ta)</b>${S.carouselSlides.length < 10 ? `<button type="button" class="ig-btn" data-ig-action="add-slide">+ Slayd qo‘shish</button>` : ""}</div>${slideRows}</div>` : `
            <label class="wide">Ochiq HTTPS media havolasi<input name="url" type="url" required placeholder="${t === "IMAGE" ? "https://example.com/photo.jpg" : "https://example.com/video.mp4"}"></label>
            ${t === "STORIES" ? `<label>Story turi<select name="storyMediaType"><option value="IMAGE">Rasm</option><option value="VIDEO">Video</option></select></label>` : ""}
            ${t === "REELS" ? `<label>Cover rasm havolasi (ixtiyoriy)<input name="coverUrl" type="url" placeholder="https://example.com/cover.jpg"></label>
              <label>Thumb offset (ms, ixtiyoriy)<input name="thumbOffset" type="number" min="0" step="100" placeholder="0"></label>
              <label class="ig-checkbox wide"><input name="shareToFeed" type="checkbox" checked> Asosiy lentada ham ko‘rsatish (share_to_feed)</label>` : ""}
            ${t === "VIDEO" ? `<label class="wide">Thumbnail havolasi (ixtiyoriy)<input name="thumbnailUrl" type="url" placeholder="https://example.com/thumb.jpg"></label>` : ""}
          `}
          ${t !== "STORIES" ? `<label class="wide">Izoh (maks. 2200 belgi)<textarea name="caption" maxlength="2200" rows="4" placeholder="Post izohi, hashtaglar..."></textarea></label>` : ""}
          ${t === "VIDEO" ? `<div class="wide">${notice("Eslatma: Meta Graph API v22.0 da oddiy video post o‘rniga Reels formati tavsiya etiladi.", "info")}</div>` : ""}
          <div class="wide instagram-form-submit">
            <button type="submit" class="ig-btn primary">Tasdiqlash va Instagram’ga yuborish</button>
            <button type="button" class="ig-btn" data-ig-action="save-draft">Qoralamaga saqlash</button>
          </div>
        </form>
      </section>
      <aside class="instagram-card">
        <h3>Lokal qoralamalar</h3>
        <p class="instagram-muted">Faqat shu kompyuterda saqlanadi (token yoki sirlar saqlanmaydi).</p>
        <div class="ig-drafts-list" style="margin-top:12px">${draftsHtml}</div>
      </aside>
    </div>`;
  }

  function insightsPanel() {
    const metrics = S.insights?.metrics || [];
    const maxVal = Math.max(1, ...metrics.map((m) => Number(m.value) || 0));
    return `<section class="instagram-card">
      <div class="instagram-section-head">
        <div>
          <h3>Statistika (Insights)</h3>
          <p class="instagram-muted">Meta Graph API’dan rasmiy akkaunt ko‘rsatkichlari. <code>instagram_manage_insights</code> ruxsati talab qilinadi.</p>
        </div>
        <div class="instagram-actions" style="margin-top:0">
          <select class="ig-input" data-ig-change="insights-period" aria-label="Davr">
            <option value="day" ${S.insightsPeriod === "day" ? "selected" : ""}>Kunlik</option>
            <option value="week" ${S.insightsPeriod === "week" ? "selected" : ""}>Haftalik</option>
            <option value="days_28" ${S.insightsPeriod === "days_28" ? "selected" : ""}>28 kun</option>
          </select>
          <button type="button" class="ig-btn primary" data-ig-action="load-insights" ${S.insightsLoading ? "disabled" : ""}>${S.insightsLoading ? "Yuklanmoqda..." : "↻ Yuklash"}</button>
        </div>
      </div>
      ${S.insightsError ? notice(S.insightsError, "error") : ""}
      ${(S.insights?.warnings || []).map((w) => notice(w, "info")).join("")}
      ${S.insightsLoading ? loading("Insights yuklanmoqda...") : metrics.length ? `<div class="ig-insights-grid" style="margin-top:14px">
        ${metrics.map((m) => {
          const val = Number(m.value) || 0;
          const pct = Math.max(4, Math.round((val / maxVal) * 100));
          return `<div class="ig-insight-card">
            <span class="instagram-muted">${esc(insightLabel(m.name))}</span>
            <b>${number(val)}</b>
            <div class="ig-bar"><span style="width:${pct}%"></span></div>
          </div>`;
        }).join("")}
      </div>` : empty("Statistikani ko‘rish uchun «Yuklash» tugmasini bosing.")}
    </section>`;
  }

  function isArchivedItemMissingLive(row) {
    if (!S.connected || row.mediaType === "PROFILE") return false;
    if (row.mediaType === "STORY") return !S.stories.some((item) => String(item.id) === String(row.id));
    if (S.media.length && !S.nextCursor) {
      const targetId = row.parentId || row.id;
      return !S.media.some((item) => String(item.id) === String(targetId));
    }
    return false;
  }

  function filteredArchive() {
    const q = S.archiveQuery.trim().toLowerCase();
    const f = S.archiveFilter || "all";
    return S.archive.filter((row) => {
      if (f === "image" && !row.mime?.startsWith("image/")) return false;
      if (f === "video" && !row.mime?.startsWith("video/")) return false;
      if (f === "STORY" && row.mediaType !== "STORY") return false;
      if (f === "PROFILE" && row.mediaType !== "PROFILE") return false;
      if (f === "missing" && row.available !== false) return false;
      if (f === "expired" && !isArchivedItemMissingLive(row)) return false;
      if (q) {
        return String(row.name || "").toLowerCase().includes(q)
          || String(row.caption || "").toLowerCase().includes(q)
          || String(row.id || "").toLowerCase().includes(q);
      }
      return true;
    }).sort((a, b) => (new Date(b.savedAt || 0).getTime() || 0) - (new Date(a.savedAt || 0).getTime() || 0));
  }

  function archiveCard(row) {
    const available = row.available !== false;
    const disabled = available ? "" : "disabled";
    const expired = isArchivedItemMissingLive(row);
    const visual = !available ? `<span>📎<small>Fayl yo‘q</small></span>` : row.mime?.startsWith("image/")
      ? `<img src="${esc(row.url)}" alt="">`
      : row.mime?.startsWith("video/") ? `<video src="${esc(row.url)}" muted playsinline></video>` : `<span>${row.mime?.startsWith("audio/") ? "🎵" : "📎"}</span>`;
    return `<article class="instagram-archive-card ${available ? "" : "unavailable"}">
      <button type="button" class="instagram-archive-thumb" data-ig-action="open-archive" data-key="${esc(row.key)}" aria-label="Mediani ochish" ${disabled}>
        ${visual}
        ${expired ? `<span class="ig-badge-expired">${row.mediaType === "STORY" ? "Muddati tugagan" : "IG’da topilmadi"}</span>` : ""}
      </button>
      <span class="instagram-archive-name" title="${esc(row.name)}">${esc(row.name)}</span>
      <small class="instagram-archive-meta">${esc(typeLabel(row.mediaType))} · ${fileSize(row.size)}</small>
      <div class="instagram-actions">
        <button type="button" class="ig-btn primary" data-ig-action="open-archive" data-key="${esc(row.key)}" ${disabled}>Ochish</button>
        <button type="button" class="ig-btn" data-ig-action="download" data-key="${esc(row.key)}" ${disabled}>Yuklab olish</button>
        <button type="button" class="ig-btn" data-ig-action="reveal-archive" data-key="${esc(row.key)}" ${disabled} title="Papkada ko‘rsatish">📂</button>
        <button type="button" class="ig-btn danger" data-ig-action="delete-archive" data-key="${esc(row.key)}" title="Faqat lokal arxivdan o‘chirish">🗑</button>
      </div>
    </article>`;
  }

  function archivePanel(title = "Lokal media arxivi va yuklamalar") {
    const total = S.archive.reduce((sum, row) => sum + (Number(row.size) || 0), 0);
    const maxTotal = Number(S.status?.archiveMaxTotalBytes) || (2 * 1024 * 1024 * 1024);
    const pct = Math.min(100, Math.round((total / maxTotal) * 100));
    const unavailable = S.archive.filter((row) => row.available === false).length;
    const rows = filteredArchive();
    return `<section class="instagram-card">
      <div class="instagram-section-head">
        <div>
          <h3>${esc(title)}</h3>
          <p class="instagram-muted">Fayllar lokal diskda saqlanadi; dasturni yopib/qayta ochganda yoki Story muddati tugaganda ham oflayn ko‘rish mumkin. Lokal o‘chirish Instagram postini o‘chirmaydi.</p>
        </div>
        <span class="ig-pill">${S.archive.length} ta · ${fileSize(total)} / ${fileSize(maxTotal)}${unavailable ? ` · ${unavailable} yo‘q` : ""}</span>
      </div>
      <div class="ig-storage-bar" title="Arxiv xotirasi: ${pct}%"><span style="width:${pct}%"></span></div>
      <div class="instagram-toolbar">
        <input type="search" class="ig-input" data-ig-input="archive-query" value="${esc(S.archiveQuery)}" placeholder="Arxivdan qidirish..." aria-label="Arxivdan qidirish">
        <select class="ig-input" data-ig-change="archive-filter" aria-label="Arxiv filtri">
          <option value="all" ${S.archiveFilter === "all" ? "selected" : ""}>Barchasi</option>
          <option value="image" ${S.archiveFilter === "image" ? "selected" : ""}>Rasmlar</option>
          <option value="video" ${S.archiveFilter === "video" ? "selected" : ""}>Videolar</option>
          <option value="STORY" ${S.archiveFilter === "STORY" ? "selected" : ""}>Story</option>
          <option value="PROFILE" ${S.archiveFilter === "PROFILE" ? "selected" : ""}>Profil</option>
          <option value="expired" ${S.archiveFilter === "expired" ? "selected" : ""}>IG’da tugagan/o‘chgan</option>
          <option value="missing" ${S.archiveFilter === "missing" ? "selected" : ""}>Fayl yo‘q</option>
        </select>
      </div>
      ${rows.length ? `<div class="instagram-archive-list" style="margin-top:14px">${rows.map(archiveCard).join("")}</div>` : empty("Arxiv bo‘sh yoki filtrga mos fayl topilmadi.")}
    </section>`;
  }

  function messagesAndHonistaPanel() {
    const matrix = [
      ["Desktop keng ekran rejimi (telefon ramkasiz)", "ok", "Ishlaydi"],
      ["Rasm, Video, Reels, Carousel va Profil arxivlash", "ok", "Ishlaydi"],
      ["Faol Stories (24h) ko‘rish va lokal saqlash", "ok", "Ishlaydi (o‘z akkauntingiz)"],
      ["O‘chgan / muddati tugagan o‘z media nusxasi", "ok", "Lokal arxivda saqlanadi"],
      ["Kommentariya qo‘shish, javob, yashirish, o‘chirish", "ok", "Ishlaydi"],
      ["Reels, Story, Carousel, Rasm publishing + qoralama", "ok", "HTTPS URL + polling"],
      ["Akkaunt va Media statistikasi (Insights)", "ok", "Ruxsat bo‘lsa ishlaydi"],
      ["Kommentariyaga Private Reply (7 kun, bitta javob)", "ok", "Rasmiy Messaging API + lokal outbox"],
      ["Tema, grid zichligi, qidiruv va saralash", "ok", "Lokal sozlamalar"],
      ["Shaxsiy Direct Messages (umumiy inbox)", "no", "Graph API’da yo‘q"],
      ["Bir martalik DM rasm / Ghost read-receipt bypass", "no", "Rasmiy API’da taqiqlangan"],
      ["Boshqalarning o‘chirilgan DM xabarlarini tiklash", "no", "Rasmiy API’da yo‘q"],
      ["Instagram audio/video qo‘ng‘iroqlari", "no", "Rasmiy API’da yo‘q"],
      ["Reels effektlari va musiqa kutubxonasi", "no", "Mobil ilovaga xos"],
    ];
    const outbox = S.messagesLoading
      ? `<p class="instagram-muted">Lokal outbox yuklanmoqda...</p>`
      : S.messagesError
        ? notice(S.messagesError, "error")
        : (S.messages.length
          ? `<table class="ig-matrix">
              <thead><tr><th>Vaqt</th><th>Kommentariya</th><th>Xabar</th></tr></thead>
              <tbody>${S.messages.map((row) => `<tr><td>${esc(date(row.sentAt))}</td><td>${esc(row.commentId || "")}</td><td>${esc(row.text || "")}</td></tr>`).join("")}</tbody>
            </table>`
          : `<p class="instagram-muted">Hali private reply yuborilmagan. Kommentariyadagi «Private reply» tugmasi orqali yuboring.</p>`);
    return `<section class="instagram-card">
      <h3>DM, Qo‘ng‘iroqlar va Honista imkoniyatlari chegarasi</h3>
      ${notice("Umumiy shaxsiy DM inbox, bir martalik xabarlarni chetlab saqlash, o‘qilgan belgisini yashirish (ghost mode), o‘chgan DM’larni tiklash va Instagram qo‘ng‘iroqlari uchun Meta’ning umumiy rasmiy API endpointi mavjud emas. Rasmiy Messaging API faqat kommentariyaga Private Reply (7 kun ichida bitta javob) yuborishga ruxsat beradi; yuborilganlar lokal outbox’da saqlanadi. Shu sababli norasmiy private API yoki scraping qo‘shilmagan.", "info")}
      <div class="instagram-section-head" style="margin-top:16px">
        <div>
          <h4>Private Reply — lokal outbox</h4>
          <p class="instagram-muted">Faqat shu dastur orqali yuborilgan private reply xabarlari. Bu umumiy Instagram inbox emas.</p>
        </div>
        <button type="button" class="ig-btn" data-ig-action="load-messages" ${S.messagesLoading ? "disabled" : ""}>Yangilash</button>
      </div>
      <div style="margin-top:10px">${outbox}</div>
      <table class="ig-matrix" style="margin-top:16px">
        <thead><tr><th>Funksiya</th><th>Holat</th></tr></thead>
        <tbody>${matrix.map(([label, kind, text]) => `<tr><td>${esc(label)}</td><td><span class="ig-pill ${kind}">${esc(text)}</span></td></tr>`).join("")}</tbody>
      </table>
      <div class="instagram-actions"><button type="button" class="ig-btn primary" data-ig-action="tab" data-tab="archive">Lokal media arxivini ochish</button></div>
    </section>`;
  }

  function appearancePanel() {
    return `<section class="instagram-card">
      <h3>Ko‘rinish va desktop sozlamalari</h3>
      <p class="instagram-muted">Honista uslubidagi interfeys sozlamalari — faqat lokal brauzer xotirasida saqlanadi, maxfiy kalitlar yozilmaydi.</p>
      <div class="ig-pref-group">
        <b>Rang mavzusi</b>
        <div class="ig-theme-grid">${THEMES.map(([id, label, grad]) => `<button type="button" class="ig-theme-btn ${S.prefs.theme === id ? "active" : ""}" data-ig-action="set-theme" data-theme="${id}">
          <span style="background:${grad}"></span>${esc(label)}
        </button>`).join("")}</div>
      </div>
      <div class="ig-pref-group">
        <b>Grid zichligi</b>
        <div class="instagram-actions" style="margin-top:6px">
          ${[["compact", "Kompakt (ko‘proq ustun)"], ["normal", "Standart"], ["wide", "Keng kartalar"]].map(([id, label]) => `<button type="button" class="ig-btn ${S.prefs.density === id ? "primary" : ""}" data-ig-action="set-density" data-density="${id}">${esc(label)}</button>`).join("")}
        </div>
      </div>
      <div class="ig-pref-group">
        <label class="ig-checkbox"><input type="checkbox" data-ig-toggle="showCaptions" ${S.prefs.showCaptions !== false ? "checked" : ""}> Lenta kartalarida izohni ko‘rsatish</label>
        <label class="ig-checkbox"><input type="checkbox" data-ig-toggle="showStatsOnCards" ${S.prefs.showStatsOnCards !== false ? "checked" : ""}> Rasm ustida hover statistikani ko‘rsatish</label>
      </div>
      <div class="instagram-actions">
        <button type="button" class="ig-btn" data-ig-action="reset-prefs">Standart ko‘rinishga qaytarish</button>
      </div>
    </section>`;
  }

  function panel() {
    if (S.tab === "reels") return mediaPanel(true);
    if (S.tab === "stories") return storiesPanel();
    if (S.tab === "publish") return publishStudioPanel();
    if (S.tab === "insights") return insightsPanel();
    if (S.tab === "archive") return archivePanel();
    if (S.tab === "messages" || S.tab === "calls") return messagesAndHonistaPanel();
    if (S.tab === "appearance") return appearancePanel();
    return mediaPanel(false);
  }

  function readForm(form, skipPasswords = false) {
    if (!form) return null;
    try {
      const out = {};
      for (const [key, value] of new FormData(form).entries()) {
        if (skipPasswords) {
          const el = form.elements?.namedItem?.(key);
          if (el && el.type === "password") continue;
        }
        out[key] = value;
      }
      return out;
    } catch { return null; }
  }

  function restoreForm(form, values) {
    if (!form || !values) return;
    for (const [key, value] of Object.entries(values)) {
      const field = form.elements?.namedItem?.(key);
      if (field && field.type !== "password" && field.type !== "checkbox") field.value = value;
    }
  }

  function render() {
    applyTheme();
    statusChip();
    const root = node("instagramRoot");
    if (!root) return;
    const publishDraft = readForm(node("instagramPublishForm"));
    const studioDraft = readForm(node("instagramStudioForm"));
    // Maxfiy maydonlar (accessToken, appSecret) hech qachon JS draftga olinmaydi.
    const configDraft = readForm(node("instagramConfigForm"), true);
    if (!S.status) { root.innerHTML = loading(); return; }
    const configured = S.status.ok !== false && S.status.graphVersionValid !== false && Boolean(S.status.configured);
    const showSetup = S.showSetup || !configured;
    const offlineArchive = !configured ? archivePanel("Saqlangan media (API ulanishsiz)") : "";
    root.innerHTML = `${showSetup ? setup() : ""}${configured ? `${S.profile ? profileHero() : ""}${tabs()}<div class="instagram-panel">${S.error ? notice(S.error, "error") : ""}${panel()}</div>` : `<div class="instagram-panel">${offlineArchive}</div>`}`;
    restoreForm(node("instagramPublishForm"), publishDraft);
    restoreForm(node("instagramStudioForm"), studioDraft);
    restoreForm(node("instagramConfigForm"), configDraft);
  }

  function upsertArchive(row) {
    if (!row?.key) return;
    const index = S.archive.findIndex((item) => item.key === row.key || (String(item.id) === String(row.id) && Boolean(item.thumbnail) === Boolean(row.thumbnail)));
    if (index >= 0) S.archive[index] = { ...S.archive[index], ...row, available: true };
    else S.archive.push({ ...row, available: true });
  }

  async function archiveItem(id, thumbnail = false, childId = "") {
    const marker = `${id}:${childId || (thumbnail ? "thumb" : "full")}`;
    if (S.busy.has(marker)) return null;
    S.busy.add(marker);
    render();
    const result = await api("instagramArchive", String(id), Boolean(thumbnail), childId || "");
    S.busy.delete(marker);
    if (result?.ok && result.item) {
      upsertArchive(result.item);
      toast(childId ? "Slide arxivga saqlandi" : thumbnail ? "Thumbnail arxivga saqlandi" : "Media arxivga saqlandi", "success");
    } else toast(result?.error || "Media arxivga saqlanmadi", "error");
    if (S.active) render();
    return result?.ok ? result.item : null;
  }

  async function archiveStoryItem(storyId) {
    const marker = `story:${storyId}`;
    if (S.busy.has(marker)) return null;
    S.busy.add(marker);
    render();
    const result = await api("instagramArchiveStory", String(storyId));
    S.busy.delete(marker);
    if (result?.ok && result.item) {
      upsertArchive(result.item);
      toast("Story lokal arxivga saqlandi", "success");
    } else toast(result?.error || "Story saqlanmadi", "error");
    if (S.active) render();
    return result?.ok ? result.item : null;
  }

  async function openMedia(id, slideIndex = 0) {
    const item = S.media.find((entry) => String(entry.id) === String(id)) || null;
    const slides = item ? carouselChildren(item) : [];
    const targetSlide = slides.length ? slides[Math.max(0, Math.min(slides.length - 1, slideIndex))] : null;
    if (targetSlide) {
      const existing = archiveFor(targetSlide.id, false);
      if (existing && existing.available !== false) { openPreview(existing, item, slideIndex); return; }
      const row = await archiveItem(id, false, String(targetSlide.id));
      if (row) openPreview(row, item, slideIndex);
      return;
    }
    const existing = archiveFor(id, false);
    if (existing && existing.available !== false) { openPreview(existing, item, 0); return; }
    const row = await archiveItem(id, false);
    if (row) openPreview(row, item, 0);
  }

  async function openStory(storyId) {
    const existing = archiveFor(storyId, false);
    if (existing && existing.available !== false) { openPreview(existing, null, 0); return; }
    const row = await archiveStoryItem(storyId);
    if (row) openPreview(row, null, 0);
  }

  function previewContent(row) {
    if (row.mime?.startsWith("image/")) return `<img src="${esc(row.url)}" alt="${esc(row.name)}">`;
    if (row.mime?.startsWith("video/")) return `<video src="${esc(row.url)}" controls playsinline></video>`;
    if (row.mime?.startsWith("audio/")) return `<audio src="${esc(row.url)}" controls></audio>`;
    return `<div class="instagram-empty">Bu format uchun preview mavjud emas. Faylni yuklab oling.</div>`;
  }

  function renderPreviewInsights() {
    const box = node("instagramMediaInsightsBox");
    if (!box || !S.preview) return;
    if (S.previewInsightsLoading) { box.innerHTML = `<p class="instagram-muted">Statistika yuklanmoqda...</p>`; return; }
    if (S.previewInsightsError) { box.innerHTML = notice(S.previewInsightsError, "error"); return; }
    if (!S.previewInsights?.length) {
      box.innerHTML = `<button type="button" class="ig-btn" data-ig-action="load-media-insights">📊 Post statistikasi</button>`;
      return;
    }
    box.innerHTML = `<div class="ig-mini-insights">${S.previewInsights.map((m) => `<div><b>${number(m.value)}</b><span>${esc(insightLabel(m.name))}</span></div>`).join("")}</div>`;
  }

  function renderComments() {
    const box = node("instagramComments");
    if (!box || !S.preview) return;
    const nonCommentable = S.preview.mediaType === "PROFILE" || S.preview.mediaType === "STORY" || String(S.preview.id).startsWith("profile-");
    if (nonCommentable) { box.innerHTML = ""; return; }
    const mediaId = S.commentsMediaId || S.previewMedia?.id || S.preview.id;
    if (!S.connected || !S.status?.configured) {
      box.innerHTML = `<h4>Kommentariyalar</h4>${notice("Kommentariyalar va javob yuborish uchun Instagram API ulanishi kerak. Lokal media arxivini oflayn ochish mumkin.", "info")}`;
      return;
    }
    const rows = S.comments.map((comment) => {
      const commentId = String(comment.id || "");
      const replies = Array.isArray(comment.replies?.data) ? comment.replies.data : [];
      const replyOpen = S.replyOpenId === commentId;
      const privateOpen = S.privateReplyOpenId === commentId;
      return `<div class="instagram-comment ${comment.hidden ? "is-hidden" : ""}">
        <div class="ig-comment-head">
          <div><b>@${esc(comment.username || "user")}</b><span class="instagram-muted">${esc(date(comment.timestamp))}${comment.hidden ? " · Yashirilgan" : ""}</span></div>
          <span class="instagram-muted">♥ ${number(comment.like_count)}</span>
        </div>
        <p class="ig-comment-text">${esc(comment.text || "")}</p>
        ${commentId ? `<div class="ig-comment-actions">
          <button type="button" class="ig-link-btn" data-ig-action="toggle-reply" data-id="${esc(commentId)}">Javob</button>
          <button type="button" class="ig-link-btn" data-ig-action="toggle-private-reply" data-id="${esc(commentId)}">Private reply</button>
          <button type="button" class="ig-link-btn" data-ig-action="hide-comment" data-id="${esc(commentId)}" data-hide="${comment.hidden ? "0" : "1"}">${comment.hidden ? "Ko‘rsatish" : "Yashirish"}</button>
          <button type="button" class="ig-link-btn danger" data-ig-action="delete-comment" data-id="${esc(commentId)}">O‘chirish</button>
        </div>` : ""}
        ${replies.length ? `<div class="ig-comment-replies">${replies.map((r) => `<div class="ig-reply-item"><b>@${esc(r.username || "user")}</b> ${esc(r.text || "")} <small class="instagram-muted">${esc(date(r.timestamp))}</small></div>`).join("")}</div>` : ""}
        ${replyOpen ? `<form class="instagram-reply" data-ig-form="reply" data-id="${esc(commentId)}" data-media-id="${esc(mediaId)}"><input name="message" required maxlength="2200" placeholder="@${esc(comment.username || "user")} ga javob..." aria-label="Kommentariyaga javob"><button type="submit" class="ig-btn primary">Yuborish</button></form>` : ""}
        ${privateOpen ? `<form class="instagram-reply" data-ig-form="private-reply" data-id="${esc(commentId)}" data-media-id="${esc(mediaId)}"><input name="message" required maxlength="1000" placeholder="Private reply (7 kun ichida 1 marta)..." aria-label="Private reply xabari"><button type="submit" class="ig-btn primary">Yuborish</button></form>` : ""}
      </div>`;
    }).join("");
    const body = S.commentsLoading
      ? `<p class="instagram-muted">Kommentariyalar yuklanmoqda...</p>`
      : (S.comments.length ? rows : `<p class="instagram-muted">Hali kommentariyalar yo‘q.</p>`);
    box.innerHTML = `<div class="instagram-section-head"><h4>Kommentariyalar (${S.comments.length})</h4><button type="button" class="ig-link-btn" data-ig-action="refresh-comments">↻</button></div>
      ${S.commentsError ? notice(S.commentsError, "error") : ""}
      <div class="ig-comments-scroll">${body}</div>
      ${S.commentsNextCursor ? `<button type="button" class="ig-btn" data-ig-action="comments-more" ${S.commentsLoadingMore ? "disabled" : ""}>${S.commentsLoadingMore ? "Yuklanmoqda..." : "Yana kommentariyalar"}</button>` : ""}
      <form class="instagram-reply" data-ig-form="comment" data-id="${esc(mediaId)}"><input name="message" required maxlength="2200" placeholder="Yangi kommentariya qo‘shish..." aria-label="Yangi kommentariya"><button type="submit" class="ig-btn primary">Yuborish</button></form>`;
  }

  function renderModal() {
    const modal = node("instagramModal");
    if (!modal) return;
    const row = S.preview;
    if (!row) { modal.hidden = true; modal.innerHTML = ""; return; }
    const slides = S.previewMedia ? carouselChildren(S.previewMedia) : [];
    const hasCarousel = slides.length > 1;
    const idx = S.previewSlideIndex || 0;
    const canInspectMeta = S.connected && row.mediaType !== "PROFILE" && row.mediaType !== "STORY" && !String(row.id).startsWith("profile-");
    modal.hidden = false;
    modal.innerHTML = `<div class="instagram-modal-card" role="dialog" aria-modal="true" aria-label="Media preview">
      <div class="instagram-modal-head">
        <h3>${esc(row.name || row.caption || "Instagram media")}${hasCarousel ? ` · ${idx + 1}/${slides.length}` : ""}</h3>
        <button type="button" class="instagram-modal-close" data-ig-action="close-modal" aria-label="Yopish">×</button>
      </div>
      <div class="instagram-modal-split">
        <div class="instagram-modal-stage">
          <div class="instagram-preview">
            ${previewContent(row)}
            ${hasCarousel ? `
              <button type="button" class="ig-slide-nav prev" data-ig-action="slide-prev" ${idx <= 0 ? "disabled" : ""} aria-label="Oldingi slayd">‹</button>
              <button type="button" class="ig-slide-nav next" data-ig-action="slide-next" ${idx >= slides.length - 1 ? "disabled" : ""} aria-label="Keyingi slayd">›</button>
              <div class="ig-slide-dots">${slides.map((_, sIdx) => `<button type="button" class="${sIdx === idx ? "active" : ""}" data-ig-action="slide-goto" data-index="${sIdx}" aria-label="Slayd ${sIdx + 1}"></button>`).join("")}</div>
            ` : ""}
          </div>
          <div class="instagram-actions">
            <button type="button" class="ig-btn primary" data-ig-action="download" data-key="${esc(row.key)}">⬇ Yuklab olish</button>
            <button type="button" class="ig-btn" data-ig-action="reveal-archive" data-key="${esc(row.key)}">📂 Papkada ko‘rsatish</button>
            ${row.permalink ? `<button type="button" class="ig-btn" data-ig-action="external" data-url="${esc(row.permalink)}">Instagram’da ochish</button>` : ""}
          </div>
        </div>
        <aside class="instagram-modal-side">
          <p class="instagram-modal-meta">${esc(row.caption || "Izoh yo‘q")}</p>
          <p class="instagram-muted" style="font-size:11px;margin-top:6px">${esc(typeLabel(row.mediaType))} · ${fileSize(row.size)}${row.savedAt ? ` · Arxiv: ${esc(date(row.savedAt))}` : ""}</p>
          ${canInspectMeta ? `<div id="instagramMediaInsightsBox" class="ig-modal-insights"></div>` : ""}
          <div class="instagram-comments" id="instagramComments"></div>
        </aside>
      </div>
    </div>`;
    if (canInspectMeta) renderPreviewInsights();
    renderComments();
  }

  function openPreview(row, parentMedia = null, slideIndex = 0) {
    if (!row) return;
    if (row.available === false) { toast("Lokal media fayli yo‘q. Avval arxivga qayta saqlang.", "error"); return; }
    S.preview = row;
    S.previewMedia = parentMedia || S.media.find((item) => String(item.id) === String(row.parentId || row.id)) || null;
    S.previewSlideIndex = slideIndex;
    S.previewInsights = null;
    S.previewInsightsLoading = false;
    S.previewInsightsError = "";
    S.replyOpenId = "";
    S.privateReplyOpenId = "";
    const commentTargetId = String(S.previewMedia?.id || row.parentId || row.id || "");
    S.comments = [];
    S.commentsError = "";
    S.commentsMediaId = commentTargetId;
    S.commentsNextCursor = "";
    S.commentsLoadingMore = false;
    renderModal();
    if (S.connected && row.mediaType !== "PROFILE" && row.mediaType !== "STORY" && !String(row.id).startsWith("profile-")) {
      loadComments(commentTargetId);
    }
  }

  async function loadMediaInsights() {
    if (!S.preview || S.previewInsightsLoading) return;
    const mediaId = String(S.previewMedia?.id || S.preview.parentId || S.preview.id || "");
    S.previewInsightsLoading = true;
    S.previewInsightsError = "";
    renderPreviewInsights();
    const res = await api("instagramMediaInsights", mediaId, { productType: S.previewMedia?.media_product_type || "" });
    S.previewInsightsLoading = false;
    if (res?.ok) S.previewInsights = Array.isArray(res.metrics) ? res.metrics : [];
    else S.previewInsightsError = res?.error || "Post statistikasi olinmadi";
    renderPreviewInsights();
  }

  async function loadComments(id, { after = "", append = false } = {}) {
    const request = ++S.commentRequest;
    S.commentsMediaId = String(id || "");
    if (append) S.commentsLoadingMore = true;
    else { S.comments = []; S.commentsError = ""; S.commentsLoading = true; }
    renderComments();
    const result = await api("instagramComments", String(id), { after, limit: 50 });
    if (request !== S.commentRequest || String(S.commentsMediaId || "") !== String(id)) return;
    S.commentsLoading = false;
    S.commentsLoadingMore = false;
    if (result?.ok) {
      const incoming = Array.isArray(result.items) ? result.items : [];
      if (append) {
        const known = new Set(S.comments.map((item) => String(item.id || "")));
        S.comments.push(...incoming.filter((item) => !known.has(String(item.id || ""))));
      } else S.comments = incoming;
      S.commentsNextCursor = result.nextCursor || "";
      S.commentsError = "";
    } else {
      if (!append) S.comments = [];
      S.commentsError = result?.error || "Kommentariyalar yuklanmadi";
    }
    renderComments();
  }

  function closeModal() {
    S.preview = null;
    S.previewMedia = null;
    S.previewSlideIndex = 0;
    S.commentsMediaId = "";
    S.commentsNextCursor = "";
    S.commentsLoading = false;
    S.commentsLoadingMore = false;
    S.replyOpenId = "";
    S.privateReplyOpenId = "";
    S.commentRequest += 1;
    renderModal();
  }

  async function saveMedia(key) {
    const result = await api("instagramSaveMedia", String(key || ""));
    if (result?.ok && !result.canceled) toast(`Fayl saqlandi: ${result.name || "media"}`, "success");
    else if (!result?.canceled) toast(result?.error || "Fayl saqlanmadi", "error");
  }

  async function revealArchive(key) {
    const result = await api("instagramRevealArchive", String(key || ""));
    if (!result?.ok) toast(result?.error || "Papkani ochib bo‘lmadi", "error");
  }

  async function deleteArchive(key) {
    const result = await api("instagramDeleteArchive", String(key || ""));
    if (result?.ok) {
      S.archive = S.archive.filter((row) => row.key !== key);
      if (String(S.preview?.key || "") === String(key)) closeModal();
      toast("Lokal arxiv yozuvi o‘chirildi", "success");
      if (S.active) render();
    } else if (!result?.canceled) toast(result?.error || "Lokal arxiv o‘chirilmadi", "error");
  }

  async function archiveProfile() {
    const result = await api("instagramArchiveProfile");
    if (result?.ok && result.item) { upsertArchive(result.item); toast("Profil rasmi arxivga saqlandi", "success"); }
    else if (!result?.ok) toast(result?.error || "Profil rasmi saqlanmadi", "error");
    if (S.active) render();
  }

  async function loadMessages() {
    if (S.messagesLoading) return;
    S.messagesLoading = true;
    S.messagesError = "";
    if (S.active) render();
    const result = await api("instagramMessages");
    S.messagesLoading = false;
    S.messagesLoaded = true;
    if (result?.ok) S.messages = Array.isArray(result.items) ? result.items : [];
    else { S.messages = []; S.messagesError = result?.error || "Lokal outbox yuklanmadi"; }
    if (S.active) render();
  }

  async function loadStories() {
    const result = await api("instagramStories");
    if (result?.ok) {
      S.stories = Array.isArray(result.data) ? result.data : [];
      S.storiesError = "";
    } else {
      S.storiesError = result?.error || "Stories yuklanmadi";
    }
    if (S.active) render();
  }

  async function loadInsights() {
    if (S.insightsLoading) return;
    S.insightsLoading = true;
    S.insightsError = "";
    render();
    const res = await api("instagramInsights", { period: S.insightsPeriod });
    S.insightsLoading = false;
    if (res?.ok) S.insights = res;
    else { S.insights = null; S.insightsError = res?.error || "Statistika yuklanmadi"; }
    if (S.active) render();
  }

  async function loadMore() {
    if (!S.nextCursor || S.loadingMore) return;
    S.loadingMore = true;
    render();
    const result = await api("instagramMedia", { after: S.nextCursor, limit: 12 });
    S.loadingMore = false;
    if (result?.ok) {
      const known = new Set(S.media.map((item) => String(item.id)));
      S.media.push(...(result.data || []).filter((item) => !known.has(String(item.id))));
      S.nextCursor = result.nextCursor || "";
    } else toast(result?.error || "Yana media yuklanmadi", "error");
    if (S.active) render();
  }

  async function refresh() {
    const request = ++S.request;
    S.loading = true;
    S.error = "";
    render();
    // Lokal arxiv API tokeni bo‘lmasa ham ochiladi.
    const [status, archive] = await Promise.all([
      api("instagramStatus"), api("instagramArchiveList"),
    ]);
    if (request !== S.request) return;
    S.status = status;
    if (archive?.ok && Array.isArray(archive.items)) S.archive = archive.items;
    if (!status?.ok || !status.configured || status.graphVersionValid === false) {
      S.connected = false;
      S.loading = false;
      if (status && !status.ok) S.error = status.error || "Instagram statusi olinmadi";
      else if (status?.graphVersionValid === false) S.error = status.graphVersionError || "Graph versiyasi noto‘g‘ri";
      else if (archive && !archive.ok) S.error = archive.error || "Lokal arxivni ochib bo‘lmadi";
      render();
      return;
    }
    const [profile, media] = await Promise.all([
      api("instagramProfile"), api("instagramMedia", { limit: 12 }),
    ]);
    if (request !== S.request) return;
    S.connected = Boolean(profile?.ok);
    S.profile = profile?.ok ? profile.profile : null;
    S.media = media?.ok && Array.isArray(media.data) ? media.data : [];
    S.nextCursor = media?.ok ? (media.nextCursor || "") : "";
    S.error = profile?.ok && media?.ok
      ? (archive?.ok ? "" : archive?.error || "Lokal arxivni ochib bo‘lmadi")
      : (profile?.error || media?.error || "Instagram ma'lumoti yuklanmadi");
    S.loading = false;
    render();
    // Profil/thumbnail/story’lar faqat foydalanuvchi tugmasi bilan arxivga yuklanadi.
  }

  function authConfigMode(values = {}) {
    const mode = String(values.authMode || S.status?.authMode || "manual");
    return ["manual", "instagram_login", "unified_login"].includes(mode) ? mode : "manual";
  }

  function validateAuthConfig(values, mode) {
    const st = S.status || {};
    const ver = String(values.graphVersion || "").trim();
    if (ver && !/^v\d+\.\d+$/.test(ver)) throw new Error("Graph versiyasi noto‘g‘ri (masalan: v22.0)");
    if (mode === "manual") return;
    const hasAppId = Boolean(String(values.appId || "").trim()) || Boolean(st.hasAppId);
    const hasAppSecret = Boolean(values.appSecret) || Boolean(st.hasAppSecret);
    const redirectUri = String(values.redirectUri || "").trim() || String(st.redirectUri || "");
    const configId = String(values.configId || "").trim() || String(st.configId || "");
    if (!hasAppId) throw new Error("App ID kiriting");
    if (!hasAppSecret) throw new Error("App Secret kiriting");
    if (!redirectUri) throw new Error("OAuth Redirect URI kiriting");
    if (!/^https:\/\//i.test(redirectUri)) throw new Error("OAuth Redirect URI HTTPS bo‘lishi kerak");
    if (mode === "unified_login" && !configId) throw new Error("Unified Login uchun Configuration ID (config_id) kiriting");
  }

  function authConfigUpdates(values, mode) {
    const updates = { INSTAGRAM_AUTH_MODE: mode };
    const token = String(values.accessToken || "").trim();
    if (token) updates.INSTAGRAM_ACCESS_TOKEN = token;
    const accountId = String(values.accountId || "").trim();
    if (accountId) updates.INSTAGRAM_BUSINESS_ACCOUNT_ID = accountId;
    const appId = String(values.appId || "").trim();
    if (appId) updates.INSTAGRAM_APP_ID = appId;
    if (values.appSecret) updates.INSTAGRAM_APP_SECRET = String(values.appSecret).trim();
    const redirectUri = String(values.redirectUri || "").trim();
    if (redirectUri) updates.INSTAGRAM_OAUTH_REDIRECT_URI = redirectUri;
    const configId = String(values.configId || "").trim();
    if (configId) updates.INSTAGRAM_CONFIG_ID = configId;
    if (values.scopes !== undefined) updates.INSTAGRAM_OAUTH_SCOPES = String(values.scopes || "").trim();
    const ver = String(values.graphVersion || "").trim();
    if (ver) updates.INSTAGRAM_GRAPH_VERSION = ver;
    return updates;
  }

  async function verifyApi() {
    const res = await api("instagramVerify");
    if (res?.ok) {
      S.error = "";
      toast(`Ulanish tasdiqlandi: @${res.profile?.username || res.profile?.id || "instagram"}`, "success");
      S.showSetup = false;
      await refresh();
    } else {
      const message = res?.error || "Instagram ulanishi tasdiqlanmadi";
      S.error = message;
      S.showSetup = true;
      toast(message, "error");
      if (S.active) render();
    }
  }

  async function startOAuth() {
    if (S.oauthBusy) return;
    const form = node("instagramConfigForm");
    if (!form) return;
    const values = readForm(form) || {};
    const mode = authConfigMode(values);
    if (mode === "manual") {
      toast("OAuth uchun «Instagram Business Login» yoki «Unified Login» rejimini tanlang", "error");
      return;
    }
    let updates;
    try {
      validateAuthConfig(values, mode);
      updates = authConfigUpdates(values, mode);
    } catch (error) {
      toast(error.message || "OAuth sozlamalari noto‘g‘ri", "error");
      return;
    }
    S.oauthBusy = true;
    S.error = "";
    S.oauthDiscovery = null;
    const saved = await api("saveEnv", updates);
    if (!saved?.ok) {
      S.oauthBusy = false;
      S.showSetup = true;
      S.error = saved?.error || "OAuth sozlamalari saqlanmadi";
      toast(S.error, "error");
      if (S.active) render();
      return;
    }
    form.querySelectorAll('input[type="password"]').forEach((input) => { input.value = ""; });
    if (S.active) render();
    const result = await api("instagramOAuthStart");
    S.oauthBusy = false;
    if (result?.ok) {
      S.showSetup = true;
      S.oauthDiscovery = {
        mode: result.mode || mode,
        accountId: result.accountId || "",
        username: result.username || "",
        accounts: Array.isArray(result.accounts)
          ? result.accounts
              .filter((row) => row && row.id)
              .map((row) => ({ id: String(row.id), username: String(row.username || "") }))
          : [],
      };
      toast(`Meta OAuth yakunlandi: @${result.username || result.accountId || "instagram"}`, "success");
      await verifyApi();
      if (S.active) render();
    } else if (result?.canceled) {
      S.showSetup = true;
      S.oauthDiscovery = null;
      S.error = "";
      toast("OAuth bekor qilindi. Qayta urinib ko‘ring.", "info");
      if (S.active) render();
    } else {
      S.showSetup = true;
      S.oauthDiscovery = null;
      S.error = result?.error || "OAuth amalga oshmadi";
      toast(S.error, "error");
      if (S.active) render();
    }
  }

  async function refreshToken() {
    if (S.tokenBusy || S.oauthBusy) return;
    S.tokenBusy = true;
    S.error = "";
    if (S.active) render();
    const result = await api("instagramRefreshToken");
    S.tokenBusy = false;
    if (result?.ok) {
      toast("Instagram OAuth tokeni yangilandi", "success");
      await refresh();
    } else {
      S.error = result?.error || "Token yangilanmadi";
      toast(S.error, "error");
      if (S.active) render();
    }
  }

  async function submitConfig(form) {
    if (S.oauthBusy) return;
    const values = readForm(form) || {};
    const mode = authConfigMode(values);
    if (mode === "manual") {
      if (!values.accessToken && !S.status?.hasToken) { toast("Access token kiriting yoki «Meta orqali rasmiy ulash»dan foydalaning", "error"); return; }
      if (!String(values.accountId || "").trim() && !S.status?.hasAccountId) { toast("Instagram Business/Creator ID kiriting", "error"); return; }
    } else {
      try { validateAuthConfig(values, mode); }
      catch (error) { toast(error.message || "OAuth sozlamalari noto‘g‘ri", "error"); return; }
      if (!values.accessToken && !S.status?.hasToken) {
        toast("Avval «Meta orqali rasmiy ulash» tugmasi bilan ulaning yoki access token kiriting", "error");
        return;
      }
    }
    let updates;
    try { updates = authConfigUpdates(values, mode); }
    catch (error) { toast(error.message || "Sozlamalar noto‘g‘ri", "error"); return; }
    const button = form.querySelector("button[type=submit]");
    if (button) button.disabled = true;
    const result = await api("saveEnv", updates);
    if (!result?.ok) {
      if (button) button.disabled = false;
      toast(result?.error || "Instagram sozlamalari saqlanmadi", "error");
      return;
    }
    form.querySelectorAll('input[type="password"]').forEach((input) => { input.value = ""; });
    const verified = await api("instagramVerify");
    if (button) button.disabled = false;
    if (verified?.ok) {
      S.showSetup = false;
      S.error = "";
      toast(`Sozlamalar saqlandi va ulandi: @${verified.profile?.username || "instagram"}`, "success");
    } else {
      S.showSetup = true;
      S.error = verified?.error || "Saqlandi, lekin ulanish xato qaytardi";
      toast(S.error, "error");
    }
    await refresh();
    if (S.active) render();
  }

  async function submitPublish(form, isStudio = false) {
    const values = readForm(form) || {};
    const type = String(values.type || "IMAGE").toUpperCase();
    const payload = { type, caption: values.caption || "" };
    if (type === "CAROUSEL") {
      payload.items = S.carouselSlides.filter((s) => String(s.url || "").trim()).map((s) => ({
        type: s.type || "IMAGE", url: String(s.url).trim(), thumbnailUrl: String(s.thumbnailUrl || "").trim(),
      }));
      if (payload.items.length < 2) { toast("Carousel uchun kamida 2 ta HTTPS havola kiriting", "error"); return; }
    } else {
      if (!values.url) { toast("HTTPS havola kiriting", "error"); return; }
      payload.url = values.url;
      if (values.thumbnailUrl) payload.thumbnailUrl = values.thumbnailUrl;
      if (values.coverUrl) payload.coverUrl = values.coverUrl;
      if (values.thumbOffset !== undefined && values.thumbOffset !== "") payload.thumbOffset = Number(values.thumbOffset);
      if (values.storyMediaType) payload.storyMediaType = values.storyMediaType;
      if (isStudio && type === "REELS") {
        const shareBox = form.elements?.namedItem?.("shareToFeed");
        payload.shareToFeed = shareBox ? Boolean(shareBox.checked) : true;
      }
    }
    const button = form.querySelector("button[type=submit]");
    if (button) button.disabled = true;
    const result = await api("instagramPublish", payload);
    if (button) button.disabled = false;
    if (result?.ok) {
      toast("Publish muvaffaqiyatli yuborildi!", "success");
      form.reset();
      if (type === "CAROUSEL") S.carouselSlides = [{ type: "IMAGE", url: "", thumbnailUrl: "" }, { type: "IMAGE", url: "", thumbnailUrl: "" }];
      await refresh();
    } else if (!result?.canceled) toast(result?.error || "Publish yuborilmadi", "error");
  }

  function saveDraft() {
    const form = node("instagramStudioForm");
    if (!form) return;
    const values = readForm(form) || {};
    const draft = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: S.publishType,
      url: values.url || "",
      caption: values.caption || "",
      coverUrl: values.coverUrl || "",
      thumbnailUrl: values.thumbnailUrl || "",
      storyMediaType: values.storyMediaType || "IMAGE",
      slides: S.publishType === "CAROUSEL" ? S.carouselSlides.map((s) => ({ ...s })) : [],
      savedAt: new Date().toISOString(),
    };
    S.drafts.unshift(draft);
    S.drafts = S.drafts.slice(0, 20);
    saveStorage(DRAFTS_KEY, S.drafts);
    toast("Qoralama lokal saqlandi", "success");
    render();
  }

  function loadDraft(draftId) {
    const draft = S.drafts.find((item) => item.id === draftId);
    if (!draft) return;
    S.publishType = draft.type || "REELS";
    if (Array.isArray(draft.slides) && draft.slides.length >= 2) S.carouselSlides = draft.slides.map((s) => ({ ...s }));
    render();
    const form = node("instagramStudioForm");
    if (form) restoreForm(form, { url: draft.url, caption: draft.caption, coverUrl: draft.coverUrl, thumbnailUrl: draft.thumbnailUrl, storyMediaType: draft.storyMediaType });
    toast("Qoralama yuklandi", "info");
  }

  async function submitComment(form) {
    const values = readForm(form) || {};
    if (!values.message?.trim()) return;
    const mediaId = form.dataset.id || S.commentsMediaId;
    const btn = form.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;
    const result = await api("instagramComment", mediaId, values.message);
    if (btn) btn.disabled = false;
    if (result?.ok) {
      toast("Kommentariya qo‘shildi", "success");
      form.reset();
      await loadComments(mediaId);
    } else if (!result?.canceled) toast(result?.error || "Kommentariya qo‘shilmadi", "error");
  }

  async function submitReply(form) {
    const values = readForm(form) || {};
    if (!values.message?.trim()) return;
    const mediaId = form.dataset.mediaId || S.commentsMediaId;
    const btn = form.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;
    const result = await api("instagramReply", form.dataset.id, values.message);
    if (btn) btn.disabled = false;
    if (result?.ok) {
      toast("Javob yuborildi", "success");
      S.replyOpenId = "";
      form.reset();
      await loadComments(mediaId);
    } else if (!result?.canceled) toast(result?.error || "Javob yuborilmadi", "error");
  }

  async function submitPrivateReply(form) {
    const values = readForm(form) || {};
    if (!values.message?.trim()) return;
    const mediaId = form.dataset.mediaId || S.commentsMediaId;
    const btn = form.querySelector("button[type=submit]");
    if (btn) btn.disabled = true;
    const result = await api("instagramPrivateReply", form.dataset.id, values.message, mediaId);
    if (btn) btn.disabled = false;
    if (result?.ok) {
      toast("Private reply yuborildi", "success");
      S.privateReplyOpenId = "";
      S.messagesLoaded = false;
      form.reset();
      await loadComments(mediaId);
      if (S.tab === "messages") await loadMessages();
    } else if (!result?.canceled) toast(result?.error || "Private reply yuborilmadi", "error");
  }

  function updatePrefs(patch) {
    S.prefs = { ...S.prefs, ...patch };
    saveStorage(PREFS_KEY, S.prefs);
    render();
  }

  async function click(event) {
    const modal = node("instagramModal");
    if (modal && event.target === modal && S.preview) { closeModal(); return; }
    const target = event.target.closest?.("[data-ig-action]");
    if (!target) return;
    const action = target.dataset.igAction;
    if (action === "tab") {
      S.tab = target.dataset.tab || "media";
      S.error = "";
      render();
      if (S.tab === "stories" && S.connected && !S.stories.length && !S.storiesError) loadStories();
      if (S.tab === "insights" && S.connected && !S.insights && !S.insightsLoading) loadInsights();
      if (S.tab === "messages" && !S.messagesLoaded && !S.messagesLoading) loadMessages();
    } else if (action === "close-setup") { S.showSetup = false; render(); }
    else if (action === "verify-api") verifyApi();
    else if (action === "oauth-start") startOAuth();
    else if (action === "refresh-token") refreshToken();
    else if (action === "refresh" || action === "retry") refresh();
    else if (action === "load-more") loadMore();
    else if (action === "load-stories") loadStories();
    else if (action === "load-insights") loadInsights();
    else if (action === "load-media-insights") loadMediaInsights();
    else if (action === "comments-more") loadComments(S.commentsMediaId, { after: S.commentsNextCursor, append: true });
    else if (action === "refresh-comments") loadComments(S.commentsMediaId);
    else if (action === "toggle-reply") { S.replyOpenId = S.replyOpenId === target.dataset.id ? "" : target.dataset.id; renderComments(); }
    else if (action === "toggle-private-reply") { S.privateReplyOpenId = S.privateReplyOpenId === target.dataset.id ? "" : target.dataset.id; renderComments(); }
    else if (action === "load-messages") loadMessages();
    else if (action === "hide-comment") {
      const res = await api("instagramHideComment", target.dataset.id, target.dataset.hide === "1");
      if (res?.ok) { toast("Kommentariya holati yangilandi", "success"); loadComments(S.commentsMediaId); }
      else if (!res?.canceled) toast(res?.error || "Amal bajarilmadi", "error");
    } else if (action === "delete-comment") {
      const res = await api("instagramDeleteComment", target.dataset.id);
      if (res?.ok) { toast("Kommentariya o‘chirildi", "success"); loadComments(S.commentsMediaId); }
      else if (!res?.canceled) toast(res?.error || "Kommentariya o‘chirilmadi", "error");
    } else if (action === "archive-thumb") archiveItem(target.dataset.id, true);
    else if (action === "archive-story") archiveStoryItem(target.dataset.id);
    else if (action === "open") openMedia(target.dataset.id);
    else if (action === "open-story") openStory(target.dataset.id);
    else if (action === "slide-prev" && S.previewMedia) openMedia(S.previewMedia.id, Math.max(0, S.previewSlideIndex - 1));
    else if (action === "slide-next" && S.previewMedia) openMedia(S.previewMedia.id, S.previewSlideIndex + 1);
    else if (action === "slide-goto" && S.previewMedia) openMedia(S.previewMedia.id, Number(target.dataset.index) || 0);
    else if (action === "open-archive") openPreview(S.archive.find((row) => row.key === target.dataset.key));
    else if (action === "download") saveMedia(target.dataset.key);
    else if (action === "reveal-archive") revealArchive(target.dataset.key);
    else if (action === "delete-archive") deleteArchive(target.dataset.key);
    else if (action === "close-modal") closeModal();
    else if (action === "profile-archive") archiveProfile();
    else if (action === "publish-type") { S.publishType = target.dataset.type || "REELS"; render(); }
    else if (action === "add-slide" && S.carouselSlides.length < 10) { S.carouselSlides.push({ type: "IMAGE", url: "", thumbnailUrl: "" }); render(); }
    else if (action === "remove-slide" && S.carouselSlides.length > 2) { S.carouselSlides.splice(Number(target.dataset.index), 1); render(); }
    else if (action === "save-draft") saveDraft();
    else if (action === "load-draft") loadDraft(target.dataset.id);
    else if (action === "delete-draft") { S.drafts = S.drafts.filter((d) => d.id !== target.dataset.id); saveStorage(DRAFTS_KEY, S.drafts); render(); }
    else if (action === "view-mode") updatePrefs({ viewMode: target.dataset.mode === "list" ? "list" : "grid" });
    else if (action === "set-theme") updatePrefs({ theme: target.dataset.theme || "instagram" });
    else if (action === "set-density") updatePrefs({ density: target.dataset.density || "normal" });
    else if (action === "reset-prefs") { S.prefs = { ...DEFAULT_PREFS }; saveStorage(PREFS_KEY, S.prefs); render(); }
    else if (action === "external" && /^https:\/\//i.test(target.dataset.url || "")) {
      event.preventDefault();
      window.desktopAPI?.openExternal(target.dataset.url);
    }
  }

  function input(event) {
    const el = event.target;
    if (!el) return;
    if (el.dataset?.slideField !== undefined) {
      const idx = Number(el.dataset.slideIndex);
      if (S.carouselSlides[idx]) S.carouselSlides[idx][el.dataset.slideField] = el.value;
      return;
    }
    if (el.dataset?.igInput === "feed-query") {
      S.feedQuery = el.value;
      const pos = el.selectionStart;
      render();
      const restored = node("instagramFeedSearch");
      if (restored) { restored.focus(); restored.setSelectionRange?.(pos, pos); }
    } else if (el.dataset?.igInput === "archive-query") {
      S.archiveQuery = el.value;
      const pos = el.selectionStart;
      render();
      const restored = document.querySelector?.('[data-ig-input="archive-query"]');
      if (restored) { restored.focus(); restored.setSelectionRange?.(pos, pos); }
    }
  }

  function change(event) {
    const el = event.target;
    if (!el) return;
    if (el.dataset?.slideField !== undefined) {
      const idx = Number(el.dataset.slideIndex);
      if (S.carouselSlides[idx]) S.carouselSlides[idx][el.dataset.slideField] = el.value;
    } else if (el.dataset?.igChange === "feed-filter") { S.feedFilter = el.value; render(); }
    else if (el.dataset?.igChange === "feed-sort") { S.feedSort = el.value; render(); }
    else if (el.dataset?.igChange === "archive-filter") { S.archiveFilter = el.value; render(); }
    else if (el.dataset?.igChange === "insights-period") { S.insightsPeriod = el.value; loadInsights(); }
    else if (el.dataset?.igToggle) updatePrefs({ [el.dataset.igToggle]: Boolean(el.checked) });
  }

  async function submit(event) {
    const form = event.target.closest?.("form[data-ig-form]");
    if (!form) return;
    event.preventDefault();
    if (form.dataset.igForm === "config") await submitConfig(form);
    else if (form.dataset.igForm === "publish") await submitPublish(form, false);
    else if (form.dataset.igForm === "studio") await submitPublish(form, true);
    else if (form.dataset.igForm === "comment") await submitComment(form);
    else if (form.dataset.igForm === "reply") await submitReply(form);
    else if (form.dataset.igForm === "private-reply") await submitPrivateReply(form);
  }

  function bind() {
    if (S.bound) return;
    S.bound = true;
    const root = node("instagramRoot");
    const modal = node("instagramModal");
    root?.addEventListener("click", click);
    root?.addEventListener("input", input);
    root?.addEventListener("change", change);
    root?.addEventListener("submit", submit);
    modal?.addEventListener("click", click);
    modal?.addEventListener("submit", submit);
    node("instagramRefreshBtn")?.addEventListener("click", refresh);
    node("instagramSettingsBtn")?.addEventListener("click", () => { S.showSetup = !S.showSetup; render(); });
    window.addEventListener("keydown", (event) => {
      if (!S.active || !S.preview) return;
      if (event.key === "Escape") { event.preventDefault(); closeModal(); }
      else if (event.key === "ArrowLeft" && S.previewMedia && S.previewSlideIndex > 0) {
        event.preventDefault();
        openMedia(S.previewMedia.id, S.previewSlideIndex - 1);
      } else if (event.key === "ArrowRight" && S.previewMedia && S.previewSlideIndex < carouselChildren(S.previewMedia).length - 1) {
        event.preventDefault();
        openMedia(S.previewMedia.id, S.previewSlideIndex + 1);
      }
    });
  }

  function activate() {
    S.active = true;
    bind();
    return refresh();
  }

  function deactivate() {
    S.active = false;
    S.request += 1;
    closeModal();
  }

  return { activate, deactivate, refresh };
})();
