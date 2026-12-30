import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getMyDonors, getQueueCurrent, getMyStations, getDonorDetail, addDonorLog, markDonorSeen, uploadPaymentScreenshot, getDonorDonations, searchDonorsByMobile, updateDonorType, getMyDisposedLeads, getScheduled, getCallbacks, getPromises, getOverdue, getMyLeadLoans, getMyLeadLoanItems, getDataVisibility } from '../api/donors';
import { api, isImpersonating, getUser } from '../../../api/auth';
import { toast } from '../../../components/Toast';
import { openLeadWhatsApp } from '../utils/leadWhatsApp';
import { Dropdown } from '../../../components/ui';
import { SkeletonLeadCards } from '../../../components/Skeleton';
import { useRealtime } from '../../../hooks/useRealtime';
import { DatePicker } from '../components/ui';
import { TimePicker } from '../components/TimePicker';
import { DispositionDropdown } from '../components/DispositionDropdown';
import { useCall } from '../CallContext';
import { extractTransactionData } from '../utils/ocr';
import usePasteImage from '../../../utils/usePasteImage';
import { API_BASE } from '../../../lib/apiBase';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { CONNECTED_QUICK, NOT_CONNECTED_QUICK, OTHERS_ID, isConnected, findDisp, STATUS_PILL_MAP, SCHEDULE_DATE_TYPES, SCHEDULE_TIME_TYPES } from '../dispositions';
import { istDateString, istDateTimeToIso } from '../utils/time';
import { parseLeadNotes } from '../../../utils/leadNotes';

function callFmt(seconds) {
  if (seconds == null) return '00:00'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatWaPhone(p) {
  const s = String(p || '')
  return s.length === 12 && s.startsWith('91') ? `+${s}` : s
}

const PROJECTS = [
  'Mission Annapurna', 'Mission Vidhya', 'Mission Aurat', 'Mission Bezubaan',
  'Mission Atmanirbhar', 'Mission Arogya', 'Sevak Seva Kendra', 'Mission Eco-Warriors',
];
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

// A save button stuck on "Loading..." for the shared api() default 120s is
// unusable in the field. 20s is generous for a screenshot upload on a slow
// link and short enough that the panel recovers on its own.
const SAVE_TIMEOUT_MS = 20000;

const DISP_TO_STATUS = { office_visit_scheduled: 'scheduled', program_visit_scheduled: 'scheduled' };

const isCollectionLog = (log) =>
  log.action === 'donation' ||
  log.disposition_detail === 'done' ||
  (log.disposition_detail === 'lead_done' && log.accounts_status === 'verified');

// Includes the grouped picker IDs — without them a recycled lead sorts as
// fresh (tier 0/1) ahead of genuinely unused pending leads. Mirrors backend.
const RETRYABLE_NOT_CONNECTED = new Set([
  'ringing', 'unreachable', 'busy', 'out_of_coverage', 'voicemail', 'call_waiting', 'switched_off',
  'ringing_voicemail', 'busy_call_waiting', 'ooc_unreachable_network',
]);
// Statuses the QUEUE treats as not-workable-anymore. This is deliberately NOT
// applied to the My Leads list: the list shows every allotted donor, narrowed only
// by the "Hidden: N" toggle, so a FRO's allotment and their visible list always
// reconcile and nothing silently vanishes (it previously removed 6+ leads on top
// of the backend's own filtering).
//
// It is still used by applyDonorPatch, which is what advances the #1 -> #2
// cursor: a lead that was just dispositioned must leave the queue immediately or
// the next donor served is the one that was just worked.
const HIDDEN_STATUSES = new Set([
  'lead_done', 'donation_collected', 'done', 'visit_donate',
  'will_donate_online', 'promise_to_pay', 'payment_pending', 'already_donated',
  'scheduled', 'callback', 'follow_up', 'office_visit_scheduled', 'program_visit_scheduled',
  'wrong_number', 'invalid_number', 'invalid', 'rejected',
  'temporary_network_issue', 'incoming_out',
  'not_interested', 'not_interested_now', 'dnd', 'wrong_person', 'not_possible', 'language_barrier',
  'call_disconnected',
  'others',
]);
// My Leads = pending + retryable not-connected work. A lead with any other
// status has already been dispositioned this month and belongs in History /
// Callbacks / Follow-ups / Overdue — the backend returns the same set, and
// this filter is the client-side guarantee (realtime patches / list merges can
// never re-introduce a worked lead). The monthly rollover resets every worked
// status back to 'pending', so a lead disposed last month re-enters here.

// Why a donor is held back, as flagged by the backend (is_suppressed /
// suppress_reason). Used for the per-row badge so "why can't I work this lead?"
// is always answerable on screen.
const SUPPRESS_REASON_LABELS = {
  dnd: 'DND — do not contact',
  donated_this_month: 'Donated this month',
  disposed_today: 'Already dispositioned today',
  hard_terminal: 'Closed — do not rework',
  money_done: 'Donation completed',
  scheduled: 'Scheduled / callback',
  terminal_forever: 'Closed — do not rework',
  not_connected_forever: 'Closed — do not rework',
};
// DONOR_STATUS_GROUPS / DONOR_STATUS_GROUP_LABELS (the "All statuses" dropdown that
// grouped pending / retryable / scheduled / donated / rejected) were removed
// alongside the "Donated: hidden" toggle: both hid allotted work behind controls
// that were easy to leave enabled. The per-row SUPPRESS_REASON_LABELS badge still
// explains any individual lead, so nothing is opaque without them.

// Queue-only filter: drops donors the backend already considers worked/done so
// the auto-advance cursor never re-serves them. The My Leads LIST shows only
// 'pending' leads (see filterAndSortDonors), so the queue and the list agree.
function filterDonors(list) {
  return list.filter(d => !HIDDEN_STATUSES.has(d.status));
}

// Bucket scope for the Follow Ups / Overdue / History views. Those endpoints
// return the worker's whole share across New, Old and High Tier; when the FRO is
// sitting on the High Tier bucket we narrow them to the batch that was
// distributed in, so the lists and their count badges match the tab. New/Old
// keep the full (unscoped) list — an Old follow-up must not vanish just because
// the FRO happens to be looking at New.
function inActiveBucket(row, dataTab) {
  return dataTab !== 'high_tier' || row?.batch_type === 'high_tier';
}

// A station's prefix tells which allotment it belongs to: AFD/BFD/MFD are the
// New-data stations, AOD/BOD/MOD the Old-data ones. This is the fallback for rows
// whose legacy `batch_type` is NULL. `is_new` alone put a legacy AFD-8 donor in
// the Old tab, because `is_new` describes the DONOR, not the batch.
const isNewDataStation = station => /[A-Z]FD-\d+/i.test(String(station || ''));
const isOldDataStation = station => /[A-Z]OD-\d+/i.test(String(station || ''));

// New/Old bucket of a History row. `batch_type` wins when present; a legacy NULL
// follows the station prefix, then is_new as the last resort.
function inDataBucket(row, dataTab) {
  if (dataTab === 'old') {
    // Old stations carry high-tier batches (AOD-*/BOD-*); the Old tab is their
    // natural fallback home since the High Tier tab is no longer shown.
    return row?.batch_type === 'old_data'
      || row?.batch_type === 'high_tier'
      || (row?.batch_type == null
        && (isOldDataStation(row?.station)
          || (!isNewDataStation(row?.station) && (row?.is_new === false || row?.is_new == null))));
  }
  if (dataTab === 'new') {
    return row?.batch_type === 'new_data'
      || (row?.batch_type == null
        && (isNewDataStation(row?.station)
          || (!isOldDataStation(row?.station) && row?.is_new !== false)));
  }
  return true;
}

function dedupeDonors(list) {
  const seen = new Set();
  const out = [];
  for (const d of list || []) {
    const key = `${d.id ?? d.donor_id}|${d.ngo_id ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

function isPendingStatus(d) {
  // NULL/empty status = never-worked assignment; treated as pending.
  // Retryable not-connected leads (ringing/busy/…) stay workable: the backend
  // drops the ones dialled today and returns them the next day at the tail.
  return d.status === 'pending' || d.status == null || d.status === ''
    || RETRYABLE_NOT_CONNECTED.has(d.status);
}
// Sorts the fetched list, keeping ONLY 'pending' leads. My Leads is the FRO's
// queue of work still to do; anything already dispositioned this month lives in
// History / Callbacks / Follow-ups / Overdue and comes back here when the
// monthly rollover resets it to pending.
//
// `allStatuses` is the High Tier exception. That bucket holds an ALREADY-WORKED
// allotment the admin moved in, so the FRO must see every disposition that
// travelled with the batch (follow-up, callback, scheduled, connected, promise,
// refusal…) instead of only the pending queue. The backend does the same for
// `high_tier_only`: it returns the WHOLE batch — a completed donation (or a row
// the FRO dispositioned today) is kept and flagged is_suppressed rather than
// deleted, so "visible + hidden" still reconciles with the batch the admin
// distributed and nothing silently disappears from the tab.
function filterAndSortDonors(list, allStatuses = false) {
  const base = dedupeDonors(list);
  return (allStatuses ? base : base.filter(isPendingStatus)).sort((a, b) => {
      // Suppressed (DND / donated this month) always sorts last so the
      // workable stack stays on top even with "Show suppressed" on.
      const aHidden = a.is_suppressed ? 1 : 0;
      const bHidden = b.is_suppressed ? 1 : 0;
      if (aHidden !== bHidden) return aHidden - bHidden;
      // Pure "never-called / pending" leads go on top: everything the FRO has
      // already put a claim on (ringing, busy, scheduled, …) sits below.
      const aPending = a.status === 'pending' || a.status == null || a.status === '';
      const bPending = b.status === 'pending' || b.status == null || b.status === '';
      if (aPending !== bPending) return aPending ? -1 : 1;
      // Oldest called first, most recently called after.
      const ca = a.last_contacted_at ? new Date(a.last_contacted_at).getTime() : null;
      const cb = b.last_contacted_at ? new Date(b.last_contacted_at).getTime() : null;
      if (ca === null && cb !== null) return 1;
      if (ca !== null && cb === null) return -1;
      if (ca !== null && cb !== null && ca !== cb) return ca - cb;
      const ta = a.assigned_at ? new Date(a.assigned_at).getTime() : 0;
      const tb = b.assigned_at ? new Date(b.assigned_at).getTime() : 0;
      return ta - tb;
    });
}

function normalizeDonorResponse(r) {
  if (Array.isArray(r)) return { donors: r, total: r.length };
  return { donors: r?.donors || [], total: r?.total ?? (r?.donors?.length || 0) };
}

function findNextDonorIndex(donors, currentId) {
  const idx = donors.findIndex(d => d.id === currentId);
  if (idx >= 0) {
    for (let i = idx + 1; i < donors.length; i++) {
      if (donors[i].id !== currentId) return i;
    }
  }
  // Strictly forward: never wrap last → first. If nothing after the current
  // donor, the queue is complete for now (the backend is authoritative).
  return -1;
}

function applyDonorPatch(list, donorId, ngoId, patch) {
  // Preserve the current queue order while applying the patch — only filter out
  // hidden/done donors, do NOT re-sort. Re-sorting here would move a just-fired
  // disposition (e.g. ringing -> retryable tail) to the end of the list, making
  // the next-lead cursor jump to a random "#N" instead of advancing #1 -> #2 -> #3.
  return filterDonors(list.map(d =>
    d.id === donorId && d.ngo_id === ngoId ? { ...d, ...patch } : d
  ));
}

function DonationDoneStamp({ donor }) {
  const monthLabel = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });
  const type = donor.donor_type;
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '0 8px' }}>
      <div style={{ width: '100%', maxWidth: 380 }}>
        <div style={{
          transform: 'rotate(-4deg)',
          background: 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)',
          color: '#fff',
          border: '3px dashed #bbf7d0',
          borderRadius: 10,
          padding: '24px 22px',
          boxShadow: '0 12px 32px rgba(22,163,74,.28)',
        }}>
          <div style={{ width: 68, height: 68, borderRadius: '50%', background: 'rgba(255,255,255,.18)', border: '2px solid rgba(255,255,255,.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: 42, color: '#fff', fontWeight: 700 }}>check</span>
          </div>
          <div style={{ fontSize: type === 'one_time' ? 20 : 18, fontWeight: 900, letterSpacing: 1.2 }}>
            {type === 'quarterly'
              ? 'DONATION FOR THIS QUARTER DONE'
              : type === 'half_yearly'
              ? 'DONATION FOR THIS HALF-YEAR DONE'
              : type === 'yearly'
              ? 'DONATION FOR THIS YEAR DONE'
              : type === 'one_time'
              ? 'ONE TIME DONATION DONE'
              : 'DONATION FOR THIS MONTH DONE'}
          </div>
          <div style={{ marginTop: 12 }}>
            <span style={{ display: 'inline-block', border: '2px solid #fff', borderRadius: 999, padding: '3px 16px', fontSize: 10, fontWeight: 800, letterSpacing: .8 }}>
              {donor.has_verified_donation_current_month ? '✓  VERIFIED' : '�  PENDING VERIFICATION'}
            </span>
          </div>
        </div>
        <div style={{ marginTop: 22, fontSize: 11, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
          {type === 'quarterly' ? (
            <>This donor already donated for this quarter. Press <strong>NEXT</strong> to continue to the next donor.</>
          ) : type === 'half_yearly' ? (
            <>This donor already donated for this half-year. Press <strong>NEXT</strong> to continue to the next donor.</>
          ) : type === 'yearly' ? (
            <>This donor already donated for this year. Press <strong>NEXT</strong> to continue to the next donor.</>
          ) : type === 'one_time' ? (
            <>This donor has already donated. Press <strong>NEXT</strong> to continue to the next donor.</>
          ) : (
            <>This donor already donated for {monthLabel}. Press <strong>NEXT</strong> to continue to the next donor.</>
          )}
        </div>
      </div>
    </div>
  );
}
function useTomorrowStr() {
  const t = new Date();
  t.setDate(t.getDate() + 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

const initials = (name) => (name || '').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();

// Display names in title case: "prabhav shroff" -> "Prabhav Shroff". Bank/upload
// data often arrives all-lowercase or all-caps, so normalise at render time and
// leave the stored value untouched.
const titleCaseName = (name) => String(name || '')
  .toLowerCase()
  .replace(/(^|[\s'.-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());

// Lead Queues (WhatsApp / Meta / Email / Google) have their own card list and do
// not go through the donor queue search. Match the search box the same way the
// placeholder promises: a bare number hits the mobile digits, anything else hits
// the name (plus campaign/NGO/station so a search by campaign still works).
const waLeadMatchesSearch = (lead, rawTerm) => {
  const term = String(rawTerm || '').trim().toLowerCase();
  if (!term) return true;
  const digits = term.replace(/\D/g, '');
  const phoneDigits = String(lead?.phone || '').replace(/\D/g, '');
  if (digits && phoneDigits.includes(digits)) return true;
  if (digits && /^\d+$/.test(term)) return false;
  const hay = [lead?.name, lead?.phone, lead?.campaign, lead?.ngo_name, lead?.station]
    .map((v) => String(v || '').toLowerCase())
    .join(' ');
  return hay.includes(term);
};

// How many leads the MY LEADS list renders at a time. The allotment can be
// thousands of rows; rendering them all at once makes the list janky on low-end
// phones and wastes paint on rows nobody scrolls to. The window grows by this
// many each time the FRO nears the bottom.
const LEADS_PAGE_SIZE = 10;

// Client-side search memo. Mirrors the server cache so a term the FRO already
// searched this session (a backspace, a re-typed prefix, switching back to a
// station) renders instantly instead of re-querying. Short-lived on purpose —
// a lead's disposition changes what a search should return.
const SEARCH_CACHE_TTL_MS = 30 * 1000;
const SEARCH_CACHE_MAX = 50;
// Must sit above a normal inter-keystroke gap (~150-300ms) so that typing a
// number keeps resetting the timer and produces ONE request when typing stops,
// rather than one per character.
const SEARCH_DEBOUNCE_MS = 600;
const SEARCH_MIN_CHARS = 2;
const SEARCH_MIN_DIGITS = 3;

const DISPOSITION_TONE = {
  green: ['done', 'lead_done', 'donation_collected', 'visit_donate'],
  red: ['not_interested', 'not_interested_now', 'rejected', 'wrong_number', 'invalid_number', 'dnd', 'payment_rejected'],
  amber: ['scheduled', 'callback', 'call_back', 'follow_up', 'promise_to_pay', 'will_donate_online', 'payment_pending', 'csr_inquiry'],
  grey: ['busy', 'ringing', 'unreachable', 'switched_off', 'out_of_coverage', 'call_waiting', 'wrong_person', 'language_barrier', 'already_donated'],
};

// The card badge shows the lead's last disposition (what the FRO actually did),
// not just "Assigned". A lead with no disposition yet stays Pending/New.
const dispositionPill = (value, fallback) => {
  const v = String(value || '').toLowerCase();
  if (!v) return fallback;
  const label = v.replace(/_/g, ' ');
  if (DISPOSITION_TONE.green.includes(v)) return { label, color: '#16a34a', background: '#dcfce7' };
  if (DISPOSITION_TONE.red.includes(v)) return { label, color: '#dc2626', background: '#fee2e2' };
  if (DISPOSITION_TONE.amber.includes(v)) return { label, color: '#b45309', background: '#fef3c7' };
  if (DISPOSITION_TONE.grey.includes(v)) return { label, color: '#475569', background: '#f1f5f9' };
  return { label, color: '#1d4ed8', background: '#e7efff' };
};

export default function MyDonors({ embedded = false, portalEl = null, onDetailStateChange, unclaimedOnly = false, onToggleUnclaimed }) {
  const isMobile = useIsMobile()
  const isCompact = useIsMobile(480)
  const navigate = useNavigate()

  const [donors, setDonors] = useState([]);
  const [total, setTotal] = useState(0);
  // Full allotment for the current tab (pending + worked + held back), as
  // reported by the backend's counts.allotted. Distinct from `total`, which is
  // only the pending leads that appear in My Leads. Surfaced in the footer so
  // an FRO can reconcile "X of Y pending" against the station's donor count
  // instead of wondering where the rest went.
  const [allottedTotal, setAllottedTotal] = useState(0);
  // History reads live + archived logs so a previous-month Promise to Pay /
  // Follow Up can still be shown. The month boundary itself is enforced on the
  // server: the current month is shown in full, older months only the promise /
  // follow-up family (callback, DND and everything else reset).
  const [dataTab, setDataTab] = useState('old');
  // Monthly Allocation queue shown as a separate filter inside My Leads.
  const [monthlyView, setMonthlyView] = useState(false);
  const [monthlyRows, setMonthlyRows] = useState([]);
  const [isTempStationView, setIsTempStationView] = useState(false);
  // High Tier tab is shown only to FROs who actually hold high-tier allotment.
  // Kept sticky per session (only ever turns on) so the tab cannot flicker away
  // while the FRO is working inside it.
  const [hasHighTier, setHasHighTier] = useState(false);
  // The admin's "Hide Old Donors" switch. When it is on, the old stations'
  // leads are gone from this list on purpose - the banner below explains that
  // to the FRO instead of leaving them with a mysteriously empty queue.
  const [oldDonorsHidden, setOldDonorsHidden] = useState(false);
  // High Tier batch accounting from the backend (counts.high_tier): raw rows the
  // admin distributed vs the unique (donor, ngo) rows this list can show, plus
  // how many are completed (behind "Hidden") or done today. Lets the footer
  // reconcile "visible + hidden" with the batch the admin sees.
  const [highTierStats, setHighTierStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [index, setIndex] = useState(0);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [leadAmount, setLeadAmount] = useState('');
  const [selected, setSelected] = useState(null);
  const [notes, setNotes] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [dateConfirmed, setDateConfirmed] = useState(false);
  const [callbackTime, setCallbackTime] = useState('');
  const [leadScreenshot, setLeadScreenshot] = useState(null);
  const [leadAddress, setLeadAddress] = useState('');
  const [leadPan, setLeadPan] = useState('');
  const [panError, setPanError] = useState('');
  const [leadDob, setLeadDob] = useState('');
  const [projectName, setProjectName] = useState('');
  const [leadRemark, setLeadRemark] = useState('');
  const [showRemark, setShowRemark] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [remarkError, setRemarkError] = useState(false);
  const [showAllRemarks, setShowAllRemarks] = useState(false);
  const [upiTransactionId, setUpiTransactionId] = useState('');
  const [transactionDatetime, setTransactionDatetime] = useState('');
  const [ocrFromName, setOcrFromName] = useState('');
  const [ocrLoading, setOcrLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const prevActionRef = useRef(null);
  const [showConfirmPrev, setShowConfirmPrev] = useState(false);
  const [showDonationModal, setShowDonationModal] = useState(false);
  const [donations, setDonations] = useState([]);
  const [donationFilter, setDonationFilter] = useState('all');
  const [donationLoading, setDonationLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [disposedResults, setDisposedResults] = useState([]);
  const [disposedSearchLoading, setDisposedSearchLoading] = useState(false);
  const [returnToDonor, setReturnToDonor] = useState(null);
  const [resumeTo, setResumeTo] = useState(null);
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [externalDonor, setExternalDonor] = useState(null);
  const backendSearchTimerRef = useRef(null);
  const searchCacheRef = useRef(new Map());
  const searchInflightRef = useRef(new Map());
  // Mirrors the term the FRO last typed, so a late-arriving response can tell
  // whether it is still wanted.
  const latestSearchRef = useRef('');
  const debounceReloadRef = useRef(null);
  const initialMountRef = useRef(true);
  const pendingSelectRef = useRef(null);
  const manualTabSwitchRef = useRef(false);
  // True while the current tab was chosen by the empty-tab probe (not by an
  // explicit FRO click). While true, saveProgress omits data_tab so an automatic
  // Old<->New shunt never gets persisted as the FRO's permanent tab, which could
  // otherwise pin them to the wrong tab next session (the "incognito shows data /
  // Old tab empty" confusion). Cleared on a manual tab switch.
  const autoChoseTabRef = useRef(false);
  const autoFallbackAttemptedRef = useRef(false);
  // Suppresses realtime-triggered reloads right after the FRO saves a
  // disposition. Logging a lead often causes the backend to INSERT/UPDATE a
  // fro_assignments row (findOrCreateAssignment), whose realtime event would
  // otherwise refetch + re-sort the list and snap the position indicator to a
  // "random" number. We let the local list update be authoritative for a short
  // window so the cursor advances sequentially (#1 -> #2 -> #3).
  const suppressRealtimeUntilRef = useRef(0);
  const [stations, setStations] = useState([]);
  const VIEW_STATE_KEY = 'mydonors_view_state';
  const savedView = (() => { try { return JSON.parse(localStorage.getItem(VIEW_STATE_KEY)); } catch { return null; } })();
  const [selectedStation, setSelectedStation] = useState(savedView?.selectedStation || 'all');
  const [selectedNgo, setSelectedNgo] = useState(savedView?.selectedNgo || null);
  const [donationStatusFilter, setDonationStatusFilter] = useState(savedView?.donationStatusFilter || 'all');
  const [donationCategoryFilter, setDonationCategoryFilter] = useState(savedView?.donationCategoryFilter || 'all');
  const [donationFrequencyFilter, setDonationFrequencyFilter] = useState(savedView?.donationFrequencyFilter || 'all');
  const filterRailRef = useRef(null);
  // MY LEADS list view: the currently opened lead (null = showing the list).
  const [activeDonor, setActiveDonor] = useState(null);
  // Deep link from the topbar bell: /fro/my-leads?alert=<assignmentId>.
  // Opens that exact lead once the queue has loaded, then clears the param so a
  // refresh does not reopen it.
  const [searchParams, setSearchParams] = useSearchParams();

  const [listView, setListView] = useState('leads'); // 'leads' | 'followups' | 'history'

  // Filter icon next to the search box: hides the New/Old/SS + NGO/station row
  // until the FRO asks for it, so the header stays one clean line.
  const [waLeads, setWaLeads] = useState([]);
  const [showWaLeads, setShowWaLeads] = useState(false);

  // PC mice have a vertical wheel only: over the filter rail, translate it to
  // horizontal scroll so the controls can be reached without a touchpad.
  useEffect(() => {
    const el = filterRailRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (el.scrollWidth <= el.clientWidth + 2) return;
      if (e.target?.closest?.('.dropdown-menu')) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const [waSource, setWaSource] = useState('whatsapp');

  // Deep link from the topbar bell: /fro/my-leads?alert=<assignmentId>.
  // Station leads (WhatsApp / Meta / Email) live in waLeads, not the normal
  // donor queue, so the station list is fetched directly — the current tab
  // filter must not hide the lead the FRO just clicked.
  const handledAlertRef = useRef(null);
  useEffect(() => {
    const alertAssignment = Number(searchParams.get('alert'));
    if (!alertAssignment) {
      handledAlertRef.current = null;
      return;
    }
    if (handledAlertRef.current === alertAssignment) return;
    handledAlertRef.current = alertAssignment;

    let cancelled = false;
    (async () => {
      try {
        const data = await api('/fro/whatsapp-leads', { _prefix: 'ucs' });
        if (cancelled) return;
        const list = Array.isArray(data) ? data : (data?.data || []);
        const lead = list.find((x) => Number(x.id) === alertAssignment);

        if (lead) {
          setWaLeads(list);
          setShowWaLeads(true);
          setWaSource(lead.source || 'whatsapp');
          setActiveDonor({
            id: lead.donor_id,
            ngo_id: lead.ngo_id,
            donor_name: lead.name || '—',
            donor_mobile: lead.phone,
            station: lead.station || '',
            status: 'pending',
            is_new: true,
            ngo_name: lead.ngo_name || '',
            notes: lead.notes,
            reply_notes: lead.reply_notes || lead.notes,
            lead_source: lead.lead_source || null,
            campaign: lead.campaign || '',
            received_at: lead.received_at || null,
            donor_city: '',
            donor_type: '',
            donor_email: '',
            donor_address: '',
            donor_pan: '',
            donor_dob: '',
            assignment_id: lead.id,
          });
          setSelected(null);
          setNotes('');
          setLeadAmount('');
          return;
        }

        // Not a station lead: fall back to the normal donor queue.
        const row = donors.find((d) => Number(d.assignment_id) === alertAssignment);
        if (row) {
          const found = donors.indexOf(row);
          if (found >= 0) setIndex(found);
          setActiveDonor({ ...row, _fromList: listView });
          setSelected(null);
          setNotes('');
          setLeadAmount('');
        } else {
          // Monthly Allocation queue: the donor may not be in the station list
          // because another FRO owns them for the month. Resolve the allocation
          // so the card opens and the disposition can be logged.
          const monthly = await api(`/fro/monthly-assigned?assignment_id=${alertAssignment}`, { _prefix: 'ucs' });
          const m = Array.isArray(monthly) ? monthly[0] : null;
          if (m) {
            setActiveDonor({
              id: m.donor_id,
              ngo_id: m.ngo_id,
              donor_name: m.donor_name || '—',
              donor_mobile: m.mobile_number || m.mobile_2 || '',
              station: m.station || '',
              status: m.assignment_status || 'pending',
              ngo_name: m.ngo_name || '',
              notes: '',
              donor_city: m.city || '',
              donor_type: m.donor_type || '',
              donor_email: '',
              donor_address: '',
              donor_pan: '',
              donor_dob: '',
              assignment_id: m.assignment_id,
              monthly_category: m.category,
              monthly_frequency: m.frequency_label,
              _fromList: 'monthly',
              _monthly: true,
            });
            setSelected(null);
            setNotes('');
            setLeadAmount('');
          }
        }
      } catch {
        // Silent: the FRO still lands on My Leads and can find the lead.
      } finally {
        if (!cancelled) {
          const next = new URLSearchParams(searchParams);
          next.delete('alert');
          setSearchParams(next, { replace: true });
        }
      }
    })();

    return () => { cancelled = true; };
  }, [searchParams, setSearchParams]);
  const [historyLeads, setHistoryLeads] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // Leads-tab fallback: when (and only when) the whole pending queue is empty,
  // the History book is shown in the Leads list. The server applies the month
  // boundary (current month in full, older months only Promise/Follow Up); the
  // rows stay oldest-first so the latest disposed is at the bottom.
  const [historyFallbackLeads, setHistoryFallbackLeads] = useState([]);
  const [historyFallbackLoading, setHistoryFallbackLoading] = useState(false);
  // When the current bucket is empty but the sibling bucket still has work,
  // show a direct "switch to New/Old" prompt. This is the "old data is over"
  // case: the FRO is parked on Old with 0 rows while New has thousands.
  const [siblingTabInfo, setSiblingTabInfo] = useState(null);
  // Bumped whenever a disposition is saved. History is otherwise only fetched
  // when the tab is entered, so a lead worked in this session would not show up
  // there — nor in its count badge — until the FRO left and came back.
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [followUps, setFollowUps] = useState([]);
  const [followUpsLoading, setFollowUpsLoading] = useState(false);
  const [myLoans, setMyLoans] = useState([]);
  // A loan can be created from the admin panel while this tab is already open.
  // Refetch the borrowed lists when the tab regains focus so the lent leads
  // appear (and disappear on revoke) without a manual reload.
  const [listRefreshTick, setListRefreshTick] = useState(0);
  const [borrowedLeads, setBorrowedLeads] = useState([]);
  useEffect(() => {
    let cancelled = false;
    getMyLeadLoanItems()
      .then(list => { if (!cancelled) setBorrowedLeads(Array.isArray(list) ? list : []); })
      .catch(() => { if (!cancelled) setBorrowedLeads([]); });
    return () => { cancelled = true; };
  }, [listRefreshTick]);
  // Station scope can shrink mid-session: temporary access is a time window and
  // an admin can revoke it. Re-read the station list on focus/visibility, on a
  // TEMP_ACCESS_* denial, and once a minute; drop a selected station that is no
  // longer in scope so the dropdown and History can never keep showing an
  // expired station.
  const stationsKeyRef = useRef('');
  const refreshStations = useCallback(async ({ initial = false } = {}) => {
    try {
      const s = await getMyStations();
      const arr = Array.isArray(s) ? s : [];
      setStations(arr);
      const allowed = new Set(arr.map(st => String(st.station ?? '').trim()));
      setSelectedStation(prev => {
        const cur = String(prev ?? '').trim();
        if (cur === 'all' || allowed.has(cur)) return prev;
        return 'all';
      });
      // Acting FRO: default to claimed station (e.g. DH-1) not saved FD-1/all
      if (initial && isImpersonating()) {
        try {
          const u = getUser('ucs');
          const act = Array.isArray(u?.act_stations) ? u.act_stations : [];
          if (act.length > 0) {
            const allowedAct = new Set(act.map(p => String(p.station ?? '').trim()));
            setSelectedStation(prev => {
              const cur = String(prev ?? '').trim();
              return allowedAct.has(cur)
                ? prev
                : (String(act[0].station ?? '').trim() || (arr[0]?.station || 'all'));
            });
          }
        } catch {}
      }
      if (initial && !savedView?.selectedNgo) {
        const ngoMap = {};
        arr.forEach(st => { if (st.ngo_id && !ngoMap[st.ngo_id]) ngoMap[st.ngo_id] = st.ngo_name || st.ngo_id; });
        const ngoList = Object.entries(ngoMap).map(([id, name]) => ({ ngo_id: id, ngo_name: name }));
        if (ngoList.length === 1) setSelectedNgo(ngoList[0].ngo_id);
      }
      // A station granted or lost (e.g. temporary access ended) invalidates the
      // History book, which is otherwise only fetched when its filters change.
      const key = arr
        .map(st => `${st.ngo_id ?? ''}|${String(st.station ?? '').trim()}`)
        .sort()
        .join(',');
      if (stationsKeyRef.current && stationsKeyRef.current !== key) {
        setHistoryRefresh(n => n + 1);
      }
      stationsKeyRef.current = key;
    } catch (err) { console.error('API error:', err.message); }
  }, [savedView?.selectedNgo]);

  useEffect(() => {
    const bump = () => { setListRefreshTick(t => t + 1); refreshStations(); };
    const onVisible = () => { if (!document.hidden) bump(); };
    window.addEventListener('focus', bump);
    document.addEventListener('visibilitychange', onVisible);
    // The API wrapper emits this when a request is denied because a grant was
    // revoked/expired mid-session. Re-read scope immediately.
    window.addEventListener('temp-access-denied', bump);
    const scopePoll = setInterval(() => refreshStations(), 60 * 1000);
    return () => {
      window.removeEventListener('focus', bump);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('temp-access-denied', bump);
      clearInterval(scopePoll);
    };
  }, [refreshStations]);
  // Preserves the list's vertical scroll position while the FRO opens a lead
  // and returns (or disposes it), so the list doesn't snap back to the top.
  const listScrollRef = useRef(null);
  const savedListScrollRef = useRef(0);
  const savedVisibleCountRef = useRef(LEADS_PAGE_SIZE);
  const restoreScrollPendingRef = useRef(false);
  // Incremental rendering window for the MY LEADS list. `visibleCount` is how
  // many leads are currently rendered; the list grows by LEADS_PAGE_SIZE as the
  // FRO scrolls toward the bottom. `hasMoreRef` mirrors "are there rows past the
  // window" — it is assigned during render (the list items are derived below the
  // hooks) so the scroll handler can decide whether to grow.
  const [visibleCount, setVisibleCount] = useState(LEADS_PAGE_SIZE);
  const hasMoreRef = useRef(false);

  // Any change to what the list *should* show collapses the window back to the
  // first page — the previous offset refers to a different ordering. Realtime
  // reloads deliberately do NOT reset it: a new lead should not yank an FRO who
  // has scrolled deep back to the top mid-task.
  useEffect(() => {
    setVisibleCount(LEADS_PAGE_SIZE);
  }, [listView, dataTab, selectedStation, selectedNgo, searchQuery]);

  // Grow the render window as the FRO reaches the bottom of the list. Reading
  // `hasMoreRef` (rather than the item count) keeps this handler free of the
  // render-local list derivation, and the `+ LEADS_PAGE_SIZE` bump means a single
  // long flick can grow it several pages without one request per pixel.
  const handleListScroll = useCallback(() => {
    const el = listScrollRef.current;
    if (!el || !hasMoreRef.current) return;
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (remaining <= 320) setVisibleCount(c => c + LEADS_PAGE_SIZE);
  }, []);
  const { isOnCall, activeCall, endCall, todayStats, startDonorView, endDonorView, adoptTimer, adoptOptimisticDisposition, noteDispositionSaved } = useCall();

  useEffect(() => {
    if (monthlyView) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    setResumeTo(null);
    setExternalDonor(null);

    const load = async (tab) => {
      try {
        // Capture localStorage snapshot BEFORE any state changes (avoids race condition)
        const sk = selectedStation !== 'all' ? selectedStation : 'all';
        const savedSnapshot = (() => { try { return JSON.parse(localStorage.getItem(`${tab}_${sk}_donor_progress`)); } catch { return null; } })();

        const r = await getMyDonors(null, null, stationOpts(tab, selectedStation));
        if (cancelled) return;
        // High-tier availability rides along on the list response (no extra
        // request). Sticky: once true it stays true so the tab never disappears
        // mid-session.
        if (r && !Array.isArray(r) && r.has_high_tier) setHasHighTier(true);
        // Not sticky: once temporary access ends the station view must clear.
        if (r && !Array.isArray(r)) setIsTempStationView(!!r.is_temp_station_view);
        setHighTierStats(tab === 'high_tier' && r && !Array.isArray(r) ? (r.counts?.high_tier || null) : null);
        // Saved High Tier tab but nothing allotted any more (admin moved it
        // away): fall back to New instead of stranding the FRO on a hidden tab.
        // Only when unfiltered — the flag is scope-wide then, so an active
        // NGO/station filter can never bounce the FRO off the High Tier tab.
        if (
          tab === 'high_tier' &&
          r && !Array.isArray(r) && r.has_high_tier === false &&
          !selectedNgo && (!selectedStation || selectedStation === 'all')
        ) {
          setDataTab('new');
          return;
        }
        let { donors: loaded, total: rTotal } = normalizeDonorResponse(r);
        let sortedDonors = filterAndSortDonors(loaded, tab === 'high_tier' || isTempStationView);
        // Stale-filter escape: if this tab is filtered (NGO/station) and comes
        // back EMPTY, but the SAME tab with no filter has data, the previously
        // saved filter (localStorage view state) is stale — its leads were
        // worked/disposed, and it is silently hiding the FRO's remaining leads
        // (the classic "only shows after opening incognito" symptom). Drop the
        // stale filter and surface the real queue instead of an empty list.
        const staleFilterActive = !!((selectedStation && selectedStation !== 'all') || selectedNgo)
          && donationStatusFilter === 'all' && donationCategoryFilter === 'all' && donationFrequencyFilter === 'all';
        if (staleFilterActive && sortedDonors.length === 0) {
          const br = await getMyDonors(null, null, {
            newOnly: tab === 'new',
            oldOnly: tab === 'old',
            highTierOnly: tab === 'high_tier',
            includeSuppressed: true,
          });
          if (cancelled) return;
          const broad = filterAndSortDonors(normalizeDonorResponse(br).donors, tab === 'high_tier');
          if (broad.length > 0) {
            setSelectedStation('all');
            setSelectedNgo(null);
            sortedDonors = broad;
            rTotal = broad.length;
            if (br && !Array.isArray(br) && br.counts?.allotted) setAllottedTotal(br.counts.allotted);
          }
        }
        // Auto-fallback: if the current tab is genuinely empty, probe the other tab
        // (new<->old) ONCE and, if it has leads, switch — but only after telling
        // the user, via the autoFallbackAttemptedRef banner, rather than silently.
        // The previous version switched tabs with no indication at all, which is
        // how an FRO could sit on the New tab convinced their Old allotment was
        // empty. The combined-empty banner below already covers the both-empty
        // case, so we no longer need autoTabRef / autoFallbackToOldRef.
        // High Tier is a separate bucket and never shunts to/from New/Old — an
        // empty High Tier tab stays put so it reads as "nothing allotted here".
        if (tab !== 'high_tier' && sortedDonors.length === 0 && !manualTabSwitchRef.current && !autoFallbackAttemptedRef.current
          && donationStatusFilter === 'all' && donationCategoryFilter === 'all' && donationFrequencyFilter === 'all') {
          autoFallbackAttemptedRef.current = true;
          const otherTab = tab === 'new' ? 'old' : 'new';
          const alt = await getMyDonors(null, null, {
            ...stationOpts(otherTab, selectedStation),
            includeSuppressed: true,
          });
          if (cancelled) return;
          const altList = filterAndSortDonors(normalizeDonorResponse(alt).donors, otherTab === 'high_tier');
          if (altList.length > 0) {
            autoChoseTabRef.current = true;
            setDataTab(otherTab);
            setSelected(null);
            return;
          }
        }
        // Data found (in either tab) — clear the "we already looked" flag so a
        // later empty load can probe again.
        if (sortedDonors.length > 0) {
          autoFallbackAttemptedRef.current = false;
        }
        setDonors(sortedDonors);
        setTotal(rTotal);
        setAllottedTotal((r && !Array.isArray(r) && r.counts?.allotted) ? r.counts.allotted : rTotal);
        setMessage(null);
        let restored = false;

        if (pendingSelectRef.current) {
          const { donorId } = pendingSelectRef.current;
          pendingSelectRef.current = null;
          const found = sortedDonors.findIndex(d => d.id === donorId);
          if (found >= 0) {
            setIndex(found);
            restored = true;
          } else {
            setMessage({ type: 'error', text: 'This donor exists but isn\u2019t in your active list (already marked done). Open via Donor Detail or contact admin.' });
          }
        }

        // Restore from localStorage snapshot (captured before state changes)
        if (savedSnapshot) {
          const { id, idx } = savedSnapshot;
          if (id) {
            const found = sortedDonors.findIndex(d => d.id === id);
            if (found >= 0) { setIndex(found); restored = true; }
          }
          if (!restored && typeof idx === 'number' && idx < sortedDonors.length) {
            setIndex(idx); restored = true;
          }
        }

        // Fallback to backend progress (for cross-device restore)
        if (!restored) {
          try {
            const progress = await api('/fro/progress', { _prefix: 'ucs' });
            const progressStation = progress?.station || 'all';
            if (progressStation === (selectedStation !== 'all' ? selectedStation : 'all')) {
              const savedId = tab === 'new' ? progress?.new_donor_id
                : tab === 'high_tier' ? progress?.high_tier_donor_id
                  : progress?.old_donor_id;
              if (savedId) {
                const found = sortedDonors.findIndex(d => d.id === savedId);
                if (found >= 0) { setIndex(found); restored = true; }
              }
              if (!restored) {
                const savedIndex = tab === 'new' ? progress?.new_donor_index
                  : tab === 'high_tier' ? progress?.high_tier_donor_index
                    : progress?.old_donor_index;
                if (savedIndex != null && savedIndex < sortedDonors.length) {
                  setIndex(savedIndex); restored = true;
                }
                }
              }
            } catch (e) { console.error('Error:', e.message); }
        }

        if (!restored) setIndex(0);
      } catch (err) {
        if (!cancelled) setMessage({ type: 'error', text: err.message });
      } finally {
        if (!cancelled) {
          setLoading(false);
          // allow next auto-fallback after one manual switch cycle completes
          setTimeout(() => { manualTabSwitchRef.current = false; }, 100);
        }
      }
    };

    // On first mount, restore the saved tab and position from progress
    (async () => {
      if (initialMountRef.current) {
        initialMountRef.current = false;
        try {
          const progress = await api('/fro/progress', { _prefix: 'ucs' });
          if (progress?.data_tab && progress.data_tab !== dataTab) {
            setDataTab(progress.data_tab);
            return;
          }
        } catch (e) { console.error('Error:', e.message); }
      }
      load(dataTab);
    })();

    return () => { cancelled = true; };
  }, [dataTab, selectedStation, selectedNgo, donationStatusFilter, donationCategoryFilter, donationFrequencyFilter, monthlyView]);

  // Monthly Allocation: a separate filter inside My Leads. The backend already
  // resolves the queue by the FRO's current station, so a station handover
  // automatically moves the same monthly book to the new FRO. Poll + focus
  // refresh so an admin's assign/revert cannot leave a stale list open.
  useEffect(() => {
    if (!monthlyView) return;
    let cancelled = false;
    const loadMonthly = async (showLoading = false) => {
      if (showLoading) setLoading(true);
      try {
        const rows = await api('/fro/monthly-assigned', { _prefix: 'ucs' });
        if (cancelled) return;
        const CATEGORY_LABEL = {
          premium: 'Premium Donors',
          high: 'High Value Donors',
          medium: 'Medium Donors',
          low: 'Low Value Donors',
          below: 'Below Low',
        };
        const mapped = (Array.isArray(rows) ? rows : []).map(r => ({
          id: r.donor_id,
          donor_id: r.donor_id,
          assignment_id: r.assignment_id,
          ngo_id: r.ngo_id,
          ngo_name: r.ngo_name || r.ngo_code || '',
          station: r.station,
          status: r.assignment_status || 'pending',
          batch_type: 'old_data',
          is_new: false,
          donor_name: r.donor_name,
          donor_mobile: r.mobile_number || r.mobile_2 || '',
          donor_city: r.city || '',
          donor_type: r.donor_type || '',
          donation_category: CATEGORY_LABEL[r.category] || '',
          donation_frequency_label: r.frequency_label || '',
          donation_status_label: r.active === false ? 'Inactive' : 'Active',
          donor_amount: r.total_amount || 0,
          total_donated: r.total_amount || 0,
          _monthly: true,
          _monthly_station: r.owner_station || r.station,
          _monthly_category: r.category,
        }));
        setMonthlyRows(mapped);
        setDonors(mapped);
        setTotal(mapped.length);
        setAllottedTotal(mapped.length);
        setIndex(0);
        setSelected(null);
      } catch {
        if (!cancelled) {
          setMonthlyRows([]);
          setDonors([]);
          setTotal(0);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadMonthly(true);
    const timer = setInterval(() => loadMonthly(false), 60 * 1000);
    const onFocus = () => loadMonthly(false);
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [monthlyView, historyRefresh]);

  useEffect(() => {
    if (donors.length > 0 && index >= donors.length) {
      setIndex(0);
    }
  }, [donors.length]);

  useEffect(() => {
    if (message && message.type !== 'error') {
      const t = setTimeout(() => setMessage(null), 4000);
      return () => clearTimeout(t);
    }
  }, [message]);

  useEffect(() => {
    // Only track a "donor view" when a lead is actually open (list view has none).
    const viewing = activeDonor || externalDonor;
    if (!viewing) { endDonorView(false); return; }
    const target = activeDonor || externalDonor;
    if (target?.id) {
      endDonorView(false)
      startDonorView(target.id)
    }
  }, [index, donors, activeDonor, externalDonor, endDonorView, startDonorView]);

  // When returning to the list from an opened lead, restore the previously
  // saved scroll position so the FRO lands exactly where they left off on any
  // tab (Leads / Follow Ups / Overdue / History).
  useEffect(() => {
    if (activeDonor) return;
    if (!restoreScrollPendingRef.current) return;
    const savedCount = savedVisibleCountRef.current;
    if (visibleCount < savedCount) {
      setVisibleCount(savedCount);
      return;
    }
    const target = savedListScrollRef.current;
    if (target == null || target === 0) {
      const el2 = listScrollRef.current;
      if (el2 && el2.scrollTop === 0 && savedCount > visibleCount) {
        setVisibleCount(savedCount);
        return;
      }
    }

    let cancelled = false;
    const apply = () => {
      if (cancelled) return;
      const el = listScrollRef.current;
      if (el) {
        el.scrollTop = target;
      }
    };
    apply();
    const timers = [0, 16, 50, 100, 200, 320, 450].map(ms => setTimeout(apply, ms));
    timers.push(setTimeout(() => {
      if (!cancelled) restoreScrollPendingRef.current = false;
    }, 700));
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [activeDonor, visibleCount, listView]);

  // Tell the host (e.g. MyLeadsSuspense) when a donor detail is open, so the
  // performance strip can be hidden on the detail view and shown only on the
  // My Leads list itself.
  useEffect(() => {
    if (typeof onDetailStateChange === 'function') {
      onDetailStateChange(!!activeDonor || !!externalDonor);
    }
  }, [activeDonor, externalDonor, onDetailStateChange]);

  useEffect(() => {
    refreshStations({ initial: true });
  }, [refreshStations]);

  // Why are the old stations' leads missing? Ask the backend.
  useEffect(() => {
    let cancelled = false;
    getDataVisibility()
      .then(r => { if (!cancelled) setOldDonorsHidden(!!r?.old_donors_hidden); })
      .catch(() => { /* the banner is optional - never block the panel on it */ });
    return () => { cancelled = true; };
  }, []);

  const stationOpts = (tab, station) => {
    // A frequency filter is a property of the donor, not of the allotment
    // batch. New/Old split the queue by how the donor arrived, so a monthly
    // filter limited to one tab showed just the handful of monthly donors in
    // that batch (often one) while the transferred monthly book sat in Old.
    // While a frequency is selected, ask for both batches at once.
    const filterByFrequency = !!donationFrequencyFilter && donationFrequencyFilter !== 'all';
    const opts = {
      ...(filterByFrequency ? {} : { newOnly: tab === 'new', oldOnly: tab === 'old' }),
      highTierOnly: tab === 'high_tier',
    };
    // Ask the backend for the FULL allotted list. It returns every assigned donor
    // and flags the suppressed ones (is_suppressed / suppress_reason) rather than
    // deleting them, so the list can show everything behind the "Show
    // suppressed" toggle and reconcile with the allotment count.
    opts.includeSuppressed = true;
    opts.limit = 1000;
    if (station && station !== 'all') opts.station = station;
    if (selectedNgo) opts.ngoId = selectedNgo;
    if (donationStatusFilter && donationStatusFilter !== 'all') opts.donationStatus = donationStatusFilter;
    if (donationCategoryFilter && donationCategoryFilter !== 'all') opts.donationCategory = donationCategoryFilter;
    // Filter on the server too: the list is capped at `limit`, so a client-only
    // pass would filter the first page and miss donors further down the queue.
    if (donationFrequencyFilter && donationFrequencyFilter !== 'all') opts.donationFrequency = donationFrequencyFilter;
    return opts;
  };

  const reloadDonors = useCallback(() => {
    if (monthlyView) {
      // Keep the Monthly filter in place after a disposition: reloading the
      // station queue here would silently swap the list back to New/Old.
      setHistoryRefresh(n => n + 1);
      return;
    }
    const current = donorsRef.current[indexRef.current];
    const currentId = current?.id;
    const currentNgo = current?.ngo_id;
    getMyDonors(null, null, stationOpts(dataTab, selectedStation)).then(r => {
      if (r && !Array.isArray(r) && r.has_high_tier) setHasHighTier(true);
      if (r && !Array.isArray(r)) setIsTempStationView(!!r.is_temp_station_view);
      setHighTierStats(dataTab === 'high_tier' && r && !Array.isArray(r) ? (r.counts?.high_tier || null) : null);
      const { donors: loaded, total: rTotal } = normalizeDonorResponse(r);
      const fresh = filterAndSortDonors(loaded, dataTab === 'high_tier' || isTempStationView);
      // Preserve the current on-screen order so a background reload after a
      // save never re-sorts the queue and snaps the "#N of M" cursor to a
      // random value. Walk the existing list first (refreshing in place), then
      // append any genuinely new donors in the server's order.
      const existing = donorsRef.current;
      const freshMap = new Map(fresh.map(d => [`${d.id ?? d.donor_id}|${d.ngo_id ?? ''}`, d]));
      const keyOf = (d) => `${d.id ?? d.donor_id}|${d.ngo_id ?? ''}`;
      const merged = [];
      const mergedKeys = new Set();
      for (const d of existing) {
        const k = keyOf(d);
        if (mergedKeys.has(k)) continue;
        mergedKeys.add(k);
        if (freshMap.has(k)) merged.push(freshMap.get(k));
      }
      for (const d of dedupeDonors(fresh)) {
        const k = keyOf(d);
        if (mergedKeys.has(k)) continue;
        mergedKeys.add(k);
        merged.push(d);
      }
      if (currentId != null) {
        const newIdx = merged.findIndex(x => x.id === currentId && x.ngo_id === currentNgo);
        if (newIdx >= 0 && indexRef.current !== newIdx) setIndex(newIdx);
      }
      setDonors(merged);
      setTotal(rTotal);
      if (r && !Array.isArray(r) && r.counts?.allotted) setAllottedTotal(r.counts.allotted);
    }).catch((err) => { console.error('API error:', err.message); });
  }, [dataTab, selectedStation, selectedNgo, donationStatusFilter, donationCategoryFilter, donationFrequencyFilter, monthlyView]);

  const debouncedReload = useCallback(() => {
    if (debounceReloadRef.current) clearTimeout(debounceReloadRef.current);
    debounceReloadRef.current = setTimeout(() => reloadDonors(), 2000);
  }, [reloadDonors]);

  // History: fetch all disposed leads for this FRO (leads already worked)
  useEffect(() => {
    if (listView !== 'history' || activeDonor) return;
    let cancelled = false;
    setHistoryLoading(true);
    const opts = { allMonths: true, scopeWide: true };
    if (selectedStation !== 'all') {
      opts.station = selectedStation;
      // Viewing one station's history means the STATION's history, including
      // dispositions made by agents who held it before. Personal-only history
      // made a station with 621 donors show just the current FRO's 40 calls.
      opts.stationWide = true;
    }
    if (selectedNgo) opts.ngoId = selectedNgo;
    getMyDisposedLeads(opts).then(r => {
      if (cancelled) return;
      const arr = Array.isArray(r) ? r : r?.data || [];
      // DND leads are terminal "do not contact" rows: keep them after every lead
      // that can still be worked, then oldest disposition first.
      const isDnd = row => String(row.disposition_detail || '').trim().toLowerCase() === 'dnd';
      arr.sort((a, b) => {
        const dndA = isDnd(a) ? 1 : 0;
        const dndB = isDnd(b) ? 1 : 0;
        if (dndA !== dndB) return dndA - dndB;
        return new Date(a.disposed_at || a.created_at || 0) - new Date(b.disposed_at || b.created_at || 0);
      });
      setHistoryLeads(arr);
    }).catch(() => { if (!cancelled) setHistoryLeads([]); })
      .finally(() => { if (!cancelled) setHistoryLoading(false); });
    return () => { cancelled = true; };
  }, [listView, activeDonor, selectedStation, selectedNgo, historyRefresh]);

  // ─── Leads fallback: History only when the queue is genuinely exhausted ───
  // "if and only if": a manual switch to an empty New/Old tab must NOT trigger
  // this while the other tab still has workable leads, so both tabs are probed.
  // The History rows are read, never written — their disposition/status/log is
  // untouched. getMyDisposedLeads returns them oldest → newest, so the latest
  // disposed stays at the bottom.
  useEffect(() => {
    if (listView !== 'leads' || activeDonor || monthlyView) return;
    if (loading || searchQuery.trim().length >= 2) {
      setHistoryFallbackLeads([]);
      setSiblingTabInfo(null);
      return;
    }
    // Even when the current tab still has workable leads, the Old tab shows the
    // old History BELOW them. Fetch it here; the rendering picks whether it is an
    // empty-queue fallback or an inline history section.
    const queueEmpty = donors.length === 0;
    // History is only shown inline on the Old tab; New/High Tier only need it when
    // their queue is exhausted (the empty-state fallback).
    if (dataTab === 'high_tier' || (!queueEmpty && dataTab !== 'old')) {
      setHistoryFallbackLeads([]);
      setSiblingTabInfo(null);
      setHistoryFallbackLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryFallbackLoading(true);
    const base = { includeSuppressed: true, limit: 1 };
    const filteredOpts = { ...base };
    if (selectedStation && selectedStation !== 'all') filteredOpts.station = selectedStation;
    if (selectedNgo) filteredOpts.ngoId = selectedNgo;
    const hasFilter = !!(filteredOpts.station || filteredOpts.ngoId);
    const countsFor = (opts) => Promise.all([
      getMyDonors(null, null, { ...opts, newOnly: true }),
      getMyDonors(null, null, { ...opts, oldOnly: true }),
    ]).then(([fresh, old]) => ({
      fresh: fresh?.counts?.workable || 0,
      old: old?.counts?.workable || 0,
    }));
    (async () => {
      // The "switch to the other tab" prompt belongs to an EXHAUSTED queue. While
      // workable leads remain, the other-tab counts are irrelevant.
      if (queueEmpty) {
        const otherTab = dataTab === 'new' ? 'old' : 'new';
        const filtered = await countsFor(filteredOpts);
        const otherWorkable = otherTab === 'new' ? filtered.fresh : filtered.old;
        let sibling = null;
        // The other bucket still has leads under the current filter: point there.
        if (otherWorkable > 0) {
          sibling = { tab: otherTab, workable: otherWorkable, clearFilter: false };
        } else if (hasFilter) {
          // A station/NGO filter can hide the whole scope (the "my old data is
          // over" case: Old at AOD-8 is empty while New at AFD-8 has thousands).
          const scope = await countsFor(base);
          const scopeOther = otherTab === 'new' ? scope.fresh : scope.old;
          const scopeCurrent = dataTab === 'new' ? scope.fresh : scope.old;
          if (scopeOther > 0 || scopeCurrent > 0) {
            const tab = scopeOther > 0 ? otherTab : dataTab;
            const workable = tab === 'new' ? scope.fresh : scope.old;
            sibling = { tab, workable, clearFilter: true };
          }
        }
        if (!cancelled) setSiblingTabInfo(sibling);
      } else if (!cancelled) {
        setSiblingTabInfo(null);
      }

      // Per-bucket History rows. When the bucket is exhausted they are the list;
      // when it still has workable leads the Old tab appends them below the queue.
      // The server already dropped prior-month non-promise dispositions, so these
      // rows only contain the current month plus carried Promise/Follow Up.
      const historyOpts = { allMonths: true, scopeWide: true };
      if (filteredOpts.station) {
        historyOpts.station = filteredOpts.station;
        // Whole-station history: the old data was finished by whoever held the
        // station, so show every donor there, not only the current FRO's calls.
        historyOpts.stationWide = true;
        // Empty queue → the list IS the station, so include donors still marked
        // pending / never dispositioned. Otherwise BOD-2 showed 11 rows out of 621.
        if (queueEmpty) historyOpts.fullRoster = true;
      }
      if (filteredOpts.ngoId) historyOpts.ngoId = filteredOpts.ngoId;
      const historyRows = await getMyDisposedLeads(historyOpts);
      const arr = Array.isArray(historyRows) ? historyRows : historyRows?.data || [];
      return arr.filter(r => inDataBucket(r, dataTab));
    })()
      .then(rows => {
        if (cancelled) return;
        setHistoryFallbackLeads(Array.isArray(rows) ? rows : rows?.data || []);
      })
      .catch(() => {
        if (cancelled) return;
        setHistoryFallbackLeads([]);
        setSiblingTabInfo(null);
      })
      .finally(() => { if (!cancelled) setHistoryFallbackLoading(false); });
    return () => { cancelled = true; };
  }, [listView, activeDonor, loading, donors.length, dataTab, selectedStation, selectedNgo, searchQuery, historyRefresh]);

  // Follow-ups: scheduled contacts + callback assignments + money promises,
  // merged/deduplicated the same way the standalone Follow Ups page did.
  useEffect(() => {
    if (listView !== 'followups' || activeDonor) return;
    let cancelled = false;
    setFollowUpsLoading(true);
    Promise.all([getScheduled(), getCallbacks(), getPromises()])
      .then(([scheduled, callbacks, promises]) => {
        if (cancelled) return;
        const todayStr = istDateString();
        const items = [];
        const seen = new Set();
        const k = (d) => `${d.id}`;
        const loan = (d) => (d.is_loaned_in ? {
          is_loaned_in: true,
          loan_id: d.loan_id,
          loan_source_station: d.loan_source_station,
          loan_expires_at: d.loan_expires_at,
        } : {});
        (scheduled || []).forEach(d => {
          if (d.scheduled_at && istDateString(d.scheduled_at) !== todayStr && !seen.has(k(d))) {
            seen.add(k(d));
            items.push({ id: d.id, ngo_id: d.ngo_id, ngo_name: d.ngo_name, owner_name: d.owner_name, donor_name: d.donor_name, donor_mobile: d.donor_mobile, station: d.station || null, scheduled_at: d.scheduled_at, type: 'scheduled', ...loan(d) });
          }
        });
        (callbacks || []).forEach(d => {
          if (!seen.has(k(d))) {
            seen.add(k(d));
            items.push({ id: d.id, ngo_id: d.ngo_id, ngo_name: d.ngo_name, owner_name: d.owner_name, donor_name: d.donor_name, donor_mobile: d.donor_mobile, station: d.station || null, scheduled_at: d.scheduled_at || null, type: 'callback', ...loan(d) });
          }
        });
        (scheduled || []).forEach(d => {
          if (d.scheduled_at && istDateString(d.scheduled_at) === todayStr && !seen.has(k(d))) {
            seen.add(k(d));
            items.push({ id: d.id, ngo_id: d.ngo_id, ngo_name: d.ngo_name, owner_name: d.owner_name, donor_name: d.donor_name, donor_mobile: d.donor_mobile, station: d.station || null, scheduled_at: d.scheduled_at, type: 'callback', ...loan(d) });
          }
        });
        (promises || []).forEach(d => {
          if (!seen.has(k(d))) {
            seen.add(k(d));
            items.push({ id: d.id, ngo_id: d.ngo_id, ngo_name: d.ngo_name, owner_name: d.owner_name, donor_name: d.donor_name, donor_mobile: d.donor_mobile, station: d.station || null, scheduled_at: d.due_date || d.scheduled_at || null, due_date: d.due_date || null, type: 'promise', ...loan(d) });
          }
        });
        setFollowUps(items);
      })
      .catch((err) => { if (!cancelled) { console.error('Follow-ups error:', err.message); setFollowUps([]); } })
      .finally(() => { if (!cancelled) setFollowUpsLoading(false); });
    return () => { cancelled = true; };
  }, [listView, activeDonor]);

  // Overdue tab: server-side list of every lead whose follow-up date (across all
  // past days/months) has passed and is still open — most overdue first.
  const [overdueLeads, setOverdueLeads] = useState([]);
  useEffect(() => {
    if (listView !== 'overdue' || activeDonor) return;
    let cancelled = false;
    setFollowUpsLoading(true);
    getOverdue()
      .then((list) => { if (!cancelled) setOverdueLeads(list || []); })
      .catch((err) => { if (!cancelled) { console.error('Overdue error:', err.message); setOverdueLeads([]); } })
      .finally(() => { if (!cancelled) setFollowUpsLoading(false); });
    return () => { cancelled = true; };
  }, [listView, activeDonor]);

  // Live loan strip: explains leads that vanish from the source list and shows
  // the borrowed window on the recipient side. Cheap endpoint, no donor data.
  useEffect(() => {
    let cancelled = false;
    getMyLeadLoans()
      .then((list) => { if (!cancelled) setMyLoans(Array.isArray(list) ? list : []); })
      .catch(() => { if (!cancelled) setMyLoans([]); });
    return () => { cancelled = true; };
  }, [listView]);

  const donorsRef = useRef(donors);
  const indexRef = useRef(index);
  donorsRef.current = donors;
  indexRef.current = index;
  const savingRef = useRef(false);

  const jumpToDonor = async (donorId, ngoId) => {
    const found = donors.findIndex(d => d.id === donorId && (!ngoId || d.ngo_id === ngoId));
    if (found >= 0) {
      setIndex(found);
      return true;
    }
    return false;
  };


  const isInsertInCurrentView = (row) => {
    if (!row) return false;
    if (row.status === 'reassigned') return false;
    const wantBatch = dataTab === 'old' ? 'old_data' : dataTab === 'high_tier' ? 'high_tier' : 'new_data';
    if (row.batch_type && row.batch_type !== wantBatch) return false;
    if (selectedStation !== 'all' && row.station !== selectedStation) return false;
    if (selectedNgo && row.ngo_id && row.ngo_id !== selectedNgo) return false;
    return true;
  };

  useRealtime('fro_assignments', {
    event: 'INSERT',
    onInsert: (row) => {
      if (Date.now() < suppressRealtimeUntilRef.current) return;
      if (isInsertInCurrentView(row)) debouncedReload();
    },
  });

  const saveProgress = useCallback((tab, donorId, donorIndex) => {
    if (!donorId) return;
    // Don't persist an auto-fallback-chosen tab as the FRO's permanent tab. The
    // empty-tab shunt is transient; only an explicit tab click should move the
    // saved data_tab. Otherwise a shunted FRO stays pinned to the wrong tab on
    // their next session.
    const body = { station: selectedStation !== 'all' ? selectedStation : null };
    // Don't persist a fallback-chosen tab as the FRO's permanent tab. The
    // empty-tab probe is transient; only an explicit tab click should move the
    // saved data_tab. Otherwise a shunted FRO stays pinned to the wrong tab on
    // their next session.
    if (!autoChoseTabRef.current) body.data_tab = tab;
    if (tab === 'new') {
      body.new_donor_id = donorId;
      body.new_donor_index = donorIndex;
    } else if (tab === 'high_tier') {
      body.high_tier_donor_id = donorId;
      body.high_tier_donor_index = donorIndex;
    } else {
      body.old_donor_id = donorId;
      body.old_donor_index = donorIndex;
    }
    api('/fro/progress', { method: 'PUT', body: JSON.stringify(body), _prefix: 'ucs' }).catch((err) => { console.error('API error:', err.message); });
  }, [selectedStation]);

  const stationKey = selectedStation !== 'all' ? selectedStation : 'all';

  const switchTab = (tab) => {
    manualTabSwitchRef.current = true;
    autoChoseTabRef.current = false;
    autoFallbackAttemptedRef.current = false;
    if (donor) {
      saveProgress(dataTab, donor.id, index);
      localStorage.setItem(`${dataTab}_${stationKey}_donor_progress`, JSON.stringify({ id: donor.id, idx: index }));
    }
    setSelected(null);
    setDataTab(tab);
  };

  const donor = activeDonor || externalDonor || donors[index];

  useEffect(() => {
    if (!donor) return;
    localStorage.setItem(`mydonors_current_donor_${stationKey}`, JSON.stringify({ id: donor.id, ngo_id: donor.ngo_id, idx: index }));
  }, [donor?.id, donor?.ngo_id, index, stationKey]);

  const progressRef = useRef({ donor, index, dataTab });
  progressRef.current = { donor, index, dataTab };
  const formStateRef = useRef({});
  useEffect(() => {
    const handleBeforeUnload = () => {
      const p = progressRef.current;
      if (p.donor) {
        try {
          localStorage.setItem(`${p.dataTab}_${stationKey}_donor_progress`, JSON.stringify({ id: p.donor.id, idx: p.index }));
          const body = { data_tab: p.dataTab, station: selectedStation !== 'all' ? selectedStation : null };
          if (p.dataTab === 'new') { body.new_donor_id = p.donor.id; body.new_donor_index = p.index; }
          else if (p.dataTab === 'high_tier') { body.high_tier_donor_id = p.donor.id; body.high_tier_donor_index = p.index; }
          else { body.old_donor_id = p.donor.id; body.old_donor_index = p.index; }
          navigator.sendBeacon && navigator.sendBeacon(
            API_BASE + '/fro/progress',
            JSON.stringify(body)
          );
        } catch (e) { /* silent */ }
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      saveViewState();
      const p = progressRef.current;
      if (p.donor) {
        saveFormState();
        localStorage.setItem(`${p.dataTab}_${stationKey}_donor_progress`, JSON.stringify({ id: p.donor.id, idx: p.index }));
        saveProgress(p.dataTab, p.donor.id, p.index);
      }
    };
  }, [stationKey, selectedStation]);
  const logs = detail?.logs || [];
  const totalCollected = detail?.total_collected || 0;
  const nextSchedule = detail?.next_schedule;
  const effCategory = selectedCategory || (selected ? (isConnected(selected) ? 'connected' : 'not_connected') : null);
  const remarks = logs.filter(l => (l.remark && String(l.remark).trim()) || (l.notes && String(l.notes).trim()));
  const dispLabel = (l) => l.action === 'disposition'
    ? (findDisp(l.disposition_detail)?.label || String(l.disposition_detail || '').replace(/_/g, ' ') || 'Disposition')
    : String(l.action || '').replace(/_/g, ' ');

  const resetFormState = () => {
    setSelected(null); setSelectedCategory(null); setNotes(''); setScheduledDate(''); setScheduledTime(''); setCallbackTime('');
    setLeadScreenshot(null); setScreenshotPreview(null); setLeadAddress(''); setLeadPan(''); setPanError('');
    setLeadDob(''); setProjectName(''); setLeadAmount(''); setLeadRemark(''); setShowRemark(false);
    setRemarkError(false); setShowAllRemarks(false);
    setUpiTransactionId(''); setTransactionDatetime(''); setOcrFromName(''); setOcrLoading(false);
    setShowDonationPrompt(false); setDonationEntering(false); setDonationAmt(''); setDonationSaving(false);
    setDonationDt(new Date().toISOString().slice(0, 10));
    setMessage(null);
  };

  const formStateKey = (donorId) => `mydonors_form_state_${donorId}`;

  const saveFormState = () => {
    const f = formStateRef.current;
    if (!f.donor) return;
    const state = {
      selected: f.selected, selectedCat: f.selectedCategory, notes: f.notes, scheduledDate: f.scheduledDate, scheduledTime: f.scheduledTime, dateConfirmed: f.dateConfirmed, callbackTime: f.callbackTime,
      leadScreenshot: f.leadScreenshot, screenshotPreview: f.screenshotPreview, leadAddress: f.leadAddress, leadPan: f.leadPan, panError: f.panError,
      leadDob: f.leadDob, projectName: f.projectName, leadAmount: f.leadAmount, leadRemark: f.leadRemark, showRemark: f.showRemark,
      upiTransactionId: f.upiTransactionId, transactionDatetime: f.transactionDatetime, ocrFromName: f.ocrFromName,
      showDonationPrompt: f.showDonationPrompt, donationEntering: f.donationEntering, donationAmt: f.donationAmt, donationDt: f.donationDt,
    };
    localStorage.setItem(formStateKey(f.donor.id), JSON.stringify(state));
  };

  const restoreFormState = () => {
    if (!donor) return;
    const saved = localStorage.getItem(formStateKey(donor.id));
    if (!saved) return;
    try {
      const s = JSON.parse(saved);
      setSelected(s.selected);
      setSelectedCategory(s.selectedCat || (s.selected ? (isConnected(s.selected) ? 'connected' : 'not_connected') : null));
      setNotes(s.notes || '');
      setScheduledDate(s.scheduledDate || '');
      setScheduledTime(s.scheduledTime || '');
      setDateConfirmed(s.dateConfirmed || false);
      setCallbackTime(s.callbackTime || '');
      setLeadScreenshot(s.leadScreenshot || null);
      setScreenshotPreview(s.screenshotPreview || null);
      setLeadAddress(s.leadAddress || '');
      setLeadPan(s.leadPan || '');
      setPanError(s.panError || '');
      setLeadDob(s.leadDob || '');
      setProjectName(s.projectName || '');
      setLeadAmount(s.leadAmount || '');
      setLeadRemark(s.leadRemark || '');
      setShowRemark(s.showRemark || false);
      setUpiTransactionId(s.upiTransactionId || '');
      setTransactionDatetime(s.transactionDatetime || '');
      setOcrFromName(s.ocrFromName || '');
      setShowDonationPrompt(s.showDonationPrompt || false);
      setDonationEntering(s.donationEntering || false);
      setDonationAmt(s.donationAmt || '');
      setDonationDt(s.donationDt || new Date().toISOString().slice(0, 10));
    } catch (e) { /* ignore */ }
  };

  const clearFormState = () => {
    if (!donor) return;
    localStorage.removeItem(formStateKey(donor.id));
    resetFormState();
  };

  const saveViewState = () => {
    localStorage.setItem(VIEW_STATE_KEY, JSON.stringify({
      selectedStation, selectedNgo, dataTab,
      donationStatusFilter, donationCategoryFilter, donationFrequencyFilter,
      donorId: donor?.id || null,
      donorIdx: donor ? index : null,
    }));
  };

  useEffect(() => {
    if (donor) restoreFormState();
  }, [donor?.id]);

  const [donorTypeSaving, setDonorTypeSaving] = useState(false);
  const [showDonationPrompt, setShowDonationPrompt] = useState(false);
  const [donationAmt, setDonationAmt] = useState('');
  const [donationDt, setDonationDt] = useState(() => new Date().toISOString().slice(0, 10));
  const [donationSaving, setDonationSaving] = useState(false);
  const [donationEntering, setDonationEntering] = useState(false);
  const handleDonorTypeChange = async (e) => {
    const newType = e.target.value;
    if (!donor || !newType || newType === (donor.donor_type || '')) return;
    const donorId = donor.id;
    const prevType = donor.donor_type;
    setDonors(prev => prev.map(d => d.id === donorId ? { ...d, donor_type: newType } : d));
    setDonorTypeSaving(true);
    try {
      await updateDonorType(donorId, newType);
      setShowDonationPrompt(true);
      setDonationEntering(false);
      setDonationAmt('');
      setDonationDt(new Date().toISOString().slice(0, 10));
      setMessage(null);
    } catch (err) {
      console.error('updateDonorType error:', err.message);
      setDonors(prev => prev.map(d => d.id === donorId ? { ...d, donor_type: prevType } : d));
      setMessage({ type: 'error', text: 'Failed to update donor type' });
    } finally {
      setDonorTypeSaving(false);
    }
  };

  const handleDonationYes = () => {
    setDonationEntering(true);
    setDonationAmt('');
    setDonationDt(new Date().toISOString().slice(0, 10));
  };

  const handleDonationNo = () => {
    setShowDonationPrompt(false);
    setDonationEntering(false);
    setDonationAmt('');
  };

  const handleDonationSave = async () => {
    if (!donationAmt || isNaN(donationAmt) || Number(donationAmt) <= 0) {
      setMessage({ type: 'error', text: 'Enter a valid donation amount' });
      return;
    }
    if (!donationDt) {
      setMessage({ type: 'error', text: 'Select donation date' });
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setDonationSaving(true);
    setMessage(null);
    // Restart the window at submit time; the saved.timer below replaces it with
    // the server's answer if the request lands.
    adoptOptimisticDisposition();
    try {
      // Adopt the server's timer answer straight away. The next heartbeat would
      // carry the same deadline, but waiting for it leaves the 4-minute clock
      // stale for up to 30s right after the FRO's first action of the day.
      const saved = await addDonorLog(donor.id, {
        action: 'donation',
        amount_collected: Number(donationAmt),
        transaction_datetime: new Date(donationDt).toISOString(),
        notes: `Donation recorded (${donor.donor_type})`,
        ngo_id: donor.ngo_id,
      }, { timeout: SAVE_TIMEOUT_MS });
      if (saved?.timer) adoptTimer(saved.timer);
      noteDispositionSaved();
      // A disposition changes what a search should return for that donor, and the
      // server cache is already dropped by invalidateFroCaches() — so the browser
      // memo has to go with it. Without this, re-searching the same term inside
      // the 30s TTL would still show the lead the FRO just closed.
      searchCacheRef.current.clear();
      // The lead the FRO just worked belongs in History now; refetch it so the
      // tab and its badge are current the moment they look.
      setHistoryRefresh(k => k + 1);
      setShowDonationPrompt(false);
      setDonationEntering(false);
      setDonationAmt('');
      setMessage({ type: 'success', text: 'Donation recorded' });
      const newDonors = applyDonorPatch(donorsRef.current, donor.id, donor.ngo_id, { status: 'donation_collected', is_new: false });
      setDonors(newDonors);
      // Backend-authoritative next donor.
      const advance = () => goToBackendNext(donor);
      if (resumeTo) {
        const ridx = newDonors.findIndex(d => d.id === resumeTo.id && d.ngo_id === resumeTo.ngo_id);
        setResumeTo(null);
        if (ridx >= 0) {
          setIndex(ridx);
          saveProgress(dataTab, newDonors[ridx].id, ridx);
        } else {
          advance();
        }
      } else {
        advance();
      }
      clearFormState();
    } catch (err) {
      const offline = /abort|timeout|failed to fetch|network|load failed/i.test(err?.message || '');
      setMessage({ type: 'error', text: offline ? 'Could not reach the server — nothing was saved. Check your connection and try again.' : err.message });
    } finally {
      setDonationSaving(false);
      savingRef.current = false;
    }
  };

  const cancelledRef = useRef(false);
  const loadDetail = useCallback(() => {
    // Only load detail for an OPENED lead (list view has no active donor).
    if (!donor || (!activeDonor && !externalDonor)) { setDetail(null); return; }
    cancelledRef.current = false;
    const id = donor.id;
    const ngoId = donor.ngo_id;
    setDetailLoading(true);
    if (donor.is_new) {
      markDonorSeen(id, ngoId).then(() => {
        if (!cancelledRef.current) {
          setDonors(prev => prev.map(d =>
            d.id === id && d.ngo_id === ngoId ? { ...d, is_new: false } : d
          ));
        }
      }).catch(err => console.error('markDonorSeen error:', err));
    }
    getDonorDetail(id, ngoId).then(d => {
      if (cancelledRef.current) return;
      setDetail(d); setShowAllLogs(false); setShowAllRemarks(false);
      // Prefill the Notes / Remark fields from the donor's most recent saved
      // log (latest first). The FRO's saved notes must show when a lead returns.
      const logs = d?.logs || [];
      let lastNotes = '';
      let lastRemark = '';
      for (const l of logs) {
        if (!lastNotes && l.notes) lastNotes = l.notes;
        if (!lastRemark && l.remark) lastRemark = l.remark;
        if (lastNotes && lastRemark) break;
      }
      // Only prefill from stored history, never clobber a fresh local note the
      // FRO already typed this session.
      setNotes(prev => (prev && prev.trim()) ? prev : lastNotes);
      setLeadRemark(prev => (prev && prev.trim()) ? prev : lastRemark);
    }).catch(err => console.error('getDonorDetail error:', err)).finally(() => { if (!cancelledRef.current) setDetailLoading(false); });
  }, [donor?.id, donor?.ngo_id, activeDonor, externalDonor]);

  useEffect(() => { return () => { cancelledRef.current = true; }; }, [loadDetail]);

  useEffect(() => { loadDetail(); }, [loadDetail]);

  const handleDropdownChange = (detailId, category) => {
    setSelected(detailId);
    setSelectedCategory(category);
    setRemarkError(false);
    setMessage(null);
    if (detailId === OTHERS_ID) {
      setShowRemark(true);
    }
    if (SCHEDULE_DATE_TYPES.has(detailId)) {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      setScheduledDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      setScheduledTime('');
      setDateConfirmed(false);
    }
    if (SCHEDULE_TIME_TYPES.has(detailId)) {
      const now = new Date();
      setCallbackTime(now.toTimeString().slice(0, 5));
    }
    if (detailId === 'lead_done') {
      setProjectName(donor?.donor_project || '');
      setLeadAmount('');
      setPanError('');
    } else if (detailId === 'done') {
      setLeadAmount('');
    } else {
      setLeadScreenshot(null);
      setScreenshotPreview(null);
      setLeadAddress('');
      setLeadPan('');
      setPanError('');
      setLeadDob('');
      setProjectName('');
      setLeadAmount('');
      setUpiTransactionId('');
      setTransactionDatetime('');
      setOcrFromName('');
      setOcrLoading(false);
    }
  };

  const [screenshotPreview, setScreenshotPreview] = useState(null);
  formStateRef.current = {
    donor, selected, selectedCategory, notes, scheduledDate, scheduledTime, dateConfirmed, callbackTime,
    leadScreenshot, screenshotPreview, leadAddress, leadPan, panError,
    leadDob, projectName, leadAmount, leadRemark, showRemark,
    upiTransactionId, transactionDatetime, ocrFromName,
    showDonationPrompt, donationEntering, donationAmt, donationDt,
  };

  const processScreenshotFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const result = reader.result;
      const base64 = result.split(',')[1];
      setLeadScreenshot({ base64, mime: file.type });
      setScreenshotPreview(result);
      setOcrLoading(true);
      try {
        const { upiTransactionId, transactionDatetime, amount, fromName } = await extractTransactionData(result);
        if (upiTransactionId) setUpiTransactionId(upiTransactionId);
        if (transactionDatetime) {
          const dt = new Date(transactionDatetime);
          if (!isNaN(dt.getTime())) {
            setTransactionDatetime(dt.toISOString().slice(0, 16));
          }
        }
        if (amount) setLeadAmount(prev => prev || amount);
        if (fromName) setOcrFromName(fromName);
      } catch (e) { console.error('Error:', e.message); }
      setOcrLoading(false);
    };
    reader.readAsDataURL(file);
  };

  const handleScreenshotChange = (e) => {
    processScreenshotFile(e.target.files[0]);
  };

  const handlePasteScreenshot = usePasteImage(({ base64, mime, file }) => {
    setLeadScreenshot({ base64, mime });
    const reader = new FileReader();
    reader.onload = async () => {
      setScreenshotPreview(reader.result);
      setOcrLoading(true);
      try {
        const { upiTransactionId, transactionDatetime, amount, fromName } = await extractTransactionData(reader.result);
        if (upiTransactionId) setUpiTransactionId(upiTransactionId);
        if (transactionDatetime) {
          const dt = new Date(transactionDatetime);
          if (!isNaN(dt.getTime())) setTransactionDatetime(dt.toISOString().slice(0, 16));
        }
        if (amount) setLeadAmount(prev => prev || amount);
        if (fromName) setOcrFromName(fromName);
      } catch (e) { console.error('Error:', e.message); }
      setOcrLoading(false);
    };
    reader.readAsDataURL(file);
  });

  const filterDonations = (list, filter) => {
    if (!list) return [];
    if (!filter || filter === 'all') return list;
    const now = new Date();
    if (filter === 'monthly') {
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      return list.filter(d => d.date && String(d.date).slice(0, 7) === ym);
    }
    if (filter === 'yearly') {
      return list.filter(d => d.date && new Date(d.date).getFullYear() === now.getFullYear());
    }
    if (filter.startsWith('year_')) {
      const y = Number(filter.split('_')[1]);
      return list.filter(d => d.date && new Date(d.date).getFullYear() === y);
    }
    return list;
  };

  const loadDonations = async (period) => {
    if (!donor) return;
    setDonationLoading(true);
    try {
      const data = await getDonorDonations(donor.id, donor.ngo_id, period || 'all');
      setDonations(Array.isArray(data) ? data : []);
    } catch (err) {
      setDonations([]);
    } finally {
      setDonationLoading(false);
    }
  };

  const openDonationModal = () => {
    setShowDonationModal(true);
    setDonationFilter('all');
    if (donations.length === 0 && !donationLoading) loadDonations('all');
  };

  const handleDonationFilterChange = (filter) => {
    setDonationFilter(filter);
  };

  useEffect(() => {
    if (!donor) return;
    let cancelled = false;
    setDonationLoading(true);
    getDonorDonations(donor.id, donor.ngo_id, 'all')
      .then(data => { if (!cancelled) setDonations(Array.isArray(data) ? data : []); })
      .catch(() => { if (!cancelled) setDonations([]); })
      .finally(() => { if (!cancelled) setDonationLoading(false); });
    return () => { cancelled = true; };
  }, [donor?.id]);

  // Backend-authoritative "next donor": the controlled queue endpoint picks the
  // next donor (order, dedup, current position all live server-side) so the
  // front-end never skips or re-orders a lead on its own. Falls back to the
  // local list so the flow can never dead-end if the queue call fails.
  const goToBackendNext = useCallback(async (priorDonor) => {
    try {
      const cur = await getQueueCurrent(stationOpts(dataTab, selectedStation));
      if (!cur || cur.done || !cur?.donor) {
        setMessage({ type: 'success', text: 'All caught up — every lead here is dispositioned. New leads appear automatically.' });
        return;
      }
      const n = cur.donor;
      const list = donorsRef.current;
      const found = list.findIndex(d => d.id === n.donor_id && d.ngo_id === n.ngo_id);
      if (found >= 0) {
        setIndex(found);
        saveProgress(dataTab, n.donor_id, found);
      } else {
        // Backend chose a donor not in the loaded local list (e.g. another
        // station/tab view) — render it directly as the current card.
        if (priorDonor) setReturnToDonor({ id: priorDonor.id, ngo_id: priorDonor.ngo_id, idx: indexRef.current });
        setExternalDonor(n);
      }
    } catch (err) {
      // Local fallback (proven path) — never dead-end the FRO.
      const nextIdx = findNextDonorIndex(donorsRef.current, priorDonor?.id);
      if (nextIdx >= 0 && donorsRef.current[nextIdx]) {
        setIndex(nextIdx);
        saveProgress(dataTab, donorsRef.current[nextIdx].id, nextIdx);
      } else {
        setMessage({ type: 'success', text: 'All caught up — every lead here is dispositioned. New leads appear automatically.' });
      }
    }
  }, [dataTab, selectedStation, selectedNgo, donationStatusFilter, donationCategoryFilter]);

  const handleSave = async () => {
    if (!selected) { setMessage({ type: 'error', text: 'Select a disposition' }); return; }
    if (selected === OTHERS_ID && !((notes || '').trim() || (leadRemark || '').trim())) {
      setRemarkError(true);
      setShowRemark(true);
      setMessage({ type: 'error', text: 'Add a remark for Others before saving.' });
      return;
    }
    if (SCHEDULE_DATE_TYPES.has(selected) && (!scheduledDate || !scheduledTime)) { setMessage({ type: 'error', text: 'Select date & time' }); return; }
    if (SCHEDULE_TIME_TYPES.has(selected) && !callbackTime) { setMessage({ type: 'error', text: 'Select time for callback' }); return; }
    if ((selected === 'lead_done' || selected === 'done') && (!leadAmount || isNaN(leadAmount) || Number(leadAmount) <= 0)) { setMessage({ type: 'error', text: 'Enter a valid payment amount' }); return; }
    if (savingRef.current) return;
    savingRef.current = true;

    setSaving(true); setMessage(null);
    // Close the 4-minute window at submit time rather than when the response
    // lands, so a dropped connection can't leave the FRO watching a live
    // countdown for a disposition they already recorded. saved.timer below
    // overwrites this with the server's authoritative value.
    adoptOptimisticDisposition();
    try {
      const logData = {
        action: 'disposition',
        disposition_category: effCategory,
        disposition_detail: selected,
        notes: notes || null,
        remark: leadRemark || null,
        ngo_id: donor.ngo_id,
      };
      if (SCHEDULE_DATE_TYPES.has(selected)) logData.scheduled_at = istDateTimeToIso(scheduledDate, scheduledTime);
      if (SCHEDULE_TIME_TYPES.has(selected)) {
        const todayIst = istDateString();
        logData.scheduled_at = istDateTimeToIso(todayIst, callbackTime);
      }
      if (selected === 'lead_done') {
        if (leadScreenshot) {
          const uploadResult = await uploadPaymentScreenshot(leadScreenshot.base64, leadScreenshot.mime, { timeout: SAVE_TIMEOUT_MS });
          logData.payment_screenshot_url = uploadResult.file_url;
        }
        logData.donor_address = leadAddress || null;
        logData.pan_number = leadPan || null;
        logData.donor_dob = leadDob || null;
        logData.project_name = projectName || null;
        logData.amount_collected = leadAmount !== '' ? Number(leadAmount) : null;
        logData.upi_transaction_id = upiTransactionId || null;
        logData.transaction_datetime = transactionDatetime ? new Date(transactionDatetime).toISOString() : null;
      }
      if (selected === 'done') {
        logData.amount_collected = leadAmount !== '' ? Number(leadAmount) : null;
      }
      // Suppress realtime-triggered reloads BEFORE the log is written so the
      // INSERT produced by this log's findOrCreateAssignment is always ignored —
      // the local list removal below is authoritative and a mid-save reload must
      // never refetch/re-sort the list and snap the "#N of M" position.
      suppressRealtimeUntilRef.current = Date.now() + 10000;
      if (debounceReloadRef.current) { clearTimeout(debounceReloadRef.current); debounceReloadRef.current = null; }

      const saved = await addDonorLog(donor.id, logData, { timeout: SAVE_TIMEOUT_MS });
      // Same as the donation path: take the server's deadline now rather than
      // letting the countdown show stale seconds until the next heartbeat.
      if (saved?.timer) adoptTimer(saved.timer);
      noteDispositionSaved();
      // A disposition changes what a search should return for that donor, and the
      // server cache is already dropped by invalidateFroCaches() — so the browser
      // memo has to go with it. Without this, re-searching the same term inside
      // the 30s TTL would still show the lead the FRO just closed.
      searchCacheRef.current.clear();
      // The lead the FRO just worked belongs in History now; refetch it so the
      // tab and its badge are current the moment they look.
      setHistoryRefresh(k => k + 1);
      if (selected && isOnCall && activeCall?.donorId === donor.id) endCall();

      // Same-day suppression (backend-authoritative): a donor with ANY
      // disposition today for this worker cannot be returned by /queue/current
      // again today — even for a retryable (ringing/busy) disposition. The
      // backend is the source of truth; here we just drop the just-worked lead
      // from the local list as UX protection so stale UI can never re-show it.
      // It becomes eligible again tomorrow per the existing retry rules.
      // Remove the just-worked lead locally (backend already enforces same-day
      // suppression; this is UX so stale UI can never re-show it today).
      const newDonors = filterAndSortDonors(donorsRef.current.filter(d => !(d.id === donor.id && d.ngo_id === donor.ngo_id)), dataTab === 'high_tier');
      setDonors(newDonors);

      // No auto-advance: in the list flow we return to the list after saving.
      // The FRO explicitly opens their next lead. There is no wrap / re-select,
      // so a just-dispositioned donor cannot reappear.
      setResumeTo(null);
      setReturnToDonor(null);
      if (activeDonor) {
        setActiveDonor(null);
        reloadDonors();
      }
      setExternalDonor(null);
      // Drop the just-worked lead from Overdue / Follow-Up lists instantly —
      // a changed disposition must never linger there, no matter what the
      // next server refetch returns. The refetch below reconciles after.
      const sameLead = (d) => d && d.id === donor.id
        && (d.ngo_id == null || donor.ngo_id == null || d.ngo_id === donor.ngo_id);
      setOverdueLeads((prev) => (Array.isArray(prev) ? prev.filter((d) => !sameLead(d)) : prev));
      setFollowUps((prev) => (Array.isArray(prev) ? prev.filter((d) => !sameLead(d)) : prev));
      if (listView === 'overdue') {
        getOverdue()
          .then((list) => setOverdueLeads(list || []))
          .catch(() => {});
      }
      clearFormState();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally { setSaving(false); savingRef.current = false; }
  };

  const handleSearch = (q) => {
    setSearchQuery(q);
    if (backendSearchTimerRef.current) { clearTimeout(backendSearchTimerRef.current); backendSearchTimerRef.current = null; }
    const term = q.trim();
    latestSearchRef.current = term;
    // High Tier keeps its full batch loaded, so search is handled locally
    // (visibleForLeads) — no backend disposed search, which would hide pending
    // high-tier leads and make search look broken.
    if (dataTab === 'high_tier') {
      setDisposedResults([]);
      return;
    }
    // Every backend search is expensive: the handler materialises every in-scope
    // donor id, then runs a leading-wildcard ILIKE across it. Typing a 10-digit
    // number one key at a time used to fire roughly one such query per keystroke,
    // because the 300ms debounce elapsed faster than a person types. Two changes
    // collapse that:
    //   - SEARCH_DEBOUNCE_MS now exceeds a normal inter-keystroke gap, so the
    //     timer is repeatedly reset and only fires once typing actually stops.
    //   - a bare-digit term (a phone number, the common case) must reach
    //     SEARCH_MIN_DIGITS before any request is made. Partial numbers almost
    //     never identify a donor and each one was a wasted full-scope scan.
    // Alpha terms keep the lower 2-character floor, where a prefix is genuinely
    // useful.
    const isNumeric = /^\d+$/.test(term);
    const minChars = isNumeric ? SEARCH_MIN_DIGITS : SEARCH_MIN_CHARS;
    if (term.length < minChars) {
      setDisposedResults([]);
      return;
    }
    // Cache is keyed by the term AND the scope it was searched under: the same
    // number means different donors at a different station, so reusing a result
    // across stations would show leads the FRO is not viewing.
    const scopeKey = `${selectedStation && selectedStation !== 'all' ? selectedStation : 'all'}|${selectedNgo || 'all'}`;
    const cacheKey = `${scopeKey}::${term.toLowerCase()}`;
    const hit = searchCacheRef.current.get(cacheKey);
    if (hit && Date.now() - hit.at < SEARCH_CACHE_TTL_MS) {
      setDisposedResults(hit.v);
      return;
    }
    backendSearchTimerRef.current = setTimeout(async () => {
      // A request for this exact key may already be in flight (typing fast, then
      // backspacing into a term that was just queried). Reuse it instead of
      // issuing a duplicate.
      const pending = searchInflightRef.current.get(cacheKey);
      if (pending) { pending.then((v) => setDisposedResults(v)).catch(() => setDisposedResults([])); return; }
      setDisposedSearchLoading(true);
      const request = (async () => {
        // Search the station the FRO is currently viewing (active + already
        // dispositioned). Previously this spanned EVERY station the FRO holds,
        // so a FRO on AOD-7 was shown AOD-5 donors — the single biggest source
        // of "this donor is on the wrong station" reports.
        const results = await searchDonorsByMobile(term, {
          station: selectedStation && selectedStation !== 'all' ? selectedStation : undefined,
          ngoId: selectedNgo || undefined,
        });
        const value = results || [];
        searchCacheRef.current.set(cacheKey, { v: value, at: Date.now() });
        // Bound the map: an FRO session should not accumulate every prefix they
        // ever typed.
        if (searchCacheRef.current.size > SEARCH_CACHE_MAX) {
          const oldest = searchCacheRef.current.keys().next().value;
          searchCacheRef.current.delete(oldest);
        }
        return value;
      })();
      searchInflightRef.current.set(cacheKey, request);
      try {
        const value = await request;
        // Responses can land out of order — a slow early query must not overwrite
        // the results of a term the FRO has since finished typing. Drop anything
        // that no longer matches what is in the box.
        if (latestSearchRef.current === term) setDisposedResults(value);
      } catch {
        if (latestSearchRef.current === term) setDisposedResults([]);
      } finally {
        searchInflightRef.current.delete(cacheKey);
        setDisposedSearchLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);
  };

  const handleButtonClick = () => {
    if (selected) { handleSave(); return; }
    if (externalDonor) {
      setResumeTo(null);
      const backIdx = returnToDonor?.idx ?? 0;
      const backDonor = donors[backIdx];
      setExternalDonor(null);
      setReturnToDonor(null);
      setIndex(backIdx);
      if (backDonor) saveProgress(dataTab, backDonor.id, backIdx);
      return;
    }
    if (returnToDonor) {
      setResumeTo(null);
      setIndex(returnToDonor.idx);
      setReturnToDonor(null);
      return;
    }
    if (resumeTo) {
      const ridx = donors.findIndex(d => d.id === resumeTo.id && d.ngo_id === resumeTo.ngo_id);
      setResumeTo(null);
      if (ridx >= 0) {
        setIndex(ridx);
        saveProgress(dataTab, donors[ridx].id, ridx);
        return;
      }
    }
    const nextIdx = findNextDonorIndex(donors, donor.id);
    if (nextIdx < 0 || nextIdx === index || !donors[nextIdx]) {
      setMessage({ type: 'error', text: 'No more donors' });
      return;
    }
    if (donor && nextIdx < index) setResumeTo({ id: donor.id, ngo_id: donor.ngo_id });
    setIndex(nextIdx);
    saveProgress(dataTab, donors[nextIdx].id, nextIdx);
  };

  const fmt = callFmt

  const visibleDonations = filterDonations(donations, donationFilter);
  const yearOptions = [...new Set(
    donations.map(d => d.date ? new Date(d.date).getFullYear() : null).filter(Boolean)
  )].sort((a, b) => b - a);
  const allYears = yearOptions.length > 0 ? yearOptions : (() => {
    const y = new Date().getFullYear();
    return [y, y - 1, y - 2, y - 3, y - 4, y - 5];
  })();

  // NOTE: the `loading` early-return was removed so the filter bar stays
  // mounted while the queue loads. Skeleton rows render in the list area below
  // instead of blanking out the entire panel (which made the filters "flicker
  // in" after load and looked like they were still loading).
  //
  // Same rule for an empty queue: we never unmount the filter bar / Leads |
  // Follow Ups | History tabs — the "no data allotted" card lives in the list
  // area so the FRO can still switch tabs and work History or Follow Ups.

  const timelineIcon = (log) => {
    if (log.action === 'disposition') return log.disposition_category === 'connected' ? 'check_circle' : 'cancel';
    const map = { call: 'call', visit: 'home', message: 'mail', follow_up: 'history', donation: 'payments', note: 'note', month_reset: 'restart_alt' };
    return map[log.action] || 'circle';
  };

  const formatTime = (d) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).toUpperCase();

  const logDate = (log) => (log.action === 'donation' || (log.disposition_detail === 'lead_done' && log.accounts_status === 'verified'))
    ? (log.transaction_datetime || log.verified_at || log.created_at)
    : log.created_at;

  const statusPill = (status) => {
    const label = status ? status.replace(/_/g, ' ') : 'unknown';
    return (
      <span
        className={`pill fro-status-pill ${STATUS_PILL_MAP[status] || 'pill-gray'}`}
        style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: '.3px', textTransform: 'uppercase', padding: '3px 9px', whiteSpace: 'nowrap', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}
      >
        {label}
      </span>
    );
  };

  const donationChip = (text, tone = 'neutral') => {
    const tones = {
      premium: ['#fef3c7', '#92400e'],
      high: ['#f3e8ff', '#6b21a8'],
      medium: ['#dbeafe', '#1e40af'],
      low: ['#dcfce7', '#166534'],
      below: ['#f1f5f9', '#475569'],
      active: ['#dcfce7', '#166534'],
      inactive: ['#fee2e2', '#b91c1c'],
      age: ['#e0e7ff', '#4338ca'],
      freq: ['#ccfbf1', '#0284c7'],
      bsct: ['#dbeafe', '#1d4ed8'],
      neutral: ['#f1f5f9', '#475569'],
    };
    const [bg, fg] = tones[tone] || tones.neutral;
    return (
      <span className={`fro-chip fro-chip-${tone}`} style={{ background: bg, color: fg }}>
        {text}
      </span>
    );
  };

  const categoryTone = (label) => (
    label === 'Premium Donors' ? 'premium'
      : label === 'High Value Donors' ? 'high'
        : label === 'Medium Donors' ? 'medium'
          : label === 'Low Value Donors' ? 'low' : 'below'
  );

  // Range shown beside the category chip, e.g. "Premium (₹5,000+)".
  const categoryRange = (label) => {
    const l = String(label || '').toLowerCase();
    if (l.includes('below')) return '₹0–250';
    if (l.includes('premium')) return '₹5,000+';
    if (l.includes('high')) return '₹2,000–4,999';
    if (l.includes('medium')) return '₹500–1,999';
    if (l.includes('low')) return '₹251–499';
    return '';
  };
  const categoryLabelWithRange = (label) => {
    const clean = String(label || '').replace(' Donors', '');
    const range = categoryRange(clean);
    return range ? `${clean} (${range})` : clean;
  };

  // ─────────────────────────── MY LEADS — LIST VIEW ─────────────────────────
  // Shown by default. Every lead row is fully visible (name/mobile) and
  // clickable in both the New and Old tabs — the old "first row unlocked, rest
  // masked + locked" model has been removed so the FRO can scan all their
  // leads. After a lead is dispositioned it is removed from the list. Typing in
  // the search bar swaps in read-only results across the FRO's whole station
  // scope (active + already dispositioned leads).
  if (!activeDonor) {
    // NGO / station options derived from the assigned stations.
    const ngoMap = {};
    stations.forEach(st => { if (st.ngo_id && !ngoMap[st.ngo_id]) ngoMap[st.ngo_id] = st.ngo_name || st.ngo_id; });
    const ngoList = Object.entries(ngoMap).map(([id, name]) => ({ ngo_id: id, ngo_name: name }));
    const stationList = stations
      .filter(s => !selectedNgo || s.ngo_id === selectedNgo)
      .reduce((acc, s) => { if (s.station && !acc.includes(s.station)) acc.push(s.station); return acc; }, []);

    // My Leads lists pending work only: filterAndSortDonors drops any lead whose
    // status is not 'pending', so this list agrees with the backend (which now
    // returns only pending rows). Everything already dispositioned this month
    // lives in History / Callbacks / Follow-ups / Overdue, and the monthly
    // rollover brings each lead back here by resetting its status to pending.
    // The status-group dropdown and the "Donated: hidden" toggle were removed
    // because they hid work; the "Hidden: N" toggle below only parks
    // DND / donated-this-month leads, which are no longer in a pending-only
    // list and so effectively show nothing here by design.
    //
    // High Tier is the exception: it carries an already-worked allotment, so
    // filterAndSortDonors keeps every disposition that moved in with the batch
    // (follow-up / callback / scheduled / connected / promise / refusal). A
    // completed donation is NOT deleted — the backend returns it flagged
    // is_suppressed, so it sits behind the "Hidden" toggle and the counts
    // reconcile with the batch the admin distributed. A lead the FRO worked
    // today stays visible, badged "DONE TODAY".
    // Frequency buckets are label strings. The Monthly option deliberately
    // covers both the rounded "1 Month Donor" bucket and the sub-monthly bucket
    // used by the monthly book, so one choice means "monthly or more often".
    const matchesFrequency = (label) => {
      if (donationFrequencyFilter === 'all') return true;
      const value = String(label || '');
      if (donationFrequencyFilter === '1 Month Donor') {
        return value === '1 Month Donor' || value === 'Sub-Monthly Donor';
      }
      return value === donationFrequencyFilter;
    };
    const suppressedCount = donors.filter(d => d.is_suppressed).length;
    const closedCount = donors.filter(d => !d.is_suppressed && d.suppress_reason).length;
    const visible = donors.filter(d => {
      if (d.is_suppressed) return false;
      if (monthlyView) {
        if (selectedStation !== 'all' && (d._monthly_station || d.station) !== selectedStation) return false;
        if (selectedNgo && d.ngo_id !== selectedNgo) return false;
      }
      if (!matchesFrequency(d.donation_frequency_label)) return false;
      return true;
    });

    const isHistory = listView === 'history';
    const isFollowUps = listView === 'followups';
    // Overdue tab: every past-due follow-up/callback/promise, most-overdue first,
    // fetched server-side from next_follow_up so it spans every past day/month.
    const isOverdueTab = listView === 'overdue';
    // Borrowed (station-loaned) leads come straight from the loan-items table so
    // they cannot fall through the status/schedule-driven Follow Ups and Overdue
    // lists, and the row can show its SOURCE station + expiry while the window
    // is live.
    const borrowedItems = borrowedLeads
      .filter(d => inActiveBucket(d, dataTab))
      .map((b) => {
        const due = b.next_follow_up || b.scheduled_at || null;
        return {
          id: b.donor_id,
          ngo_id: b.ngo_id,
          ngo_name: b.ngo_name,
          donor_name: b.donor_name,
          donor_mobile: b.donor_mobile,
          station: b.source_station || null,
          scheduled_at: b.scheduled_at || b.next_follow_up || null,
          due_date: due,
          type: b.scheduled_at ? 'scheduled' : 'callback',
          is_loaned_in: true,
          loan_id: b.loan_id,
          loan_source_station: b.source_station,
          loan_expires_at: b.expires_at,
          is_overdue: !!due && new Date(due).getTime() < Date.now(),
        };
      });
    const dedupeByDonor = (rows) => {
      const seen = new Set();
      return rows.filter((d) => {
        const key = `${d.id || d.donor_id}|${d.ngo_id || ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    };
    const overdueList = dedupeByDonor([
      ...borrowedItems.filter(d => d.is_overdue),
      ...overdueLeads.filter(d => inActiveBucket(d, dataTab)),
    ]);
    // In History tab, filter locally; in Leads tab searching swaps queue for disposed search results
    const searching = !monthlyView && listView === 'leads' && searchQuery.trim().length >= 2 && dataTab !== 'high_tier';
    // High Tier holds the whole (already-worked + pending) batch in `donors`, so
    // search filters that loaded list locally instead of swapping to the backend's
    // disposed-only search (which would hide pending high-tier leads and make
    // search appear broken).
    const highTierSearching = listView === 'leads' && dataTab === 'high_tier' && searchQuery.trim().length >= 2;
    const visibleForLeads = highTierSearching ? visible.filter(d => {
      const q = searchQuery.trim().toLowerCase();
      return (d.donor_name || '').toLowerCase().includes(q)
        || (d.donor_mobile || '').includes(q)
        || (d.station || '').toLowerCase().includes(q);
    }) : monthlyView ? visible.filter((d) => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (d.donor_name || '').toLowerCase().includes(q)
        || (d.donor_mobile || '').includes(q)
        || (d.station || '').toLowerCase().includes(q);
    }) : visible;
    // Leads-tab History fallback. When the queue is fully exhausted it becomes the
    // list; on the Old tab it is also appended BELOW the remaining workable leads,
    // so "Old" is not just the one or two leads still ringing when the FRO's real
    // old history is thousands of already-worked donors.
    const fallbackEligible = !monthlyView && listView === 'leads' && !loading && donors.length === 0
      && !searching && dataTab !== 'high_tier';
    const showHistoryFallback = fallbackEligible && historyFallbackLeads.length > 0;
    const historyFallbackItems = fallbackEligible
      ? historyFallbackLeads.map(r => ({ ...r, id: r.donor_id, is_disposed: true, _historyFallback: true }))
      : [];

    const liveLeadKeys = new Set(visibleForLeads.map(d => `${d.id}|${d.ngo_id || ''}`));
    const historyInlineEnabled = !monthlyView && listView === 'leads' && dataTab === 'old'
      && !loading && !searching && !historyFallbackLoading && !showHistoryFallback;
    const historyInlineItems = historyInlineEnabled
      ? historyFallbackLeads
          // Never show a donor twice: the live queue row wins over its history row.
          .filter(r => !liveLeadKeys.has(`${r.donor_id}|${r.ngo_id || ''}`))
          .map(r => ({ ...r, id: r.donor_id, is_disposed: true, _historyFallback: true }))
      : [];
    const leadsBadgeCount = (total || donors.length)
      + (showHistoryFallback ? historyFallbackLeads.length : historyInlineItems.length);
    const historyScoped = historyLeads.filter(d => inActiveBucket(d, dataTab));
    const historyFiltered = isHistory ? historyScoped.filter(d => {
      if (!matchesFrequency(d.donation_frequency_label)) return false;
      // Do NOT hide a lead that produced a donation this month: it is used, and
      // History is exactly where it belongs. (Hiding it made donated leads look
      // like they had vanished from both Leads and History.)
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (d.donor_name || '').toLowerCase().includes(q)
        || (d.donor_mobile || '').includes(q)
        || (d.disposition_detail || '').toLowerCase().includes(q)
        || (d.station || '').toLowerCase().includes(q);
    }) : [];
    const followUpFiltered = isFollowUps ? dedupeByDonor([
      ...borrowedItems,
      ...followUps.filter(d => inActiveBucket(d, dataTab)),
    ]).filter(d => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (d.donor_name || '').toLowerCase().includes(q)
        || (d.donor_mobile || '').includes(q);
    }) : [];
    // Follow Up tab = FRESH follows only: no due time yet, or the given time is
    // still ahead. Once that time passes the lead moves to Overdue; if it is
    // re-logged with a new follow-up it comes back here and leaves Overdue.
    const followUpActive = isFollowUps ? followUpFiltered.filter(d => {
      const t = d.due_date || d.scheduled_at;
      return !t || new Date(t).getTime() >= Date.now();
    }) : [];
    const overdueFiltered = isOverdueTab ? overdueList.filter(d => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (d.donor_name || '').toLowerCase().includes(q)
        || (d.donor_mobile || '').includes(q);
    }) : [];
    const listItems = isHistory ? historyFiltered.map(r => ({
      ...r,
      id: r.donor_id,
      is_disposed: true,
      })) : isOverdueTab ? overdueFiltered : isFollowUps ? followUpActive : (searching ? disposedResults.map(r => ({
        ...r,
        id: r.donor_id,
        ngo_id: r.ngo_id,
        donor_name: r.donor_name,
        donor_mobile: r.donor_mobile,
        station: r.station,
        is_disposed: !!r.disposed_at || r.status === 'disposed',
        disposition_detail: r.disposition_detail,
        disposed_at: r.disposed_at,
      })) : (showHistoryFallback ? historyFallbackItems : [...visibleForLeads, ...historyInlineItems]));

    // Only the first `visibleCount` rows are mounted. `hasMoreRef` is read by the
    // scroll handler above to decide whether the window can still grow.
    const renderedItems = listItems.slice(0, visibleCount);
    hasMoreRef.current = renderedItems.length < listItems.length;

    const openLead = (d) => {
      const el = listScrollRef.current;
      if (el) {
        savedListScrollRef.current = el.scrollTop; savedVisibleCountRef.current = visibleCount; restoreScrollPendingRef.current = true;
        savedVisibleCountRef.current = visibleCount;
        restoreScrollPendingRef.current = true;
      }
      if (isHistory || isFollowUps || isOverdueTab || d._historyFallback) {
        setActiveDonor({ ...d, _fromList: listView });
        setSelected(null); setNotes(''); setLeadAmount('');
        return;
      }
      // Search results can be opened to view/update the lead. When a hit also
      // exists in the current live queue, snap to that exact donor so the detail
      // panel receives the full (live) record; otherwise render the result record.
      const keyed = searching
        ? donors.find(x => x.id === d.id && x.ngo_id === d.ngo_id)
        : null;
      const found = donors.findIndex(x => x.id === d.id && x.ngo_id === d.ngo_id);
      if (found >= 0) setIndex(found);
      setActiveDonor(keyed || d);
      setSelected(null); setNotes(''); setLeadAmount('');
    };

    // SS Leads tab: remove this lead from the FRO's own queue. Soft-delete —
    // the donor record, the reply and its history stay intact; the assignment is
    // parked as 'reassigned' so it never comes back on its own.
    const removeSsLead = async (assignmentId) => {
      if (!window.confirm('Remove this lead from your SS queue?')) return;
      try {
        await api(`/fro/ss-leads/${assignmentId}`, { method: 'DELETE', _prefix: 'ucs' });
        setWaLeads((prev) => prev.filter((x) => x.id !== assignmentId));
        toast('Lead removed', 'success');
      } catch (e) {
        toast(e?.message || 'Could not remove lead', 'error');
      }
    };

    const viewFilterValue = isOverdueTab ? 'overdue' : listView;
    const dataFilterValue = monthlyView ? 'monthly' : (showWaLeads ? 'ss' : dataTab);
    // Status/category/frequency narrow the allotment itself. While one is on,
    // the footer must count the filtered rows, not the whole allotment.
    const donorAttrFiltered = donationStatusFilter !== 'all'
      || donationCategoryFilter !== 'all'
      || donationFrequencyFilter !== 'all';
    const viewFilterOptions = [
      { value: 'leads', label: 'Leads', badge: leadsBadgeCount },
      { value: 'followups', label: 'Follow Ups', badge: followUpActive.length },
      { value: 'overdue', label: 'Overdue', badge: overdueList.length, tone: 'danger' },
      { value: 'history', label: 'History', badge: historyScoped.length },
    ];
    const dataFilterOptions = [
      // Legacy saved progress can still point at the high-tier queue; surface
      // it only while it is the active queue so the trigger never reads blank.
      ...(dataTab === 'high_tier' ? [{ value: 'high_tier', label: 'High Tier' }] : []),
      { value: 'new', label: 'New' },
      { value: 'old', label: 'Old' },
      { value: 'monthly', label: 'Monthly', badge: monthlyRows.length },
      { value: 'ss', label: 'SS Leads', badge: waLeads.length },
    ];
    // Frequency filter: only the buckets the FRO actually works with. Older
    // "3 Month / 6 Month / 12 Month / More than yearly / No donation / Not
    // available" labels are deliberately dropped.
    const frequencyOptions = [
      { value: 'all', label: 'All freq.' },
      { value: 'One-Time Donor', label: 'One-time' },
      // The FRO frequency labeller rounds every gap below 1.5 months to
      // "1 Month Donor", so this one option covers monthly + less-than-a-month
      // donors. The list is the FRO's whole pending allotment (New + Old), not
      // just the selected batch.
      { value: '1 Month Donor', label: 'Monthly (incl. less than a month)' },
      { value: '2 Month Donor', label: '2 Month' },
      { value: 'Quarterly Donor (3 Months)', label: 'Quarterly' },
      { value: 'Half-Yearly Donor (6 Months)', label: 'Half-Yearly' },
      { value: 'Yearly Donor (12 Months)', label: 'Yearly' },
    ];
    const filterBadge = (badge, tone) => (badge ? (
      <span className={`fro-dd-badge${tone === 'danger' ? ' is-danger' : ''}`}>{badge}</span>
    ) : null);
    const renderFilterOption = (opt) => (
      <span className="fro-dd-opt">
        <span className="fro-dd-opt-label">{opt.label}</span>
        {filterBadge(opt.badge, opt.tone)}
      </span>
    );
    const renderFilterValue = (opt) => (opt ? (
      <span className="fro-dd-opt">
        <span className="fro-dd-opt-label">{opt.label}</span>
        {filterBadge(opt.badge, opt.tone)}
      </span>
    ) : null);

    return (
      <div className="detail-card" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', ...(embedded ? { border: 'none' } : {}) }}>
        {/* Filter bar — a full-width search line, then the view, data set and
            every narrowing dropdown on one line beneath it. */}
        <div style={{ position: 'relative', padding: isCompact ? '10px 10px 6px' : '14px 18px 8px', flexShrink: 0 }}>
          <div className="fro-filter-bar" aria-label="Lead filters">
            <div className="fro-filter-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                type="text"
                value={searchQuery}
                onChange={e => handleSearch(e.target.value)}
                placeholder="Search name or mobile..."
                aria-label="Search leads by name or mobile"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="fro-filter-search-clear"
                  aria-label="Clear search"
                  onClick={() => { setSearchQuery(''); setDisposedResults([]); }}
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              )}
            </div>

            <div className="fro-filter-scroll" ref={filterRailRef}>
            <Dropdown
              className="fro-dd-filter fro-dd-view"
              value={viewFilterValue}
              onChange={({ target }) => {
                setListView(target.value);
                if (target.value !== 'leads') setMonthlyView(false);
              }}
              options={viewFilterOptions}
              renderOption={renderFilterOption}
              renderValue={renderFilterValue}
              menuFixed
            />
            <Dropdown
              className="fro-dd-filter fro-dd-data"
              value={dataFilterValue}
              onChange={({ target }) => {
                const next = target.value;
                if (next === 'monthly') {
                  setShowWaLeads(false);
                  setMonthlyView(true);
                  setDataTab('old');
                  setSelected(null);
                  return;
                }
                setMonthlyView(false);
                if (next === 'ss') {
                  setShowWaLeads(true);
                  api('/fro/whatsapp-leads', { _prefix: 'ucs' })
                    .then((d) => setWaLeads(Array.isArray(d) ? d : (d?.data || [])))
                    .catch(() => {});
                } else {
                  setShowWaLeads(false);
                  switchTab(next);
                }
              }}
              options={dataFilterOptions}
              renderOption={renderFilterOption}
              renderValue={renderFilterValue}
              menuFixed
            />

            <Dropdown className="fro-dd-filter" value={selectedNgo || ''} onChange={e => { setSelectedNgo(e.target.value || null); setSelectedStation('all'); }} options={[{ value: '', label: 'All NGOs' }, ...ngoList.map(n => ({ value: n.ngo_id, label: n.ngo_name }))]} menuFixed />
            <Dropdown className="fro-dd-filter" value={selectedStation || 'all'} onChange={e => setSelectedStation(e.target.value || 'all')} options={[{ value: 'all', label: 'All stations' }, ...stationList.map(s => ({ value: s, label: s }))]} menuFixed />
            <Dropdown className="fro-dd-filter" value={donationStatusFilter} onChange={e => setDonationStatusFilter(e.target.value)} options={[{ value: 'all', label: 'All statuses' }, { value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} menuFixed />
            <Dropdown className="fro-dd-filter fro-dd-category" value={donationCategoryFilter} onChange={e => setDonationCategoryFilter(e.target.value)} options={[{ value: 'all', label: 'All categories' }, { value: 'premium', label: 'Premium' }, { value: 'high', label: 'High Value' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low Value' }, { value: 'below', label: 'Below Low' }]} menuFixed />
            <Dropdown className="fro-dd-filter fro-dd-end" value={donationFrequencyFilter} onChange={e => setDonationFrequencyFilter(e.target.value)} options={frequencyOptions} menuFixed />

            <button
              type="button"
              role="switch"
              aria-checked={unclaimedOnly}
              aria-label="Show only unclaimed receipts in Suspense"
              onClick={onToggleUnclaimed}
              className={`fro-suspense-toggle${unclaimedOnly ? ' is-on' : ''}`}
              title={unclaimedOnly ? 'Suspense is showing unclaimed receipts' : 'Show only unclaimed receipts in Suspense'}
            >
              <span className="fro-suspense-toggle-track">
                <span className="fro-suspense-toggle-knob" />
              </span>
            </button>

            </div>
          </div>


           {/* The admin hid the old stations' donors. Say so, otherwise an FRO
              whose queue just emptied has no idea whether the app lost their
              leads or someone removed them on purpose. */}
          {oldDonorsHidden && (
            <div style={{
              marginTop: 10, padding: '8px 12px', borderRadius: 10,
              background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e',
              fontSize: 11.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6,
            }}>
              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>visibility_off</span>
              <span>Old station data is hidden right now — you can only work on the new stations. Ask your admin to show the old data again if you need it.</span>
            </div>
          )}
        </div>

        {message && (
          <div className={`detail-message ${message.type}`} style={{ margin: 8 }}>
            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>{message.type === 'error' ? 'error' : 'check_circle'}</span>
            {message.text}
          </div>
        )}

        {myLoans.length > 0 && (
          <div style={{ padding: '0 12px 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {myLoans.filter(l => l.direction === 'out').map(l => (
              <div key={`out-${l.id}`} style={{ padding: '7px 10px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 11, display: 'flex', gap: 7, alignItems: 'flex-start' }}>
                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>swap_horiz</span>
                <span>
                  <b>{l.item_count} {l.scope === 'FOLLOW_UP' ? 'follow-up' : l.scope === 'CALLBACK' ? 'callback' : 'follow-up/callback'} lead{l.item_count === 1 ? '' : 's'}</b> are temporarily with <b>{l.target_station}</b>
                  {l.counterpart_name ? ` (${l.counterpart_name})` : ''} until {new Date(l.expires_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}. They return automatically.
                </span>
              </div>
            ))}
            {myLoans.filter(l => l.direction === 'in').map(l => (
              <div key={`in-${l.id}`} style={{ padding: '7px 10px', borderRadius: 10, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: 11, display: 'flex', gap: 7, alignItems: 'flex-start' }}>
                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>swap_horiz</span>
                <span>
                  <b>{l.item_count} lead{l.item_count === 1 ? '' : 's'}</b> lent from <b>{l.source_station}</b>
                  {l.counterpart_name ? ` (${l.counterpart_name})` : ''} until {new Date(l.expires_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}. Your calls are credited to you.
                </span>
              </div>
            ))}
          </div>
        )}

        {/* List */}
        <div ref={listScrollRef} onScroll={handleListScroll} className="fro-lead-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: isCompact ? '8px 8px' : '10px 12px' }}>
          {isFollowUps && !followUpsLoading && (
            <div style={{ fontSize: 10.5, color: 'var(--ink-soft)', lineHeight: 1.5, padding: '6px 10px', marginBottom: 8, borderRadius: 8, background: 'var(--bg)', border: '1px dashed var(--line)', fontStyle: 'italic' }}>
              Fresh follow-ups you tagged. When a follow-up's given time passes, it moves to Overdue, where you'll see it until re-logged.
            </div>
          )}
          {showWaLeads && (() => {
            const q = searchQuery.trim();
            const matches = waLeads.filter((lead) => waLeadMatchesSearch(lead, q));
            const bySource = { whatsapp: 0, meta: 0, email: 0, google: 0 };
            for (const lead of matches) bySource[lead.source || 'whatsapp'] += 1;
            const shown = matches.filter((lead) => (lead.source || 'whatsapp') === waSource);
            const TABS = [['whatsapp', 'WhatsApp'], ['meta', 'Meta'], ['email', 'Email'], ['google', 'Google']];
            const sourceLabel = (TABS.find(([key]) => key === waSource) || TABS[0])[1];
            return (
            <div style={{ padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {TABS.map(([key, label]) => {
                  const active = waSource === key;
                  return (
                    <button
                      key={key}
                      onClick={() => setWaSource(key)}
                      style={{ padding: '6px 12px', borderRadius: 999, border: `1px solid ${active ? 'var(--sage)' : 'var(--line)'}`, background: active ? 'var(--sage)' : 'var(--card-bg)', color: active ? '#fff' : 'var(--ink-soft)', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 700, cursor: 'pointer' }}
                    >
                      {label}
                      <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, opacity: .8 }}>{bySource[key]}</span>
                    </button>
                  );
                })}
              </div>
              {shown.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '32px 16px', color: 'var(--ink-soft)' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 32, opacity: .4 }}>{q ? 'search_off' : 'mark_email_unread'}</span>
                  <div style={{ fontSize: 13, fontWeight: 600, marginTop: 6 }}>{q ? `No ${sourceLabel} leads match "${q}"` : `No ${sourceLabel} leads yet`}</div>
                  <div style={{ fontSize: 12 }}>{q ? 'Clear the search to see every lead in this tab.' : `When the admin places a lead on your ${sourceLabel} station it appears here.`}</div>
                </div>
              ) : shown.map((l) => {
                const parsed = parseLeadNotes(l.reply_notes || l.notes);
                // Meta/Google: every chosen answer, no question label and no inbox URL.
                // WhatsApp: keep the latest reply plus the earlier-reply count.
                const isForm = l.source === 'meta' || l.source === 'google';
                const bodyLines = parsed.message.split('\n').map((x) => x.trim()).filter(Boolean);
                const msg = isForm ? parsed.message : (bodyLines[bodyLines.length - 1] || '');
                const earlierCount = isForm ? 0 : Math.max(0, bodyLines.length - 1);
                const replyLabel = l.source === 'meta'
                  ? 'Meta form answer'
                  : l.source === 'google'
                    ? 'Google lead answer'
                    : l.source === 'email'
                      ? 'Email reply'
                      : 'WhatsApp reply';
                const receivedText = l.received_at
                  ? new Date(l.received_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : '';
                const pill = dispositionPill(
                  l.last_disposition,
                  l.status === 'assigned'
                    ? { label: 'Pending', color: '#b45309', background: '#fef3c7' }
                    : { label: 'New', color: '#1d4ed8', background: '#e7efff' },
                );
                const acct = parsed.account;
                const acctName = l.ngo_name || (String(acct || '').toLowerCase().startsWith('bsct') ? 'BSCT' : String(acct || '').toLowerCase().startsWith('aflf') ? 'AFLF' : String(acct || '').toLowerCase().startsWith('mann') ? 'MANN' : (acct || ''));
                const phone = String(l.phone || '').replace(/[^0-9]/g, '');
                 return (
                   <div key={l.id} onClick={() => {
                     setActiveDonor({
                       id: l.donor_id,
                       ngo_id: l.ngo_id,
                       donor_name: l.name || '—',
                       donor_mobile: l.phone,
                       station: l.station || 'WhatsApp Replies',
                       status: 'pending',
                       is_new: true,
                       ngo_name: acctName,
                        notes: l.notes,
                       reply_notes: l.reply_notes || l.notes,
                       lead_source: l.lead_source || null,
                       campaign: l.campaign || '',
                       received_at: l.received_at || null,
                       donor_city: '',
                       donor_type: '',
                       donor_email: '',
                       donor_address: '',
                       donor_pan: '',
                       donor_dob: '',
                     });
                     setSelected(null); setNotes(''); setLeadAmount('');
                   }} style={{ padding: '14px 16px', borderRadius: 14, border: '1px solid var(--line)', background: 'var(--card-bg)', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <div style={{ width: 38, height: 38, borderRadius: 999, display: 'grid', placeItems: 'center', background: 'var(--sage)', color: '#fff', fontWeight: 800, fontSize: 15, flexShrink: 0 }}>
                          {String(l.name || '?').charAt(0).toUpperCase()}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)' }}>{titleCaseName(l.name) || '—'}</div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--ink-soft)' }}>
                            <a href={`tel:${phone}`} style={{ color: 'var(--ink-soft)', textDecoration: 'none' }}>{formatWaPhone(l.phone)}</a>
                            {acctName && (
                              <span style={{ padding: '1px 8px', borderRadius: 999, fontSize: 10, fontWeight: 800, background: 'var(--line)', color: 'var(--ink-soft)' }}>{acctName}</span>
                            )}
                          </div>
                          {(l.campaign || receivedText) && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4, fontSize: 10.5, color: 'var(--ink-soft)' }}>
                              {l.campaign && (
                                <span title={l.campaign} style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <b>Campaign:</b> {l.campaign}
                                </span>
                              )}
                              {receivedText && <span><b>Received:</b> {receivedText}</span>}
                            </div>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <span style={{ padding: '3px 10px', borderRadius: 999, fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap', color: pill.color, background: pill.background }}>
                          {pill.label}
                        </span>
                      </div>
                    </div>
                     <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--bg)', fontSize: 12.5, color: 'var(--ink)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', border: '1px solid var(--line)' }}>
                       <div style={{ fontSize: 9, fontWeight: 800, letterSpacing: .4, textTransform: 'uppercase', color: 'var(--ink-soft)', marginBottom: 3 }}>
                         {replyLabel}{earlierCount > 0 ? ` · ${earlierCount} earlier` : ''}
                       </div>
                       <div>{msg || 'No answer captured'}</div>
                     </div>
                   </div>
                );
              })}
            </div>
            );
          })()}
          {/* The normal queue must not render underneath the SS list: without
              this the SS tab showed the SS cards AND the station's regular
              leads (MFD-4 etc.), which read like SS leads that were not there. */}
          <div style={{ display: showWaLeads ? 'none' : 'contents' }}>
          {siblingTabInfo && listView === 'leads' && donors.length === 0 && (
            <div style={{ fontSize: 11, color: '#1e3a8a', lineHeight: 1.5, padding: '9px 10px', marginBottom: 8, borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span>
                {siblingTabInfo.clearFilter ? (
                  <>
                    <b>No leads under this station/NGO filter.</b>{' '}
                    {siblingTabInfo.workable.toLocaleString('en-IN')} {siblingTabInfo.workable === 1 ? 'lead is' : 'leads are'} available in {siblingTabInfo.tab === 'new' ? 'New' : 'Old'} in your full scope.
                  </>
                ) : showHistoryFallback ? (
                  <>
                    {siblingTabInfo.workable.toLocaleString('en-IN')} {siblingTabInfo.tab === 'new' ? 'New' : 'Old'} {siblingTabInfo.workable === 1 ? 'lead is' : 'leads are'} also available.
                  </>
                ) : (
                  <>
                    <b>No {dataTab === 'new' ? 'New' : 'Old'} leads left.</b>{' '}
                    {siblingTabInfo.workable.toLocaleString('en-IN')} {siblingTabInfo.workable === 1 ? 'lead is' : 'leads are'} waiting in {siblingTabInfo.tab === 'new' ? 'New' : 'Old'}.
                  </>
                )}
              </span>
              <button
                onClick={() => {
                  if (siblingTabInfo.clearFilter) {
                    setSelectedStation('all');
                    setSelectedNgo(null);
                  }
                  switchTab(siblingTabInfo.tab);
                }}
                style={{ padding: '5px 12px', borderRadius: 8, border: 'none', background: 'var(--sage)', color: '#fff', fontFamily: 'inherit', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
              >
                {siblingTabInfo.clearFilter ? 'Show all & switch to ' : 'Switch to '}
                {siblingTabInfo.tab === 'new' ? 'New' : 'Old'}
              </button>
            </div>
          )}
          {showHistoryFallback && (
            <div style={{ fontSize: 10.5, color: '#9a3412', lineHeight: 1.5, padding: '8px 10px', marginBottom: 8, borderRadius: 8, background: '#fff7ed', border: '1px solid #fed7aa' }}>
              <b>{dataTab === 'old' ? 'Old' : 'New'} data is finished.</b> Showing {dataTab === 'old' ? 'old' : 'new'} History donors below — oldest first, so the latest disposed is last. Their disposition was not reset.
            </div>
          )}
          {loading ? (
            <SkeletonLeadCards count={6} />
          ) : listView === 'leads' && historyFallbackLoading && donors.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 12 }}>
              Looking for History leads…
            </div>
          ) : isHistory && historyLoading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 12 }}>
              Loading history…
            </div>
          ) : (isFollowUps || isOverdueTab) && followUpsLoading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 12 }}>
              Loading…
            </div>
          ) : searching && disposedSearchLoading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 12 }}>
              Searching leads…
            </div>
          ) : (searching || highTierSearching) && listItems.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 12 }}>
              No leads match "{searchQuery.trim()}". Clear the search to return to your queue.
            </div>
          ) : listItems.length === 0 ? (
            listView === 'leads' && donors.length === 0 ? (
              <div className="fro-empty-state" style={{ padding: '40px 20px 34px', marginTop: 4 }}>
                <div className="fro-empty-stamp" aria-hidden="true">
                  <div className="fro-empty-stamp-inner">
                    <span className="fro-empty-stamp-top">NO DATA</span>
                    <span className="fro-empty-stamp-mid">
                      {dataTab === 'high_tier' ? 'HIGH TIER' : 'ALLOTTED'}
                    </span>
                    <span className="fro-empty-stamp-bottom">
                      {stations.length === 0
                        ? 'NO STATION'
                        : dataTab === 'new'
                          ? 'NEW DATA'
                          : dataTab === 'high_tier'
                            ? 'HIGH TIER'
                            : 'OLD DATA'}
                    </span>
                  </div>
                </div>
                <div style={{ fontSize: 15, fontWeight: 800, marginTop: 18, marginBottom: 4 }}>
                  No {dataTab === 'new' ? 'new' : dataTab === 'high_tier' ? 'high tier' : 'old'} data allotted
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', maxWidth: 300, textAlign: 'center', lineHeight: 1.55 }}>
                  {stations.length === 0
                    ? 'You are not assigned to any station yet. Ask your Admin to assign you to a station.'
                    : (dataTab === 'new'
                      ? 'New data will appear here once distributed to your station.'
                      : dataTab === 'high_tier'
                        ? 'High Tier data will appear here once your admin distributes it to your station.'
                        : 'Old data will appear here once uploaded to your station.')}
                </div>
                {(autoFallbackAttemptedRef.current && dataTab !== 'high_tier') && (
                  <div style={{ fontSize: 11, color: 'var(--ink-soft)', maxWidth: 300, textAlign: 'center', lineHeight: 1.5, marginTop: 4 }}>
                    No new or old data is currently available at your station. Contact your admin if you expect data here.
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                  {dataTab === 'new' ? (
                    <button onClick={() => switchTab('old')} className="fro-empty-switch">
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }}>history</span> Try Old Data tab
                    </button>
                  ) : (
                    <button onClick={() => switchTab('new')} className="fro-empty-switch">
                      <span className="material-symbols-outlined" style={{ fontSize: 14 }}>fiber_new</span> Try New Data tab
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 12 }}>
                {isHistory
                  ? 'No disposed leads yet. Work a lead and it will appear here.'
                  : isOverdueTab
                    ? "No overdue leads — you're all caught up."
                    : isFollowUps
                      ? 'No calls scheduled, no callbacks assigned, no promises to pay yet.'
                      : 'No leads match the current filters.'}
              </div>
            )
          ) : (
            <div className="fro-lead-list" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {renderedItems.map((d) => {
                return (
                  <div key={`${d.id || d.donor_id}-${d.ngo_id || ''}`}
                    className="fro-lead-card"
                    onClick={() => openLead(d)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: isCompact ? 10 : 14,
                      padding: isCompact ? '11px 11px' : '14px 16px',
                    }}>
                    <div className={`fro-lead-avatar${d.is_disposed ? ' is-disposed' : ''}${d.donation_status_label === 'Active' ? ' is-active' : d.donation_status_label === 'Inactive' ? ' is-inactive' : ''}`} style={{ width: isCompact ? 36 : 42, height: isCompact ? 36 : 42, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: isCompact ? 12 : 14, fontWeight: 700, flexShrink: 0 }}>
                      {initials(d.donor_name || '')}
                    </div>
                    <div className="fro-lead-body">
                      <div className="fro-lead-main">
                        <div className="fro-lead-title-row">
                          <span className="fro-lead-name" style={{ fontSize: isCompact ? 13 : 14 }}>{titleCaseName(d.donor_name) || 'Unknown'}</span>
                          {d.is_new && dataTab !== 'high_tier' && (
                            <span style={{ flexShrink: 0, padding: '1px 6px', borderRadius: 999, background: '#16a34a', color: '#fff', fontSize: isCompact ? 8 : 9, fontWeight: 700 }}>NEW</span>
                          )}
                          <span className="fro-lead-station">
                            {d.ngo_name || '—'} <span style={{ color: '#cfd8e5' }}>|</span> {d.station || '—'}
                          </span>
                        </div>
                        {(d.donation_category || d.donation_status_label || d.last_donation_age_label || d.donation_frequency_label) && (
                          <div className="fro-lead-chips" style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 5 }}>
                            {d.donation_category && donationChip(categoryLabelWithRange(d.donation_category), categoryTone(d.donation_category))}
                            {d.donation_frequency_label && donationChip(d.donation_frequency_label, 'freq')}
                            {d.last_donation_age_label && donationChip(
                              d.last_donation_age_label === 'Date Not Available'
                                ? 'Last Donation: Date Not Available'
                                : `Last Donation: ${d.last_donation_age_label} ago`,
                              'age',
                            )}
                            {d.bsct_donation_category && donationChip(`BSCT: ${categoryLabelWithRange(d.bsct_donation_category)}`, 'bsct')}
                          </div>
                        )}
                      </div>
                      <div className="fro-lead-status">
                        <span className="fro-lead-phone" style={{ whiteSpace: 'nowrap' }}>{d.donor_mobile || '—'}</span>
                        <div className="fro-lead-status-chips">
                        {d.type ? (
                          <>
                            <span style={{ padding: `1px 7px`, borderRadius: 999, fontSize: 9, fontWeight: 700, whiteSpace: 'nowrap', background: d.type === 'promise' ? '#ede9fe' : d.type === 'callback' ? '#dbeafe' : '#dcfce7', color: d.type === 'promise' ? '#7e22ce' : d.type === 'callback' ? '#1d4ed8' : '#166534' }}>
                              {d.type === 'promise' ? 'PROMISE' : d.type === 'callback' ? 'CALLBACK' : 'FOLLOW UP'}
                            </span>
                            {d.scheduled_at && <span style={{ fontSize: 9, color: d.is_overdue ? '#b91c1c' : 'var(--ink-soft)', fontWeight: d.is_overdue ? 800 : 400, whiteSpace: 'nowrap' }}>{new Date(d.scheduled_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}
                            {d.is_overdue && (
                              <span style={{ padding: '2px 7px', borderRadius: 999, fontSize: 8.5, fontWeight: 800, whiteSpace: 'nowrap', background: '#dc2626', color: '#fff' }}>
                                OVERDUE
                              </span>
                            )}
                            {d.is_loaned_in && (
                              <span
                                title={`Temporarily lent from ${d.loan_source_station}${d.loan_expires_at ? ` until ${new Date(d.loan_expires_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`}
                                style={{ padding: '2px 7px', borderRadius: 999, fontSize: 8.5, fontWeight: 800, whiteSpace: 'nowrap', background: '#e0f2fe', color: '#0284c7' }}
                              >
                                ⇄ FROM {d.loan_source_station}
                              </span>
                            )}
                          </>
                        ) : d.is_disposed ? (
                          <>
                            {statusPill(d.disposition_detail || 'disposed')}
                            {d.disposed_at && <span style={{ fontSize: 10, color: 'var(--ink-soft)', whiteSpace: 'nowrap' }}>{new Date(d.disposed_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}
                          </>
                        ) : statusPill(d.status)}
                        {/* Month-boundary context: this lead was worked before and
                            the rollover sent it back to pending, from the status
                            shown. Cleared once the FRO works it again. */}
                        {!d.is_disposed && d.rollover_from_status && (
                          <span title={`Monthly reset from ${String(d.rollover_from_status).replace(/_/g, ' ')}`}
                            style={{ padding: '2px 7px', borderRadius: 999, fontSize: 8.5, fontWeight: 800, whiteSpace: 'nowrap', background: '#eef2ff', color: '#4338ca' }}>
                            ↺ {String(d.rollover_from_status).replace(/_/g, ' ')}
                          </span>
                        )}
                        </div>
                        {/* Why this lead is held back, so "why isn't this in my
                            list?" is always answerable on the row itself. */}
                        {d.suppress_reason && (
                          <span
                            title={SUPPRESS_REASON_LABELS[d.suppress_reason] || d.suppress_reason}
                            style={{
                              padding: '2px 7px', borderRadius: 999, fontSize: 8.5, fontWeight: 800, whiteSpace: 'nowrap',
                              background: d.suppress_reason === 'dnd' ? '#fee2e2' : d.is_suppressed ? '#fef3c7' : '#f1f5f9',
                              color: d.suppress_reason === 'dnd' ? '#b91c1c' : d.is_suppressed ? '#92400e' : '#64748b',
                            }}>
                            {d.suppress_reason === 'dnd' ? 'DND'
                              : d.suppress_reason === 'donated_this_month' ? 'DONATED'
                                : d.suppress_reason === 'disposed_today' ? 'DONE TODAY'
                                  : 'CLOSED'}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="fro-lead-chevron" style={{ width: isCompact ? 24 : 28, height: isCompact ? 24 : 28 }}>
                      <span className="material-symbols-outlined" style={{ fontSize: isCompact ? 15 : 17 }}>chevron_right</span>
                    </span>
                  </div>
                );
              })}
              {hasMoreRef.current ? (
                // More leads are below the fold; keep a light anchor row so the
                // scrollbar reflects the true list length and the next page loads
                // the moment this row enters view.
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 2 }}>
                  <div className="sk" style={{ height: 56, borderRadius: 'var(--radius-sm)' }} />
                  <div style={{ fontSize: 10, color: 'var(--ink-soft)', textAlign: 'center' }}>
                    Scroll for more · {listItems.length - renderedItems.length} remaining
                  </div>
                </div>
              ) : renderedItems.length > LEADS_PAGE_SIZE ? (
                <div style={{ fontSize: 10, color: 'var(--ink-soft)', textAlign: 'center', paddingTop: 4 }}>
                  All {renderedItems.length} shown
                </div>
              ) : null}
            </div>
          )}
          </div>
        </div>
        <div style={{ padding: '8px 14px', borderTop: '1px solid var(--line)', fontSize: 10, color: 'var(--ink-soft)' }}>
          {showWaLeads
            ? (() => {
                const q = searchQuery.trim();
                const matches = waLeads.filter((l) => waLeadMatchesSearch(l, q));
                const label = ({ whatsapp: 'WhatsApp', meta: 'Meta', email: 'Email', google: 'Google' })[waSource] || 'WhatsApp';
                const sourceTotal = waLeads.filter((l) => (l.source || 'whatsapp') === waSource).length;
                const shownCount = matches.filter((l) => (l.source || 'whatsapp') === waSource).length;
                return q
                  ? `Showing ${shownCount} of ${sourceTotal} ${label} lead(s) found`
                  : `Showing ${sourceTotal} ${label} lead(s)`;
              })()
            : loading
            ? 'Loading leads…'
            : isHistory
              ? `Showing ${renderedItems.length} of ${listItems.length} disposed lead(s)${searchQuery.trim() ? ' found' : ''}`
              : isOverdueTab
                ? `Showing ${renderedItems.length} of ${listItems.length} overdue lead(s)${searchQuery.trim() ? ' found' : ''}`
                : isFollowUps
                  ? `Showing ${renderedItems.length} of ${listItems.length} follow-up(s)${searchQuery.trim() ? ' found' : ''}`
                : searching
                  ? `Showing ${renderedItems.length} of ${listItems.length} lead(s) found`
                  : showHistoryFallback
                    ? `Showing ${renderedItems.length} of ${listItems.length} allotted lead(s)`
                      + (hasMoreRef.current ? ' · scroll for more' : ' · all shown')
                  : historyInlineItems.length
                    ? `Showing ${renderedItems.length} of ${listItems.length} (${visibleForLeads.length} pending + ${historyInlineItems.length} history)`
                      + (hasMoreRef.current ? ' · scroll for more' : ' · all shown')
                    : `Showing ${renderedItems.length} of ${donorAttrFiltered ? (listItems.length || total || donors.length) : (allottedTotal || total || donors.length)} allotted lead(s)`
                    + (hasMoreRef.current ? ' · scroll for more' : ' · all shown')
                    + (closedCount ? ` · ${closedCount} already worked${dataTab === 'high_tier' ? '' : ' — filter by status'}` : '')
                    + (suppressedCount ? ` \u00b7 ${suppressedCount} held back (${dataTab === 'high_tier' ? 'DND, donated, completed' : 'DND, donated this month'})` : '')
                    + (dataTab === 'high_tier' && highTierStats
                      ? ` \u00b7 batch: ${highTierStats.batch_rows} row(s) distributed`
                        + (highTierStats.duplicate_rows ? `, ${highTierStats.duplicate_rows} duplicate (same donor + NGO)` : '')
                        + ` \u2014 ${highTierStats.unique_rows} unique`
                        + (highTierStats.completed ? `, ${highTierStats.completed} completed` : '')
                        + (highTierStats.disposed_today ? `, ${highTierStats.disposed_today} done today` : '')
                      : '')}
        </div>
      </div>
    );
  }

  const detailTree = (
    <div style={embedded
      ? { position: 'absolute', inset: 0, zIndex: 1400, background: 'var(--bg)', display: 'flex', flexDirection: 'column', padding: '4px 10px 10px' }
      : { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
    <div className="detail-card" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div className="detail-split">
        {/* LEFT PANEL — merged profile + details */}
        <div className="detail-left" style={{ padding: '12px 0 12px 12px' }}>
          <div className="detail-card" style={{ flex: '1 1 0%', minHeight: 0 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {/* Profile header */}
            <div style={{ textAlign: 'center', paddingTop: 12, paddingBottom: 10, borderBottom: '1px solid var(--line)', flexShrink: 0 }}>
              <div className="detail-avatar">{initials(donor.donor_name)}</div>
              <div className="detail-name">{titleCaseName(donor.donor_name)}</div>
              <div className="fro-donor-position">
                {/^SS-/i.test(String(donor.station || '')) ? 'SS lead' : `#${index + 1} of ${total || donors.length}`}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  {donor.is_new && dataTab !== 'high_tier' && (
                    <span style={{ padding: '1px 6px', borderRadius: 4, background: '#16a34a', color: '#fff', fontSize: 9, fontWeight: 700, letterSpacing: .5 }}>NEW</span>
                  )}
                  {dataTab === 'old' && (
                    <span style={{ padding: '1px 6px', borderRadius: 4, background: '#7c3aed', color: '#fff', fontSize: 9, fontWeight: 700, letterSpacing: .5 }}>OLD</span>
                  )}
                  {/* HIGH TIER badge removed — FRO sees stack chip instead */}
                {statusPill(donor.status || 'pending')}
                {donor.rollover_from_status && (
                  <span title={`Monthly reset from ${String(donor.rollover_from_status).replace(/_/g, ' ')}${donor.rollover_at ? ' on ' + new Date(donor.rollover_at).toLocaleDateString('en-GB') : ''}`}
                    style={{ background: '#eef2ff', color: '#4338ca', padding: '1px 7px', borderRadius: 999, fontSize: 8, fontWeight: 700, border: '1px solid #c7d2fe' }}>
                    ↺ was {String(donor.rollover_from_status).replace(/_/g, ' ')}
                  </span>
                )}
                {donor.ngo_name && (
                  <span style={{ background: '#e0e7ff', color: '#4338ca', padding: '1px 7px', borderRadius: 999, fontSize: 8, fontWeight: 700 }}>{donor.ngo_names?.join(', ') || donor.ngo_name}</span>
                )}
                {/* Same rule as the list row: no station label in High Tier. */}
                {donor.station && selectedStation === 'all' && dataTab !== 'high_tier' && (
                  <span style={{ background: '#dbeafe', color: '#1d4ed8', padding: '1px 7px', borderRadius: 999, fontSize: 8, fontWeight: 700, border: '1px solid #93c5fd' }}>{donor.station}</span>
                )}
              </div>
              {(donor.donation_category || donor.donation_status_label || donor.last_donation_age_label || donor.donation_frequency_label) && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
                    {donor.donation_category && donationChip(categoryLabelWithRange(donor.donation_category), categoryTone(donor.donation_category))}
                  {donor.donation_frequency_label && donationChip(donor.donation_frequency_label, 'freq')}
                  {donor.donation_status_label && donationChip(donor.donation_status_label, donor.donation_status_label === 'Active' ? 'active' : 'inactive')}
                  {donor.last_donation_age_label && donationChip(
                    donor.last_donation_age_label === 'Date Not Available'
                      ? 'Last Donation: Date Not Available'
                      : `Last Donation: ${donor.last_donation_age_label} ago`,
                    'age',
                  )}
                  {donor.bsct_donation_category && donationChip(`BSCT: ${categoryLabelWithRange(donor.bsct_donation_category)}`, 'bsct')}
                </div>
              )}
            </div>

            {(/^SS-/i.test(String(donor.station || '')) || /-Leads$/i.test(String(donor.station || ''))) && (donor.reply_notes || donor.notes) && (() => {
              const parsed = parseLeadNotes(donor.reply_notes || donor.notes);
              const stationKey = String(donor.station || '').toLowerCase();
              const sourceKey = String(donor.lead_source || '').toLowerCase();
              const isMeta = parsed.isMeta || stationKey.includes('-meta-leads') || sourceKey.includes('meta');
              const isGoogle = stationKey.includes('-google-leads') || sourceKey.includes('google');
              const isEmail = stationKey.includes('-email-leads') || sourceKey.includes('email');
              const isForm = isMeta || isGoogle;
              // Forms show the chosen answer only; WhatsApp keeps the latest
              // reply plus the earlier ones.
              const lines = parsed.message.split('\n').map((x) => x.trim()).filter(Boolean);
              const latest = isForm ? parsed.message : (lines[lines.length - 1] || '');
              const earlier = isForm ? [] : lines.slice(0, -1);
              const label = isMeta
                ? 'Meta form answer'
                : isGoogle
                  ? 'Google lead answer'
                  : isEmail
                    ? 'Email reply'
                    : 'WhatsApp reply';
              const receivedText = donor.received_at
                ? new Date(donor.received_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                : '';
              return (
                <div style={{ margin: '8px 12px 0', padding: '9px 11px', borderRadius: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', fontSize: 11.5, lineHeight: 1.45 }}>
                  <div style={{ fontSize: 9.5, fontWeight: 800, letterSpacing: .4, textTransform: 'uppercase', marginBottom: 3, opacity: .8 }}>
                    {label}{earlier.length ? ' · latest' : ''}
                  </div>
                  <div style={{ fontWeight: 700, whiteSpace: 'pre-wrap' }}>{latest || 'No answer captured'}</div>
                  {(donor.campaign || receivedText) && (
                    <div style={{ marginTop: 5, fontSize: 10, opacity: .8, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {donor.campaign && <span title={donor.campaign}>Campaign: {donor.campaign}</span>}
                      {receivedText && <span>Received: {receivedText}</span>}
                    </div>
                  )}
                  {earlier.length > 0 && (
                    <div style={{ marginTop: 4, fontSize: 10.5, opacity: .65 }}>
                      Earlier: {earlier.join(' · ')}
                    </div>
                  )}
                </div>
              );
            })()}

            {donor.is_loaned_in && (
              <div style={{ margin: '8px 12px 0', padding: '8px 10px', borderRadius: 10, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: 11.5, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <span className="material-symbols-outlined" style={{ fontSize: 15 }}>swap_horiz</span>
                <span>
                  <b>Temporarily lent from {donor.loan_source_station}</b>
                  {donor.loan_expires_at ? ` · until ${new Date(donor.loan_expires_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}.
                  {' '}Your calls and dispositions are credited to you; the lead returns to the source station when the loan ends.
                </span>
              </div>
            )}

            {/* Unified Call + WhatsApp action bar (merged, responsive) */}
            <div style={{ margin: '10px 12px', borderRadius: 12, overflow: 'hidden', display: 'flex', flexDirection: isMobile ? 'column' : 'row' }}>
              {isOnCall && activeCall?.donorId === donor.id ? (
                <button onClick={(e) => { e.stopPropagation(); endCall() }} disabled={saving}
                  style={{ flex: 1, width: '100%', padding: '10px 14px', border: 'none', background: 'linear-gradient(135deg, #fef2f2 0%, #fee2e2 100%)', cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? .5 : 1, display: 'flex', alignItems: 'center', gap: 8, transition: 'all .15s' }}>
                  <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16, color: '#fff' }}>call_end</span>
                  </div>
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div style={{ fontSize: 10, color: '#991b1b', fontWeight: 500 }}>On Call</div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#dc2626', fontVariantNumeric: 'tabular-nums' }}>{callFmt(todayStats?.totalSeconds || 0)}</div>
                  </div>
                </button>
              ) : (
                <div style={{ flex: 1, width: '100%', padding: '10px 14px', background: 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)', display: 'flex', alignItems: 'center', gap: 8, transition: 'all .15s' }}>
                  <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#16a34a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 16, color: '#fff' }}>call</span>
                  </div>
                  <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}>
                    <div style={{ fontSize: 10, color: '#166534', fontWeight: 500 }}>Call</div>
                    <div style={{ fontSize: 11, color: '#15803d', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{donor.donor_mobile || 'No number'}</div>
                  </div>
                  {donor.donor_mobile && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openLeadWhatsApp(
                          navigate,
                          { station: donor.station, ngoId: donor.ngo_id, mobile: donor.donor_mobile, donorName: donor.donor_name },
                          (msg) => toast(msg, 'error'),
                          (msg) => toast(msg, 'info'),
                        );
                      }}
                      title="Chat on WhatsApp"
                      aria-label="Chat on WhatsApp"
                      style={{ flexShrink: 0, width: 32, height: 32, borderRadius: '50%', border: 'none', background: '#25D366', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="#fff"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                    </button>
                  )}
                </div>
              )}
            </div>
            {/* Fields */}
            <div className="detail-info-panel" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="detail-field-row">
                <div className="fld">
                  <label>City</label>
                  <div>{donor.donor_city || 'NA'}</div>
                </div>
              </div>
              <div className="detail-field-row">
                <div className="fld">
                  <label>Donor Type {donorTypeSaving && <span style={{ fontSize: 8, opacity: .5 }}>saving…</span>}</label>
                  <select value={donor.donor_type || ''} onChange={handleDonorTypeChange} disabled={donorTypeSaving}>
                    <option value="">— Select —</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="half_yearly">Half-Yearly</option>
                    <option value="yearly">Yearly</option>
                    <option value="one_time">One Time</option>
                  </select>
                  {showDonationPrompt && (
                    <div style={{ marginTop: 8, background: '#f0fdf4', borderRadius: 8, border: '1px solid #bbf7d0', overflow: 'hidden' }}>
                      {!donationEntering ? (
                        <div style={{ padding: '8px 10px' }}>
                          <div style={{ fontSize: 10, fontWeight: 600, color: '#166534', marginBottom: 5 }}>
                            Has this donor donated?
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button onClick={handleDonationYes}
                              style={{ padding: '5px 16px', border: 'none', borderRadius: 5, background: '#16a34a', color: '#fff', fontSize: 10, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' }}>
                              Yes
                            </button>
                            <button onClick={handleDonationNo}
                              style={{ padding: '5px 16px', border: '1px solid var(--line)', borderRadius: 5, background: '#fff', color: 'var(--ink)', fontSize: 10, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
                              No
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ padding: '8px 10px' }}>
                          <div style={{ fontSize: 10, fontWeight: 600, color: '#166534', marginBottom: 6 }}>
                            Donation Details
                          </div>
                          <div className="detail-field-row" style={{ marginBottom: 4 }}>
                            <div className="fld">
                              <label>Amount (₹)</label>
                              <input type="number" min="0" placeholder="e.g. 5000"
                                value={donationAmt} onChange={e => setDonationAmt(e.target.value)}
                                style={{ width: '100%', boxSizing: 'border-box' }} />
                            </div>
                            <div className="fld">
                              <label>Date</label>
                              <input type="date" value={donationDt} onChange={e => setDonationDt(e.target.value)}
                                style={{ width: '100%', boxSizing: 'border-box' }} />
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button onClick={handleDonationSave} disabled={donationSaving || !donationAmt || !donationDt}
                              style={{ flex: 1, padding: '6px 14px', border: 'none', borderRadius: 5, background: '#16a34a', color: '#fff', fontSize: 10, fontWeight: 700, fontFamily: 'inherit', cursor: donationSaving || !donationAmt || !donationDt ? 'not-allowed' : 'pointer', opacity: donationSaving || !donationAmt || !donationDt ? 0.5 : 1 }}>
                              {donationSaving ? 'Saving...' : 'Save Donation'}
                            </button>
                            {!donationSaving && (
                              <button onClick={() => setDonationEntering(false)}
                                style={{ padding: '5px 10px', border: '1px solid var(--line)', borderRadius: 5, background: '#fff', fontSize: 10, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
                                Back
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="detail-field-row">
                <div className="fld">
                  <label>Email</label>
                  <div style={{ fontStyle: donor.donor_email ? 'normal' : 'italic', color: donor.donor_email ? 'inherit' : 'var(--ink-soft)' }}>{donor.donor_email || 'No email'}</div>
                </div>
              </div>
              <div className="detail-field-row">
                <div className="fld">
                  <label>Donations</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'stretch' }}>
                    {donationLoading ? (
                      <div style={{ fontSize: 10, color: 'var(--ink-soft)' }}>Loading...</div>
                    ) : donations.length === 0 ? (
                      <div style={{ fontSize: 10, color: 'var(--ink-soft)', fontStyle: 'italic' }}>No donations yet</div>
                    ) : (
                      <>
                        {donations.slice(0, 6).map((d, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 10, padding: '2px 0', borderBottom: '1px dashed var(--line)' }}>
                            <span style={{ flexShrink: 0 }}>{d.date ? new Date(d.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</span>
                            <span style={{ fontWeight: 600, marginLeft: 'auto' }}>₹{Number(d.amount || 0).toLocaleString('en-IN')}</span>
                            <span className={`bento-pill ${d.status === 'verified' ? 'bento-pill-green' : d.status === 'rejected' ? 'bento-pill-red' : 'bento-pill-yellow'}`} style={{ fontSize: 8, padding: '1px 6px' }}>{d.status || '—'}</span>
                          </div>
                        ))}
                        <button onClick={openDonationModal}
                          style={{ marginTop: 4, alignSelf: 'flex-start', padding: '4px 12px', border: 'none', borderRadius: 5, background: 'var(--sage)', color: '#fff', fontSize: 9, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer' }}>
                          View All {donations.length > 6 ? `(${donations.length})` : ''}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="detail-field-row">
                <div className="fld">
                  <label>Address</label>
                  <div style={{ fontStyle: detail?.donor_address ? 'normal' : 'italic', color: detail?.donor_address ? 'inherit' : 'var(--ink-soft)' }}>{detail?.donor_address || donor.donor_address || 'No address'}</div>
                </div>
              </div>
              {donor.donor_pan && (
                <div className="detail-field-row">
                  <div className="fld">
                    <label>PAN</label>
                    <div>{donor.donor_pan}</div>
                  </div>
                </div>
              )}
              {donor.donor_dob && (
                <div className="detail-field-row">
                  <div className="fld">
                    <label>DOB</label>
                    <div>{donor.donor_dob}</div>
                  </div>
                </div>
              )}
            </div>

            {/* Status block */}
            {nextSchedule && !nextSchedule.is_completed && (
              <div className="detail-status-block" style={{
                background: new Date(nextSchedule.scheduled_at) < new Date() ? 'var(--md-error-container, #fef2f2)' : '#e0f2fe',
                color: new Date(nextSchedule.scheduled_at) < new Date() ? 'var(--md-error, #dc2626)' : '#0284c7',
                flexShrink: 0, marginTop: 8,
              }}>
                <span className="material-symbols-outlined" style={{ fontSize: 14 }}>{new Date(nextSchedule.scheduled_at) < new Date() ? 'warning' : 'schedule'}</span>
                {new Date(nextSchedule.scheduled_at) < new Date() ? 'Overdue schedule' : 'Next: ' + new Date(nextSchedule.scheduled_at).toLocaleString()}
              </div>
            )}
            {donor.status === 'payment_rejected' && (
              <div className="detail-status-block" style={{ background: 'var(--md-error-container, #fef2f2)', color: 'var(--md-error, #dc2626)', flexShrink: 0, marginTop: 8 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 14 }}>error</span>
                Payment rejected by Accounts
              </div>
            )}
          </div>
          </div>
        </div>

        {/* MIDDLE PANEL — Connection Status first (filters live on the MY LEADS list) */}
        <div className="fro-mid-connection" style={{ paddingTop: 6 }}>
          {message && (
            <div className={`detail-message ${message.type}`}>
              <span className="material-symbols-outlined" style={{ fontSize: 14 }}>{message.type === 'error' ? 'error' : 'check_circle'}</span>
              {message.text}
            </div>
          )}
          {/* Connection Status card */}
          <div className="detail-card" style={{ flex: 1, minHeight: 0 }}>
            {donor.has_donated_current_month ? (
              <DonationDoneStamp donor={donor} />
            ) : (
            <>
            <div className="detail-card-head">Connection Status</div>
            <div className="detail-card-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="detail-dropdown-row">
                <div className="dd">
                  <label>Connected</label>
                  <DispositionDropdown
                    options={CONNECTED_QUICK}
                    value={selected !== null && effCategory === 'connected' ? selected : ''}
                    onChange={id => { if (id) handleDropdownChange(id, 'connected'); }}
                    tone={selected !== null && effCategory === 'connected' ? 'green' : null}
                  />
                </div>
                <div className="dd">
                  <label>Not Connected</label>
                  <DispositionDropdown
                    options={NOT_CONNECTED_QUICK}
                    value={selected !== null && effCategory === 'not_connected' ? selected : ''}
                    onChange={id => { if (id) handleDropdownChange(id, 'not_connected'); }}
                    tone={selected !== null && effCategory === 'not_connected' ? 'red' : null}
                  />
                </div>
              </div>

              {SCHEDULE_DATE_TYPES.has(selected) && (
                <>
                  <div className="detail-field-row">
                    <div className="fld">
                      <label>Follow Up Date</label>
                        <DatePicker value={scheduledDate} onChange={e => { setScheduledDate(e.target.value); setDateConfirmed(true); }} placeholder="Select date" min={(() => { const t = new Date(); t.setDate(t.getDate() + 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })()} />
                    </div>
                  </div>
                  {dateConfirmed && (
                    <div className="detail-field-row">
                      <div className="fld">
                        <label>Follow Up Time</label>
                        <TimePicker value={scheduledTime} onChange={e => setScheduledTime(e.target.value)} placeholder="Select time" />
                      </div>
                    </div>
                  )}
                </>
              )}

              {SCHEDULE_TIME_TYPES.has(selected) && (
                <div className="detail-field-row">
                  <div className="fld">
                    <label>Callback Time (Today)</label>
                    <TimePicker value={callbackTime} onChange={e => setCallbackTime(e.target.value)} placeholder="Select time" />
                  </div>
                </div>
              )}

              {selected === 'done' && (
                <div className="detail-field-row">
                  <div className="fld">
                    <label>Amount Collected</label>
                    <input type="number" min="0" value={leadAmount}
                      onChange={e => setLeadAmount(e.target.value)} placeholder="e.g. 5000" />
                  </div>
                </div>
              )}

              {selected === 'lead_done' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div className="detail-field-row">
                    <div className="fld">
                      <label>Project</label>
                      <select value={projectName} onChange={e => setProjectName(e.target.value)}>
                        <option value="">— Select Project —</option>
                        {PROJECTS.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="detail-field-row">
                    <div className="fld">
                      <label>Amount Collected</label>
                      <input type="number" min="0" value={leadAmount}
                        onChange={e => setLeadAmount(e.target.value)} placeholder="e.g. 5000" />
                    </div>
                  </div>
                  <div className="detail-field-row">
                    <div className="fld">
                      <label>Screenshot / Proof image</label>
                      <label htmlFor="ss-input" className="ss-upload" onPaste={handlePasteScreenshot}
                        title="Upload a file or paste an image (Ctrl+V)">
                        {screenshotPreview ? (
                          <div style={{ position: 'relative' }}>
                            <img src={screenshotPreview} alt="preview" className="ss-preview"
                              onClick={e => { e.preventDefault(); window.open(screenshotPreview, '_blank'); }} />
                            <span className="ss-remove"
                              onClick={e => { e.preventDefault(); setLeadScreenshot(null); setScreenshotPreview(null); document.getElementById('ss-input').value = ''; }}>close</span>
                          </div>
                        ) : (
                          <div className="ss-placeholder">
                            <span className="material-symbols-outlined">upload</span>
                            <span>Upload or paste (Ctrl+V)</span>
                          </div>
                        )}
                      </label>
                      <input id="ss-input" type="file" accept="image/*" onChange={handleScreenshotChange} onPaste={handlePasteScreenshot} />
                    </div>
                  </div>
                  <div className="detail-field-row">
                    <div className="fld">
                      <label>UPI Transaction ID {ocrLoading && <span style={{fontSize:9,color:'var(--md-outline)',marginLeft:4}}>OCR…</span>}</label>
                      <input type="text" value={upiTransactionId} onChange={e => setUpiTransactionId(e.target.value)} placeholder="Auto-detected from screenshot" />
                    </div>
                    <div className="fld">
                      <label>Transaction Date/Time</label>
                      <input type="datetime-local" value={transactionDatetime} onChange={e => setTransactionDatetime(e.target.value)} />
                    </div>
                  </div>
                  {ocrFromName && (
                    <div className="detail-field-row">
                      <div className="fld">
                        <label>Detected From Name</label>
                        <input type="text" value={ocrFromName} onChange={e => setOcrFromName(e.target.value)} placeholder="Auto-detected from screenshot" style={{color:'var(--md-outline)',fontStyle:'italic'}} readOnly />
                      </div>
                    </div>
                  )}
                  <div className="detail-field-row">
                    <div className="fld">
                      <label>Address</label>
                      <input type="text" value={leadAddress} onChange={e => setLeadAddress(e.target.value)} placeholder="Donor address" />
                    </div>
                  </div>
                  <div className="detail-field-row">
                    <div className="fld">
                      <label>PAN</label>
                      <input type="text" value={leadPan} onChange={e => {
                        const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                        setLeadPan(v);
                        if (v.length === 0) {
                          setPanError('');
                        } else if (!PAN_REGEX.test(v) && v.length === 10) {
                          setPanError('Invalid PAN — use format: ABCDE1234F');
                        } else if (v.length > 0 && v.length < 10) {
                          setPanError('PAN must be 10 characters');
                        } else {
                          setPanError('');
                        }
                      }} placeholder="e.g. ABCDE1234F" maxLength={10} style={{ borderColor: panError ? '#dc2626' : undefined }} />
                      {leadPan.length > 0 && panError && <span style={{ fontSize: 9, color: '#dc2626', marginTop: 1, display: 'block' }}>{panError}</span>}
                    </div>
                    <div className="fld">
                      <label>DOB</label>
                      <input type="date" value={leadDob} onChange={e => setLeadDob(e.target.value)} />
                    </div>
                  </div>
                </div>
              )}

              {/* Remark — available for every disposition so the FRO can always note why */}
              {selected && (
                <>
                  <div className="detail-field-row">
                    <div className="fld">
                      <button onClick={() => setShowRemark(!showRemark)}
                        style={{ padding:'6px 14px', border:`1px solid ${showRemark ? 'var(--sage)' : (remarkError ? '#dc2626' : 'var(--line)')}`, borderRadius:6, background: showRemark ? 'var(--sage)' : '#fff', color: showRemark ? '#fff' : 'var(--ink)', fontSize:10, fontWeight:700, fontFamily:'inherit', cursor:'pointer', transition:'all .12s' }}>
                        {showRemark ? 'Hide Remark' : 'Add Remark'}
                      </button>
                    </div>
                  </div>
                  {showRemark && (
                    <div className="detail-field-row">
                      <div className="fld">
                        <textarea value={leadRemark} onChange={e => { setLeadRemark(e.target.value); setRemarkError(false); }} rows={2} placeholder="Enter remark..." style={{ width:'100%', padding:'6px 8px', border:`1px solid ${remarkError ? '#dc2626' : 'var(--line)'}`, borderRadius:6, fontSize:11, fontFamily:'inherit', resize:'vertical', boxSizing:'border-box' }} />
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Notes */}
              <div className="detail-notes">
                <label style={{ display: 'block', fontSize: 9, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 3 }}>Notes</label>
                <textarea value={notes} onChange={e => { setNotes(e.target.value); setRemarkError(false); }} rows={2} placeholder="Add notes here..." style={{ border: remarkError ? '1px solid #dc2626' : undefined }} />
              </div>

              {/* Remarks & Notes — every saved remark/note for this donor, all time */}
              {remarks.length > 0 && (
                <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10, paddingBottom: 4 }}>
                  <label style={{ display: 'block', fontSize: 9, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 6 }}>Remarks &amp; Notes ({remarks.length})</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {remarks.slice(0, showAllRemarks ? remarks.length : 5).map(r => (
                      <div key={r.id} style={{ background: '#f8fafc', border: '1px solid var(--line)', borderRadius: 6, padding: '6px 8px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                          <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--ink)', textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dispLabel(r)}</span>
                          <span style={{ fontSize: 9, color: 'var(--ink-soft)', flexShrink: 0 }}>{formatTime(logDate(r))}</span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--ink)', marginTop: 2, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{r.remark || r.notes}</div>
                      </div>
                    ))}
                    {remarks.length > 5 && (
                      <div style={{ textAlign: 'center', padding: '4px 0 0' }}>
                        <button onClick={() => setShowAllRemarks(s => !s)}
                          style={{ padding: '4px 12px', border: '1px solid var(--line)', borderRadius: 6, background: 'transparent', fontSize: 10, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', color: 'var(--sage)' }}>
                          {showAllRemarks ? 'Show Less' : `Show All ${remarks.length} Remarks`}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            </>
            )}
          </div>
        </div>

        {/* RIGHT PANEL — Timeline (20%) */}
        <div className="detail-right" style={{ padding: '12px 12px 12px 0' }}>
          {/* Timeline card */}
          <div className="detail-card" style={{ flex: 1, minHeight: 0 }}>
            <div className="detail-card-head">
              <span>CRM Timeline</span>
              {totalCollected > 0 && <span style={{ color: 'var(--sage)', fontSize: 10 }}>₹{totalCollected.toLocaleString('en-IN')}</span>}
            </div>
            <div className="detail-card-scroll">
              {detailLoading ? (
                <div className="empty-timeline">Loading...</div>
              ) : logs.length === 0 ? (
                <div className="empty-timeline">No activity yet.</div>
              ) : (
                <div className="detail-timeline-list">
                  {logs.slice(0, showAllLogs ? logs.length : 12).map(log => {
                    const isDisp = log.action === 'disposition';
                    const cat = log.disposition_category;
                    const icon = timelineIcon(log);
                    const connected = isDisp && cat === 'connected';
                    const lbl = isDisp ? (findDisp(log.disposition_detail)?.label || String(log.disposition_detail || '').replace(/_/g, ' ') || '') : (log.action === 'month_reset' ? 'Monthly reset' : log.action.replace(/_/g, ' '));
                    const bg = isDisp ? (connected ? '#f0fdf4' : '#fef2f2') : 'var(--bg)';
                    return (
                      <div key={log.id} className="detail-timeline-item" style={{ background: bg }}>
                        <span className="material-symbols-outlined" style={{ fontSize: 12, color: connected ? 'var(--sage)' : 'var(--md-error, #dc2626)', flexShrink: 0, marginTop: 1 }}>{icon}</span>
                        <div className="tl-info">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                            <span className="tl-lbl">{lbl}</span>
                            <span className="tl-time">{formatTime(logDate(log))}</span>
                          </div>
                          {(log.remark || log.notes) && <div className="tl-note">{log.remark || log.notes}</div>}
                          {log.amount_collected != null && <div className="tl-note" style={{ color: 'var(--sage)', fontWeight: 600 }}>₹{Number(log.amount_collected).toLocaleString('en-IN')}</div>}
                          {isCollectionLog(log) && log.fro_worker_name && (
                            <div className="tl-note" style={{ color: 'var(--ink-soft)', fontSize: 9 }}>Collected by {log.fro_worker_name}</div>
                          )}
                          {log.disposition_detail === 'lead_done' && (
                            <span style={{ fontSize: 8, fontWeight: 700, background: 'var(--md-tertiary-fixed, #e0e7ff)', padding: '1px 4px', borderRadius: 2, textTransform: 'uppercase', display: 'inline-block', marginTop: 1 }}>
                              {log.accounts_status === 'verified' ? 'Verified' : log.accounts_status === 'rejected' ? 'Rejected' : 'Pending'}
                            </span>
                          )}
                          {log.disposition_detail === 'done' && (
                            <span style={{ fontSize: 8, fontWeight: 700, background: '#f0fdf4', color: 'var(--sage)', padding: '1px 4px', borderRadius: 2, textTransform: 'uppercase', display: 'inline-block', marginTop: 1 }}>Collected</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {logs.length > 12 && (
                    <div style={{ textAlign: 'center', padding: '8px 0' }}>
                      <button onClick={() => setShowAllLogs(s => !s)}
                        style={{ padding: '5px 14px', border: '1px solid var(--line)', borderRadius: 6, background: 'transparent', fontSize: 10, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', color: 'var(--sage)' }}>
                        {showAllLogs ? `Show Less` : `View All ${logs.length} Logs`}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>

    <div className="fro-action-bar">
      <button className="btn-prev" disabled={saving} onClick={() => {
        const hadUnsaved = !!selected;
        endDonorView(isOnCall && activeCall?.donorId === donor?.id);
        resetFormState();
        setResumeTo(null);
        setReturnToDonor(null);
        setExternalDonor(null);
        setShowConfirmPrev(false);
        setActiveDonor(null);
        if (hadUnsaved) setMessage({ type: 'info', text: 'Disposition not saved — select again and log it.' });
      }}>
        <span className="material-symbols-outlined" style={{ fontSize: 14 }}>format_list_bulleted</span> Back to List
      </button>

      <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', paddingRight: 4 }}>
        {isOnCall && activeCall?.donorId === donor?.id ? (
          <button onClick={endCall} disabled={saving} className="fro-btn-end-call" style={saving ? { opacity: .5, cursor: 'not-allowed' } : undefined}>
            <span className="fro-pulse-dot" />
            End Call
          </button>
        ) : (
          <span className="fro-btn-call" style={{ opacity: .55, cursor: 'default', pointerEvents: 'none' }}>
            <span className="material-symbols-outlined" style={{ fontSize: 14 }}>call</span>
            Call Now
          </span>
        )}

        <button className="btn-next"
          disabled={saving || !selected}
          onClick={() => { endDonorView(isOnCall); handleSave() }}>
          {saving ? 'Saving...' : selected ? (
            <><span className="material-symbols-outlined" style={{ fontSize: 13 }}>check</span> Log {findDisp(selected)?.label || selected}</>
          ) : (
            <><span className="material-symbols-outlined" style={{ fontSize: 13 }}>check</span> Save & Back to List</>
          )}
        </button>
      </div>
    </div>

    {/* Donation Modal */}
    {showDonationModal && (
      <div style={{ position: 'fixed', inset: 0, zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,.4)' }} onClick={() => setShowDonationModal(false)}>
        <div style={{ background: '#fff', borderRadius: 12, width: isMobile ? 'calc(100vw - 32px)' : 520, maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 8px 32px rgba(0,0,0,.15)' }} onClick={e => e.stopPropagation()}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: '1px solid var(--line)' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Donations — {donor.donor_name}</span>
            <span className="material-symbols-outlined" style={{ fontSize: 18, cursor: 'pointer', color: 'var(--ink-soft)' }} onClick={() => setShowDonationModal(false)}>close</span>
          </div>
          <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--line)', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--ink-soft)', whiteSpace: 'nowrap' }}>Show:</span>
            {['all', 'monthly', 'yearly'].map(f => (
              <button key={f} onClick={() => handleDonationFilterChange(f)}
                style={{ padding: '4px 10px', border: `1px solid ${donationFilter === f ? 'var(--sage)' : 'var(--line)'}`, borderRadius: 6, background: donationFilter === f ? 'var(--sage)' : '#fff', color: donationFilter === f ? '#fff' : 'var(--ink)', fontSize: 10, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', transition: 'all .12s' }}>
                {f === 'all' ? 'All' : f === 'monthly' ? 'Monthly' : 'Yearly'}
              </button>
            ))}
            <select value={donationFilter.startsWith('year_') ? donationFilter : ''} onChange={e => handleDonationFilterChange(e.target.value)}
              style={{ padding: '4px 8px', border: `1px solid ${donationFilter.startsWith('year_') ? 'var(--sage)' : 'var(--line)'}`, borderRadius: 6, background: '#fff', fontSize: 10, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
              <option value="">Year…</option>
              {allYears.map(y => <option key={y} value={`year_${y}`}>{y}</option>)}
            </select>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
            {!donationLoading && (
              <div style={{ padding: '0 0 8px', fontSize: 10, fontWeight: 600, color: 'var(--ink-soft)' }}>
                {visibleDonations.length} {visibleDonations.length === 1 ? 'receipt' : 'receipts'}
              </div>
            )}
            {donationLoading ? (
              <div style={{ textAlign: 'center', padding: 20, fontSize: 11, color: 'var(--ink-soft)' }}>Loading...</div>
            ) : visibleDonations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 20, fontSize: 11, color: 'var(--ink-soft)' }}>No donations for this period.</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--line)' }}>
                    <th style={{ textAlign: 'left', padding: '5px 6px', fontSize: 9, fontWeight: 600, textTransform: 'uppercase', color: 'var(--ink-soft)' }}>Date</th>
                    <th style={{ textAlign: 'left', padding: '5px 6px', fontSize: 9, fontWeight: 600, textTransform: 'uppercase', color: 'var(--ink-soft)' }}>Amount</th>
                    <th style={{ textAlign: 'left', padding: '5px 6px', fontSize: 9, fontWeight: 600, textTransform: 'uppercase', color: 'var(--ink-soft)' }}>Mode</th>
                    <th style={{ textAlign: 'left', padding: '5px 6px', fontSize: 9, fontWeight: 600, textTransform: 'uppercase', color: 'var(--ink-soft)' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleDonations.map((d, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td style={{ padding: '5px 6px' }}>{d.date ? new Date(d.date).toLocaleDateString('en-GB') : '—'}</td>
                      <td style={{ padding: '5px 6px', fontWeight: 600 }}>₹{Number(d.amount || 0).toLocaleString('en-IN')}</td>
                      <td style={{ padding: '5px 6px' }}>{d.mode || '—'}</td>
                      <td style={{ padding: '5px 6px' }}><span className={`bento-pill ${d.status === 'verified' ? 'bento-pill-green' : d.status === 'rejected' ? 'bento-pill-red' : 'bento-pill-yellow'}`}>{d.status || '—'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div style={{ padding: '10px 16px', borderTop: '1px solid var(--line)', textAlign: 'right', fontSize: 10, color: 'var(--ink-soft)' }}>
            Total: ₹{Math.round(visibleDonations.reduce((s, d) => s + Number(d.amount || 0), 0)).toLocaleString('en-IN')}
          </div>
        </div>
      </div>
    )}
    {showConfirmPrev && (
      <div className="modal-overlay" onClick={() => setShowConfirmPrev(false)}>
        <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 380 }}>
          <div className="modal-body" style={{ textAlign: 'center', padding: '24px 22px' }}>
            <span className="material-symbols-outlined" style={{ fontSize: 36, color: '#f59e0b' }}>warning</span>
            <h3 style={{ margin: '10px 0 4px', fontSize: 15, fontWeight: 700 }}>Discard Disposition?</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-soft)' }}>You have an unsaved disposition selection. Changing leads will discard it.</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 18 }}>
              <button className="btn" onClick={() => setShowConfirmPrev(false)}
                style={{ padding: '8px 20px', borderRadius: 6, fontSize: 12, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>
                Cancel
              </button>
              <button className="btn" onClick={() => { setShowConfirmPrev(false); prevActionRef.current?.(); }}
                style={{ padding: '8px 20px', borderRadius: 6, fontSize: 12, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', background: '#dc2626', color: '#fff', border: 'none' }}>
                Discard
              </button>
            </div>
          </div>
        </div>
      </div>
    )}
    </div>
  );
  if (embedded && portalEl) return createPortal(detailTree, portalEl);
  return detailTree;
}
