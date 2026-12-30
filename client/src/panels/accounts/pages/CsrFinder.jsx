import { useState, useEffect, useCallback, useRef } from "react";
import { apiGet, apiPost } from "../api/auth";
import "../../social/pages/socialMapsScraper.css";
import "../../social/pages/socialAiScrapper.css";

const shortDate = (value) => {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
};

const formatCr = (n) => {
  if (n == null || Number.isNaN(Number(n))) return "n/a";
  return `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;
};

const formatPhone = (digits) => {
  const d = String(digits || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  return d ? `+${d}` : "";
};

const pct = (part, total) => (total > 0 ? `${Math.round((part / total) * 100)}%` : "0%");

function Icon({ name, size = 17 }) {
  const c = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  switch (name) {
    case "sparkle":
      return (
        <svg {...c}>
          <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
        </svg>
      );
    case "mail":
      return (
        <svg {...c}>
          <rect x="2" y="4" width="20" height="16" rx="2" />
          <path d="m22 7-9 6-9-6" />
        </svg>
      );
    case "phone":
      return (
        <svg {...c}>
          <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z" />
        </svg>
      );
    case "search":
      return (
        <svg {...c}>
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      );
    case "folder":
      return (
        <svg {...c}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case "list":
      return (
        <svg {...c}>
          <line x1="8" y1="6" x2="21" y2="6" />
          <line x1="8" y1="12" x2="21" y2="12" />
          <line x1="8" y1="18" x2="21" y2="18" />
          <line x1="3" y1="6" x2="3.01" y2="6" />
          <line x1="3" y1="12" x2="3.01" y2="12" />
          <line x1="3" y1="18" x2="3.01" y2="18" />
        </svg>
      );
    case "check":
      return (
        <svg {...c}>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      );
    case "clock":
      return (
        <svg {...c}>
          <circle cx="12" cy="12" r="9" />
          <polyline points="12 7 12 12 15.5 14" />
        </svg>
      );
    case "info":
      return (
        <svg {...c}>
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="11" x2="12" y2="16" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
      );
    default:
      return null;
  }
}

const emptyData = {
  companies: [],
  nearCompanies: [],
  summary: {
    total: 0,
    eligible: 0,
    near_eligible: 0,
    target_total: 0,
    with_email: 0,
    emails_total: 0,
    with_phone: 0,
    whatsapp_valid: 0,
    last_fetched: null,
    today: {
      total: 0,
      eligible: 0,
      near_eligible: 0,
      target_total: 0,
      with_email: 0,
      emails_total: 0,
      with_phone: 0,
      whatsapp_valid: 0,
    },
  },
  thresholds: { turnoverCr: 1000, netProfitCr: 5, netWorthCr: 500 },
  job: { status: "idle", log: [] },
  email_job: { status: "idle", log: [] },
};

export default function CsrFinder() {
  const [data, setData] = useState(emptyData);
  const [tab, setTab] = useState("eligible");
  const [kpiPeriod, setKpiPeriod] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [limit, setLimit] = useState(25);
  const [rescanAll, setRescanAll] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const logRef = useRef(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoRef = useRef(null);

  const [folders, setFolders] = useState([]);
  const [folderId, setFolderId] = useState("");
  const [newFolderName, setNewFolderName] = useState("");
  const [savingFolder, setSavingFolder] = useState(false);

  const applyData = useCallback((res) => {
    setData({
      companies: Array.isArray(res?.companies) ? res.companies : [],
      nearCompanies: Array.isArray(res?.near_companies) ? res.near_companies : [],
      summary: res?.summary || emptyData.summary,
      thresholds: res?.thresholds || emptyData.thresholds,
      job: res?.job || { status: "idle", log: [] },
      email_job: res?.email_job || { status: "idle", log: [] },
    });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet("/csr/screener");
      applyData(res);
    } catch (e) {
      setError(e?.message || "Failed to load CSR Finder data");
    } finally {
      setLoading(false);
    }
  }, [applyData]);

  useEffect(() => {
    load();
  }, [load]);

  const loadFolders = useCallback(async (preferCsr = false) => {
    try {
      const res = await apiGet("/maps-folders");
      const list = Array.isArray(res?.folders) ? res.folders : [];
      setFolders(list);
      setFolderId((cur) => {
        if (cur && cur !== "__new__" && list.some((f) => String(f.id) === String(cur))) return cur;
        if (preferCsr) {
          const csrFolder = list.find((f) => /csr/i.test(String(f.name || "")));
          if (csrFolder) return String(csrFolder.id);
        }
        return cur;
      });
    } catch {
      setFolders([]);
    }
  }, []);

  useEffect(() => {
    loadFolders(true);
  }, [loadFolders]);

  // Poll the Screener scan.
  const running = data?.job?.status === "running";
  useEffect(() => {
    if (!running) return undefined;
    let tick = 0;
    const timer = setInterval(async () => {
      tick += 1;
      try {
        const res = await apiGet("/csr/screener/status");
        const summary = res?.summary;
        setData((prev) => ({
          ...prev,
          summary: summary || prev.summary,
          job: res?.status ? { ...res } : prev.job,
        }));
        if (res?.status && res.status !== "running") {
          clearInterval(timer);
          if (res.status === "done") {
            setNotice(
              `Screener scan finished: checked ${res.processed || 0}, eligible ${res.eligible || 0}, soon eligible ${res.near || 0}. Results auto-save into the selected folder (deduped). Email lookup runs automatically for new leads.`
            );
          } else if (res.status === "failed") {
            setError(res.error || "Screener scan failed.");
          } else if (res.status === "stopped") {
            setNotice("Screener scan stopped. Progress is saved.");
          }
          const full = await apiGet("/csr/screener");
          applyData(full);
        } else if (tick % 4 === 0) {
          const full = await apiGet("/csr/screener");
          if (full?.job?.status === "running") {
            setData((prev) => ({
              ...prev,
              companies: Array.isArray(full.companies) ? full.companies : prev.companies,
              nearCompanies: Array.isArray(full.near_companies) ? full.near_companies : prev.nearCompanies,
              summary: full.summary || prev.summary,
              email_job: full.email_job || prev.email_job,
            }));
          }
        }
      } catch {
        // keep polling; transient error
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [running, applyData]);

  // Poll the automatic email lookup job (started automatically after scans).
  const emailRunning = data?.email_job?.status === "running";
  useEffect(() => {
    if (!emailRunning) return undefined;
    let tick = 0;
    const timer = setInterval(async () => {
      tick += 1;
      try {
        const job = await apiGet("/csr/screener/emails/status");
        setData((prev) => ({ ...prev, email_job: job }));
        if (job?.status && job.status !== "running") {
          clearInterval(timer);
          if (job.status === "done") {
            setNotice((prev) =>
              `Email lookup finished: checked ${job.processed || 0} companies, found emails for ${job.found || 0}. Newly contactable companies auto-saved into the folder (deduped).`
            );
          } else if (job.status === "failed") {
            setError(job.error || "Email lookup failed.");
          } else if (job.status === "stopped") {
            setNotice("Email lookup stopped. Progress is saved.");
          }
          const full = await apiGet("/csr/screener");
          applyData(full);
        } else if (tick % 3 === 0) {
          const full = await apiGet("/csr/screener");
          if (full?.email_job?.status === "running") {
            setData((prev) => ({
              ...prev,
              companies: Array.isArray(full.companies) ? full.companies : prev.companies,
              nearCompanies: Array.isArray(full.near_companies) ? full.near_companies : prev.nearCompanies,
              summary: full.summary || prev.summary,
              email_job: full.email_job || prev.email_job,
            }));
          }
        }
      } catch {
        // keep polling; transient error
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [emailRunning, applyData]);

  useEffect(() => {
    if (showLog && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [showLog, data]);

  useEffect(() => {
    if (!infoOpen) return undefined;
    const onDown = (event) => {
      if (infoRef.current && !infoRef.current.contains(event.target)) setInfoOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setInfoOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [infoOpen]);

  const selectedFolder = folders.find((f) => String(f.id) === String(folderId)) || null;
  const hasSelectedFolder = Boolean(selectedFolder);

  // Catch-up auto-save: companies scanned before auto-save could file them
  // (including ones with no email/phone yet) are filed as soon as the page
  // opens with a destination folder selected.
  const autoSaveTriedRef = useRef("");
  const unfiledCount =
    (data.companies?.filter((c) => !c.folder_id).length || 0) +
    (data.nearCompanies?.filter((c) => !c.folder_id).length || 0);
  useEffect(() => {
    if (loading || running || !hasSelectedFolder || unfiledCount === 0) return undefined;
    const key = `${folderId}:${unfiledCount}`;
    if (autoSaveTriedRef.current === key) return undefined;
    autoSaveTriedRef.current = key;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiPost("/csr/screener/folders/save", { folderId, scope: "all" }, 180000);
        if ((res?.companies || 0) > 0 && !cancelled) {
          const saved = res?.companiesSaved ?? 0;
          setNotice(
            `Auto-saved ${saved} compan${saved === 1 ? "y" : "ies"} into "${res?.folder?.name || selectedFolder?.name || "your folder"}".`
          );
          await Promise.all([load(), loadFolders()]);
        }
      } catch {
        // Allow a retry on the next reload/change.
        autoSaveTriedRef.current = "";
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, running, hasSelectedFolder, folderId, unfiledCount, load, loadFolders, selectedFolder]);

  // Automatically run email/mobile lookup for scraped companies that still
  // have no email (including previously saved leads) once the page loads.
  const emailAutoTriedRef = useRef(false);
  const needsEmailLookup = [...(data.companies || []), ...(data.nearCompanies || [])].some(
    (c) => !c.email_checked_at && !(c.company_emails?.length)
  );
  useEffect(() => {
    if (loading || running || data.email_job?.status === "running" || emailAutoTriedRef.current || !needsEmailLookup) {
      return undefined;
    }
    emailAutoTriedRef.current = true;
    (async () => {
      try {
        const res = await apiPost("/csr/screener/emails", { limit: 0, recheck: false });
        if (res?.job) setData((prev) => ({ ...prev, email_job: res.job }));
      } catch {
        emailAutoTriedRef.current = false;
      }
    })();
    return undefined;
  }, [loading, running, data.email_job?.status, needsEmailLookup]);

  const startScan = async () => {
    setError("");
    setNotice("");
    if (!hasSelectedFolder) {
      setError("Select a folder first — scanned companies will be saved there.");
      return;
    }
    try {
      const res = await apiPost("/csr/screener/sync", {
        limit: Number(limit) || 0,
        refreshDays: rescanAll ? 0 : 7,
        folderId,
      });
      setData((prev) => ({ ...prev, job: res.job || { status: "running", log: [] } }));
      setNotice(
        res.started
          ? `Screener scan started. Eligible & soon-eligible companies auto-save into "${selectedFolder?.name || "your folder"}" after the scan (deduped, one lead per company).`
          : "Screener scan is already running."
      );
    } catch (e) {
      setError(e?.message || "Failed to start Screener scan");
    }
  };

  const stopScan = async () => {
    try {
      const res = await apiPost("/csr/screener/stop", {});
      if (res?.job) setData((prev) => ({ ...prev, job: res.job }));
    } catch (e) {
      setError(e?.message || "Failed to stop Screener scan");
    }
  };

  const switchTab = (next) => setTab(next);

  const createFolderOnly = async () => {
    const name = newFolderName.trim();
    if (!name) {
      setError("Enter a folder name first.");
      return;
    }
    setSavingFolder(true);
    setError("");
    setNotice("");
    try {
      const res = await apiPost("/maps-folders", { name });
      const folder = res?.folder;
      setNotice(`Folder "${folder?.name || name}" created. It is now the destination — scanning is unlocked and results will auto-save into it.`);
      if (folder?.id) setFolderId(String(folder.id));
      setNewFolderName("");
      await loadFolders();
    } catch (e) {
      setError(e?.message || "Failed to create folder");
    } finally {
      setSavingFolder(false);
    }
  };

  const thresholds = data.thresholds || emptyData.thresholds;
  const summary = data.summary || emptyData.summary;
  const todaySummary = summary.today || {};
  // Counts are per user: "today" = scraped by you today, "all" = everything you scraped
  // (folder-filed companies are already removed on the server).
  const period = kpiPeriod === "today" ? todaySummary : summary;
  const periodSuffix = kpiPeriod === "today" ? " today" : "";
  const job = data.job || { status: "idle", log: [] };
  const emailJob = data.email_job || { status: "idle", log: [] };

  const sourceList = tab === "near" ? data.nearCompanies : data.companies;
  const q = query.trim().toLowerCase();
  const filtered = sourceList.filter((c) => {
    if (!q) return true;
    const basis = tab === "near" ? c.near_eligibility_basis : c.eligibility_basis;
    return `${c.company_name} ${c.symbol || ""} ${(basis || []).join(" ")}`.toLowerCase().includes(q);
  });
  const shown = filtered.slice(0, 300);
  const targetTotal = period.target_total ?? 0;
  const emailPct = pct(period.with_email ?? 0, targetTotal);
  const waPct = pct(period.whatsapp_valid ?? 0, period.with_phone ?? 0);

  const eligibleCount = period.eligible ?? 0;
  const nearCount = period.near_eligible ?? 0;
  const statCards = [
    {
      id: "total",
      label: "Total Companies Scanned",
      icon: "sparkle",
      value: period.total ?? 0,
      pill: kpiPeriod === "today" ? "today" : "all scraped",
      hint: `Eligible ${eligibleCount} · Soon eligible ${nearCount}${periodSuffix} · by you`,
    },
    {
      id: "eligible",
      label: "Eligible Now",
      icon: "check",
      value: eligibleCount,
      pill: pct(eligibleCount, targetTotal),
      hint: `${eligibleCount} of ${targetTotal} target companies ready${periodSuffix}`,
    },
    {
      id: "near",
      label: "Soon Eligible",
      icon: "clock",
      value: nearCount,
      pill: pct(nearCount, targetTotal),
      hint: `${nearCount} of ${targetTotal} target companies in reach${periodSuffix}`,
    },
    {
      id: "emails",
      label: "Valid Emails",
      icon: "mail",
      value: period.emails_total ?? 0,
      pill: emailPct,
      hint: `${period.with_email ?? 0} companies with email${periodSuffix} · ${Math.max(0, targetTotal - (period.with_email ?? 0))} without`,
    },
    {
      id: "whatsapp",
      label: "WhatsApp Valid",
      icon: "phone",
      value: period.whatsapp_valid ?? 0,
      pill: waPct,
      hint: `${period.with_phone ?? 0} mobile(s) found${periodSuffix} · ${Math.max(0, (period.with_phone ?? 0) - (period.whatsapp_valid ?? 0))} not on WA`,
    },
  ];

  const infoSectionTitle = {
    fontSize: 10.5,
    fontFamily: "var(--mp-mono)",
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    fontWeight: 600,
    color: "var(--mp-ink-soft)",
    marginBottom: 5,
  };
  const infoText = { margin: 0, fontSize: 12, lineHeight: 1.55, color: "var(--mp-ink-soft)" };
  const infoList = {
    margin: 0,
    paddingLeft: 16,
    fontSize: 12,
    lineHeight: 1.55,
    color: "var(--mp-ink-soft)",
    display: "grid",
    gap: 4,
  };

  return (
    <div className="social-mp ai-scrapper-page">
      <div className="ai-sc-head">
        <div className="ai-sc-title">
          <span className="ai-sc-badge">
            <Icon name="sparkle" size={18} />
          </span>
          <div>
            <h1>CSR Finder</h1>
            <p>
              CSR-eligible &amp; soon-eligible companies from Screener + Tickertape — scraped privately for your login,
              auto emails/mobiles, folders.
            </p>
          </div>
        </div>
        <div ref={infoRef} style={{ position: "relative", display: "flex", alignItems: "center", gap: 8 }}>
          <div className="ai-sc-model is-ready">
            <span className="ai-sc-dot" /> Screener + Tickertape · Section 135
          </div>
          <button
            type="button"
            className="mp-btn mp-btn-ghost"
            style={{ width: 32, height: 32, padding: 0, borderRadius: "50%" }}
            onClick={() => setInfoOpen((v) => !v)}
            aria-label="CSR eligibility info"
            aria-expanded={infoOpen}
            title="CSR eligibility criteria"
          >
            <Icon name="info" size={15} />
          </button>
          {infoOpen && (
            <div
              style={{
                position: "absolute",
                top: "calc(100% + 10px)",
                right: 0,
                width: 380,
                maxWidth: "88vw",
                background: "var(--mp-card)",
                border: "1px solid var(--mp-line)",
                borderRadius: 18,
                boxShadow: "0 18px 45px rgba(15, 23, 42, 0.18)",
                zIndex: 60,
                overflow: "hidden",
                textAlign: "left",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "14px 16px",
                  background: "linear-gradient(135deg, #eef5e8, #e8f0fb)",
                  borderBottom: "1px solid var(--mp-line)",
                }}
              >
                <span className="mp-card-icon" style={{ width: 32, height: 32 }}>
                  <Icon name="info" size={16} />
                </span>
                <div>
                  <strong style={{ display: "block", fontSize: 13.5, color: "var(--mp-ink)" }}>
                    CSR eligibility &amp; scan info
                  </strong>
                  <span style={{ fontSize: 11, color: "var(--mp-ink-soft)", fontFamily: "var(--mp-mono)" }}>
                    Section 135 · Screener + Tickertape
                  </span>
                </div>
              </div>
              <div
                style={{
                  padding: "14px 16px",
                  display: "grid",
                  gap: 13,
                  maxHeight: "min(62vh, 440px)",
                  overflowY: "auto",
                }}
              >
                <section>
                  <div style={infoSectionTitle}>Eligible now</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    <span className="mp-pill is-green">
                      Turnover ≥ ₹{thresholds.turnoverCr?.toLocaleString("en-IN")} Cr
                    </span>
                    <span className="mp-pill is-green">Net Profit ≥ ₹{thresholds.netProfitCr} Cr</span>
                    <span className="mp-pill is-green">Net Worth ≥ ₹{thresholds.netWorthCr} Cr</span>
                  </div>
                  <p style={{ ...infoText, marginTop: 4 }}>Any one criterion, using latest available annual figures.</p>
                </section>

                <section>
                  <div style={infoSectionTitle}>Soon eligible</div>
                  <p style={infoText}>
                    Not eligible yet, but within 50% of a threshold (Turnover ₹
                    {(Number(thresholds.turnoverCr) / 2).toLocaleString("en-IN")} Cr / Net Profit ₹
                    {Number(thresholds.netProfitCr) / 2} Cr / Net Worth ₹
                    {(Number(thresholds.netWorthCr) / 2).toLocaleString("en-IN")} Cr) or positive recent growth projects
                    crossing a threshold within 3 years.
                  </p>
                </section>

                <section>
                  <div style={infoSectionTitle}>Data sources</div>
                  <p style={infoText}>
                    One combined scan merges <strong>Screener.in</strong> pages and the <strong>Tickertape</strong> listed-company
                    universe (top market-cap first, bulk 100 per request), deduplicated by symbol / company name. Each
                    run checks up to the batch size from each source. Source links on every card open the original page.
                  </p>
                </section>

                <section>
                  <div style={infoSectionTitle}>Scan pace &amp; blocking</div>
                  <ul style={infoList}>
                    <li>
                      Screener: one company every ~4–6 seconds (~7,700 companies ≈ 11 hours) — run in batches (e.g.
                      200–500) or overnight. Tickertape: bulk pages with a ~2–3s gap.
                    </li>
                    <li>Each run skips companies checked in the last 7 days and continues from the next ones.</li>
                    <li>If either source blocks (403/429), the scan stops and progress is saved — resume later.</li>
                  </ul>
                </section>

                <section>
                  <div style={infoSectionTitle}>Automatic emails &amp; mobiles</div>
                  <p style={infoText}>
                    When the scan finishes, emails and mobile numbers are found automatically for newly eligible /
                    soon-eligible companies — no separate email button. Pick a folder first, then all eligible /
                    soon-eligible companies auto-save into it (one deduped lead per company, like AI Scrapper) for Bulk
                    Email and Bulk WhatsApp. Everything you scrape is private to your login — other users never see
                    your list, and saved companies stay visible here with a Saved badge.
                  </p>
                </section>

                <div
                  style={{
                    borderTop: "1px solid var(--mp-line)",
                    paddingTop: 10,
                    fontSize: 11.5,
                    color: "var(--mp-ink-soft)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <span>Last updated: {summary.last_fetched ? shortDate(summary.last_fetched) : "Not yet"}</span>
                  <button type="button" className="mp-mini-btn" onClick={() => setInfoOpen(false)}>
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="mp-banner is-error" role="alert">
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="mp-banner is-notice" role="status">
          <span>{notice}</span>
        </div>
      )}

      <div className="mp-kpi-bar ai-sc-kpi-bar">
        <div className="ai-sc-kpi-bar-right">
          <span className="mp-kpi-bar-label">Your scraped counts</span>
          <span className="mp-kpi-period" role="group" aria-label="Summary period">
            <button
              type="button"
              className={kpiPeriod === "today" ? "is-active" : ""}
              onClick={() => setKpiPeriod("today")}
            >
              Today
            </button>
            <button
              type="button"
              className={kpiPeriod === "all" ? "is-active" : ""}
              onClick={() => setKpiPeriod("all")}
            >
              All
            </button>
          </span>
        </div>
      </div>
      <section className="mp-kpis" aria-label="CSR Finder summary">
        {statCards.map((s) => (
          <article key={s.id} className="mp-kpi">
            <div className="mp-kpi-top">
              <span>{s.label}</span>
              <Icon name={s.icon} size={16} />
            </div>
            <div className="mp-kpi-value">
              <strong>{Number(s.value).toLocaleString("en-IN")}</strong>
              <span className="mp-pill is-green">{s.pill}</span>
            </div>
            <p title={s.hint}>{s.hint}</p>
          </article>
        ))}
      </section>
      {/* Scan form */}
      <section className="mp-card ai-sc-form-card" aria-label="CSR Finder scan">
        <div className="mp-card-head">
          <span className="mp-card-icon">
            <Icon name="search" size={18} />
          </span>
          <div>
            <h2>Run CSR scan</h2>
            <p>Scans Screener.in pages and Tickertape listed companies for Section 135 CSR eligibility.</p>
          </div>
        </div>

        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label className="mp-field" style={{ flex: "0 1 230px", minWidth: 190 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--mp-ink-soft)" }}>
              Companies to check per source <span style={{ fontWeight: 500, opacity: 0.75 }}>(0 = all)</span>
            </span>
            <input
              className="mp-input"
              type="number"
              min={0}
              max={20000}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              style={{ fontWeight: 700, fontSize: 14 }}
            />
          </label>

          <button
            type="button"
            role="switch"
            aria-checked={rescanAll}
            onClick={() => setRescanAll((v) => !v)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 10,
              height: 36,
              padding: "0 14px 0 10px",
              borderRadius: 999,
              border: `1px solid ${rescanAll ? "var(--mp-primary)" : "var(--mp-line)"}`,
              background: rescanAll ? "var(--mp-variant)" : "var(--mp-container-low)",
              color: rescanAll ? "var(--mp-primary)" : "var(--mp-ink-soft)",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              transition: "background 140ms ease, border-color 140ms ease, color 140ms ease",
              whiteSpace: "nowrap",
            }}
          >
            <span
              aria-hidden="true"
              style={{
                position: "relative",
                width: 34,
                height: 20,
                borderRadius: 999,
                background: rescanAll ? "var(--mp-primary)" : "#c7d0c1",
                transition: "background 140ms ease",
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  position: "absolute",
                  top: 2,
                  left: rescanAll ? 16 : 2,
                  width: 16,
                  height: 16,
                  borderRadius: "50%",
                  background: "#ffffff",
                  boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
                  transition: "left 140ms ease",
                }}
              />
            </span>
            Re-check companies already scanned
          </button>

          <label className="mp-field" style={{ flex: "1 1 260px", minWidth: 220 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--mp-ink-soft)" }}>
              Save companies in folder *
            </span>
            <select
              className="mp-input mp-select"
              value={folderId}
              onChange={(e) => {
                setFolderId(e.target.value);
                if (e.target.value !== "__new__") setNewFolderName("");
              }}
              aria-label="Destination folder for CSR companies"
            >
              <option value="">Select folder…</option>
              {folders.map((f) => {
                const count = Number(f.leadCount) || 0;
                return (
                  <option key={f.id} value={String(f.id)}>
                    {f.name}
                    {f.ownerName ? ` — ${f.ownerName}` : ""} ({count} lead{count === 1 ? "" : "s"})
                  </option>
                );
              })}
              <option value="__new__">＋ New folder…</option>
            </select>
          </label>
          {folderId === "__new__" && (
            <>
              <label className="mp-field" style={{ flex: "1 1 200px", minWidth: 180 }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--mp-ink-soft)" }}>New folder name</span>
                <input
                  className="mp-input"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="e.g. CSR eligible companies"
                />
              </label>
              <button
                type="button"
                className="mp-btn mp-btn-ghost"
                onClick={createFolderOnly}
                disabled={savingFolder || !newFolderName.trim()}
                title="Create the folder first, then scanning unlocks"
              >
                + Create folder
              </button>
            </>
          )}
          <button
            type="button"
            className="mp-mini-btn"
            onClick={() => loadFolders()}
            title="Refresh folders"
            aria-label="Refresh folders"
          >
            ↻
          </button>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="mp-btn mp-btn-primary mp-btn-lg"
            onClick={startScan}
            disabled={running || !hasSelectedFolder}
            title={hasSelectedFolder ? "Start scanning your private list" : "Select a folder first to enable scanning"}
          >
            {running ? "Screener scan running..." : "Sync eligible companies"}
          </button>
          {!hasSelectedFolder && !running && (
            <span style={{ fontSize: 11.5, color: "var(--mp-ink-soft)" }}>
              Select a folder above first — companies will go into that folder.
            </span>
          )}
          {running && (
            <button type="button" className="mp-btn mp-btn-ghost" onClick={stopScan}>
              Stop
            </button>
          )}
          <button type="button" className="mp-btn mp-btn-ghost" onClick={load} disabled={running || loading}>
            {loading ? "Loading..." : "Reload"}
          </button>
          {(job.log?.length > 0 || emailJob.log?.length > 0) && (
            <button type="button" className="mp-btn mp-btn-ghost" onClick={() => setShowLog((v) => !v)}>
              {showLog ? "Hide log" : "Show log"}
            </button>
          )}

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginLeft: "auto" }}>
            {[
              {
                key: "scan",
                label: "Scan",
                status: job.status || "idle",
                detail:
                  running && job.total
                    ? `${job.processed || 0}/${job.total}`
                    : job.eligible
                      ? `${job.eligible} eligible · ${job.near || 0} soon`
                      : "",
              },
              {
                key: "email",
                label: "Email lookup",
                status: emailJob.status || "idle",
                detail: emailRunning && emailJob.total
                  ? `${emailJob.processed || 0}/${emailJob.total}`
                  : emailJob.found != null && emailJob.status !== "idle"
                    ? `${emailJob.found} found`
                    : "",
              },
            ].map((item) => {
              const dot =
                item.status === "running"
                  ? "#c58b12"
                  : item.status === "done"
                    ? "#2f8f4e"
                    : item.status === "failed"
                      ? "#dc2626"
                      : "#9aa39a";
              return (
                <span
                  key={item.key}
                  className="mp-pill"
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", fontSize: 11 }}
                >
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      background: dot,
                      ...(item.status === "running"
                        ? { boxShadow: "0 0 0 3px rgba(197,139,18,0.18)" }
                        : {}),
                    }}
                  />
                  <span>
                    {item.label}: <strong style={{ color: "var(--mp-ink)" }}>{item.status}</strong>
                    {item.detail ? ` · ${item.detail}` : ""}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
        {job.error && <div className="mp-banner is-error"><span>{job.error}</span></div>}
        {emailJob.error && <div className="mp-banner is-error"><span>{emailJob.error}</span></div>}
        {showLog && (
          <pre
            ref={logRef}
            style={{
              margin: 0,
              maxHeight: 230,
              overflow: "auto",
              background: "#14201a",
              color: "#dbe6df",
              padding: 12,
              borderRadius: 12,
              fontSize: 11,
              lineHeight: 1.55,
              whiteSpace: "pre-wrap",
            }}
          >
            {[
              ...(job.log || []),
              ...((emailJob.log || []).length ? ["", "--- Automatic email lookup ---", ...emailJob.log] : []),
            ].join("\n")}
          </pre>
        )}
      </section>

      {/* Eligible companies */}
      <section className="mp-card ai-sc-results-card" aria-label="Eligible companies">
        <div className="mp-card-head">
          <span className="mp-card-icon">
            <Icon name="list" size={18} />
          </span>
          <div>
            <h2>Eligible companies</h2>
            <p>
              Only companies you scraped are shown here (saved and unsaved). Pick the destination folder in Run CSR
              scan above — every scan auto-saves results into it (deduped, one lead per company), including today&apos;s
              saved leads.
            </p>
          </div>
        </div>

        {/* Destination chosen in Run CSR scan above — every scan auto-saves into it */}
        <div
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            alignItems: "center",
            padding: "10px 12px",
            border: "1px solid var(--mp-line)",
            borderRadius: 14,
            background: "var(--mp-container-low)",
          }}
        >
          <span style={{ fontSize: 12, color: "var(--mp-ink-soft)" }}>
            Destination folder:{" "}
            <strong style={{ color: "var(--mp-ink)" }}>
              {hasSelectedFolder ? selectedFolder.name : "not selected — choose it in Run CSR scan above"}
            </strong>
          </span>
          <span className={`mp-pill ${hasSelectedFolder ? "is-green" : ""}`}>
            Auto-save {hasSelectedFolder ? "ON" : "OFF"}
          </span>
          <span style={{ fontSize: 11.5, color: "var(--mp-ink-soft)" }}>
            After every scan, eligible &amp; soon-eligible companies are saved here automatically — one deduped lead
            per company, duplicates skipped (like AI Scrapper).
          </span>
        </div>
        <p className="mp-hint" style={{ margin: 0 }}>
          Find saved leads in Bulk Email → Saved Leads or Bulk WhatsApp → Saved Leads.
        </p>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={`mp-btn ${tab === "eligible" ? "mp-btn-primary" : "mp-btn-ghost"}`}
            onClick={() => switchTab("eligible")}
          >
            Eligible now ({data.companies.length})
          </button>
          <button
            type="button"
            className={`mp-btn ${tab === "near" ? "mp-btn-primary" : "mp-btn-ghost"}`}
            onClick={() => switchTab("near")}
          >
            Soon eligible ({data.nearCompanies.length})
          </button>
          <input
            className="mp-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name / symbol / reason..."
            style={{ flex: "1 1 200px", maxWidth: 320 }}
          />
          {query && (
            <button type="button" className="mp-mini-btn" onClick={() => setQuery("")}>
              Clear
            </button>
          )}
        </div>

        {loading && sourceList.length === 0 && <div className="mp-empty-note">Loading Screener companies...</div>}
        {!loading && sourceList.length === 0 && (
          <div className="mp-empty-note">
            {tab === "eligible"
              ? "You have no eligible companies scraped yet. Click Sync eligible companies above to scan your own list."
              : "You have no soon-eligible companies scraped yet. Run the scan to find companies close to CSR thresholds."}
          </div>
        )}

        {sourceList.length > 0 && (
          <>
            <div style={{ fontSize: 11.5, color: "var(--mp-ink-soft)" }}>
              Showing {shown.length} of {filtered.length}
              {filtered.length > 300 ? " (refine filter to see more)" : ""} · scroll inside the list
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                maxHeight: "min(56vh, 540px)",
                overflowY: "auto",
                paddingRight: 6,
              }}
            >
              {shown.map((c) => {
                const basisList = tab === "near" ? c.near_eligibility_basis : c.eligibility_basis;
                return (
                  <div
                    key={c.id}
                    style={{
                      border: "1px solid var(--mp-line)",
                      borderRadius: 14,
                      padding: 12,
                      background: "var(--mp-container-low)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                        flexWrap: "wrap",
                        alignItems: "center",
                      }}
                    >
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 13.5, color: "var(--mp-ink)" }}>{c.company_name}</strong>
                        {c.folder_id && <span className="mp-pill is-green">Saved</span>}
                        {c.symbol && <span className="mp-pill">{c.symbol}</span>}
                        {c.financial_year && <span className="mp-pill is-blue">{c.financial_year}</span>}
                        {tab === "near" && c.years_to_eligibility != null && (
                          <span className="mp-pill is-amber">
                            ~{c.years_to_eligibility} yr{Number(c.years_to_eligibility) > 1 ? "s" : ""} to eligibility
                          </span>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {c.screener_url && !/tickertape\./i.test(c.screener_url) && (
                          <a
                            className="mp-mini-btn"
                            href={c.screener_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ textDecoration: "none" }}
                          >
                            Open on Screener
                          </a>
                        )}
                        {(c.tickertape_url || /tickertape\./i.test(c.screener_url || "")) && (
                          <a
                            className="mp-mini-btn"
                            href={c.tickertape_url || c.screener_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ textDecoration: "none" }}
                          >
                            Open on Tickertape
                          </a>
                        )}
                      </div>
                    </div>

                    <div style={{ fontSize: 12, color: "var(--mp-ink-soft)", marginTop: 6, display: "flex", gap: 14, flexWrap: "wrap" }}>
                      <span>Turnover: <strong style={{ color: "var(--mp-ink)" }}>{formatCr(c.turnover_cr)}</strong></span>
                      <span>Net Profit: <strong style={{ color: "var(--mp-ink)" }}>{formatCr(c.net_profit_cr)}</strong></span>
                      <span>Net Worth: <strong style={{ color: "var(--mp-ink)" }}>{formatCr(c.net_worth_cr)}</strong></span>
                    </div>

                    <div style={{ fontSize: 12, marginTop: 5, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <strong style={{ color: "var(--mp-ink)" }}>Email:</strong>
                      {c.company_emails?.length ? (
                        c.company_emails.map((em) => (
                          <a key={em} href={`mailto:${em}`} style={{ marginRight: 6 }}>
                            {em}
                          </a>
                        ))
                      ) : (
                        <span style={{ color: "var(--mp-ink-soft)" }}>
                          {c.email_checked_at ? "No public email found" : "Not searched yet"}
                        </span>
                      )}
                      {c.website && (
                        <a href={c.website} target="_blank" rel="noreferrer" style={{ fontSize: 11.5 }}>
                          Website
                        </a>
                      )}
                    </div>

                    {c.phones?.length > 0 && (
                      <div style={{ fontSize: 12, marginTop: 3, color: "var(--mp-ink-soft)" }}>
                        <strong style={{ color: "var(--mp-ink)" }}>Phone:</strong>{" "}
                        {c.phones.map((p) => formatPhone(p)).join(", ")}
                      </div>
                    )}

                    <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 5 }}>
                      {(basisList || []).map((b) => (
                        <span key={b} className={`mp-pill ${tab === "near" ? "is-amber" : "is-green"}`}>
                          {b}
                        </span>
                      ))}
                    </div>
                    {tab === "near" && (
                      <div style={{ fontSize: 11, color: "var(--mp-ink-soft)", marginTop: 4 }}>
                        Not eligible yet — projected to become CSR-eligible soon based on latest Screener figures and
                        recent growth.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

    </div>
  );
}
