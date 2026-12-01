// ── UTILITY ───────────────────────────────────────────────────
function escHtml(str) {
  if (str == null) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
 
// ══════════════════════════════════════════════════════════════
// RESILIENT QUERY HELPER
// FIX: every loadRequests()-style function across the app used to do
// `const {data} = await db.from(...)` and threw the `error` away. Supabase
// never throws on a failed SELECT — it resolves with `{data: null, error}`.
// So any transient failure (RLS/header hiccup, a cold connection from
// Supabase's pooler after idle, a brief network blip, a PostgREST timeout)
// silently rendered as "zero rows" with no console message and no retry.
// The ONLY recovery mechanism was a manual page refresh, which is exactly
// the "have to refresh 100 times" symptom. This wraps a query with logging,
// a visible toast if it never recovers, and automatic retry with backoff —
// `queryFn` must be a function that returns a FRESH query builder each call
// (a Supabase query builder is single-use once awaited, so retrying
// requires re-invoking `() => db.from(...)`, not re-awaiting the same one).
// ══════════════════════════════════════════════════════════════
async function dbFetch(queryFn, label = 'data', { retries = 2, retryDelayMs = 500 } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let data, error;
    try {
      ({ data, error } = await queryFn());
    } catch (e) {
      error = e;
    }
    if (!error) return data || [];
    lastError = error;
    console.error(`[dbFetch] "${label}" failed (attempt ${attempt + 1}/${retries + 1}):`, error.message || error, error);
    if (attempt < retries) await new Promise(r => setTimeout(r, retryDelayMs * (attempt + 1)));
  }
  console.error(`[dbFetch] "${label}" gave up after ${retries + 1} attempts.`, lastError);
  if (typeof showToast === 'function') {
    showToast(`Couldn't load ${label}: ${lastError?.message || 'unknown error'} — check console`, 'error');
  }
  return [];
}
window.dbFetch = dbFetch;
 
// ── MONOCHROME EMOJI / ICON REPLACER ─────────────────────────
// Replaces common inline emoji characters in text nodes with simple
// monochrome inline SVGs so the UI looks professional and consistent
// across platforms. Runs on DOMContentLoaded and is intentionally
// conservative — unmapped characters are left alone.
(function(){
  const EMOJI_MAP = {
    '⬇': '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M12 16.5a1 1 0 0 1-.7-.3l-4-4a1 1 0 1 1 1.4-1.4L11 12.58V3a1 1 0 1 1 2 0v9.59l2.3-2.3a1 1 0 0 1 1.4 1.42l-4 4a1 1 0 0 1-.7.29z" fill="currentColor"/></svg>',
    '⏳': '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M6 2h12v2l-2 2v1a6 6 0 0 1-4 5.66V18a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-4.34A6 6 0 0 1 4 7V6L2 4V2h4zm2 4v1a4 4 0 0 0 2 3.46V11a1 1 0 0 0 2 0v-.54A4 4 0 0 0 16 7V6H8z" fill="currentColor"/></svg>',
    '→': '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M12 4l1.41 1.41L8.83 10H20v2H8.83l4.58 4.59L12 18l-8-8 8-8z" fill="currentColor"/></svg>',
    '🔍': '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M15.5 14h-.79l-.28-.27A6.5 6.5 0 1 0 14 15.5l.27.28v.79L20 21.49 21.49 20l-5.99-6zM6.5 11a4.5 4.5 0 1 1 9 0 4.5 4.5 0 0 1-9 0z" fill="currentColor"/></svg>',
    '📎': '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M7 13a5 5 0 0 0 7 0l3-3a3 3 0 0 0-4.24-4.24l-3 3a1 1 0 1 0 1.41 1.41l3-3A1 1 0 0 1 16 7.59l-3 3a3 3 0 0 1-4.24-4.24l5-5A5 5 0 1 1 19 8l-3 3a7 7 0 1 1-9.9-9.9l5 5A9 9 0 1 0 20 11l3-3A11 11 0 1 1 4 20l3-3z" fill="currentColor"/></svg>',
    '✅': '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M9 16.2l-3.5-3.5L4 14.2 9 19l12-12-1.5-1.5L9 16.2z" fill="currentColor"/></svg>',
    '✖': '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><path d="M18.3 5.71L12 12l6.3 6.29-1.41 1.41L10.59 13.41 4.29 19.71 2.88 18.3 9.17 12 2.88 5.71 4.29 4.3 10.59 10.59 16.88 4.3z" fill="currentColor"/></svg>'
  };
 
  function buildEmojiRegex(keys){
    const esc = k => k.replace(/[.*+?^${}()|[\\]\\]/g,'\\$&');
    const joined = keys.map(esc).join('|');
    return new RegExp('(' + joined + ')','g');
  }
 
  function replaceEmojiNodes(){
    if (!document.body) return;
    const keys = Object.keys(EMOJI_MAP);
    if (!keys.length) return;
    const re = buildEmojiRegex(keys);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    const nodes = [];
    let n;
    while(n = walker.nextNode()){
      if (re.test(n.nodeValue)) nodes.push(n);
    }
    nodes.forEach(tn => {
      const parts = tn.nodeValue.split(re);
      const html = parts.map(p => EMOJI_MAP[p] || escHtml(p)).join('');
      const span = document.createElement('span');
      span.className = 'mono-emoji-replaced';
      span.innerHTML = html;
      tn.parentNode.replaceChild(span, tn);
    });
  }
 
  // Add a tiny stylesheet to ensure SVGs are monochrome and align nicely
  function injectStyle(){
    try{
      const css = '.mono-emoji-replaced svg{width:1em;height:1em;vertical-align:middle;fill:currentColor;display:inline-block;margin:0 .18em 0 .06em} .mono-emoji-replaced{line-height:1}';
      const s = document.createElement('style'); s.setAttribute('data-generated','mono-emoji'); s.appendChild(document.createTextNode(css));
      document.head && document.head.appendChild(s);
    }catch(e){/*noop*/}
  }
 
  document.addEventListener('DOMContentLoaded', function(){ injectStyle(); try{ replaceEmojiNodes(); }catch(e){ console.warn('emoji replacer error', e); } });
})();
 
 
// ══════════════════════════════════════════════════════════════
// SAFE FILE REGISTRY — eliminates base64-in-HTML-attribute bugs
// All large file URLs are stored here; buttons reference by index only.
// ══════════════════════════════════════════════════════════════
const _fileRegistry = [];
 
// ══════════════════════════════════════════════════════════════
// APPROVAL ROUTING — CLEARANCE  vs.  QUOTE APPROVAL
//
// Every request has TWO separate approver roles, resolved completely
// independently of each other, both fully configurable from Master Admin
// (Master → Approval Routing) — nothing here should ever require a
// per-request manual pick as normal operation:
//
//   'clearance' — grants initial requirement clearance
//                 (pending_initial_pm_approval). Lands in
//                 procurement_requests.initial_approver_id.
//   'quote'     — owns final quote approval. Lands in
//                 procurement_requests.assigned_pm_id.
//
// Both roles share the exact same 3-tier admin-configured chain, resolved
// by resolveRoutedApprover(projectId, requestFor, discipline, approvalType):
//
//   1. Routing Group override (routing_overrides) — a project tagged with a
//      named group (Projects page) gets a manager PER APPROVAL TYPE for
//      that group (Master → Approval Routing → Project Routing Groups now
//      has a Clearance column, a Quote Approval column, AND a Director
//      Approval column).
//   2. Legacy Antunes override (antunes_routing) — clearance only (this
//      table predates the clearance/quote split and was never used for
//      quote approval), applies only when the project is flagged is_antunes.
//   3. Default Department Routing (department_routing) — per request_for x
//      discipline x approval_type. This is the generic fallback matrix.
//      (Not used for 'director' — there is no department-level Director
//      matrix, only the per-project Routing Group override in step 1.)
//   4. Quote approval ONLY: the project's own default_pm_id (Projects page)
//      — kept as a last-resort default since that's the pre-existing
//      behavior for NPD projects.
//   5. Master's universal Fallback Approver (admin_configs, config_type
//      'default_fallback_approvers') — one clearance default + one quote
//      default, configured ONCE (Master → Approval Routing → Fallback
//      Approvers). This is what makes the manual-reassignment queue a true
//      last resort instead of a routine landing spot: as long as Master
//      sets these two, resolution never comes back empty.
//
// On top of that chain, a per-user FIXED override (set on the user's own
// record) always wins outright for that user, split by request_for AND by
// approval_type — see resolveApproverForSubmission below.
//
// ── DIRECTOR APPROVAL DELEGATION (approvalType 'director') ──
// A third, simpler routing type. Director Approval (the ₹-threshold
// escalation, phase pending_sandy_approval) is open to ANY director/master
// by default — nothing to configure. A project's Routing Group can instead
// name ONE specific person (any role — Master → Approval Routing → Project
// Routing Groups → Director Approval column) to receive it exclusively for
// that group's projects. Unlike clearance/quote, this has no legacy table,
// no per-user fixed override, and no universal fallback — an unset director
// override simply means "leave it in the default, open Director queue",
// which is a valid steady state, not a gap that needs a safety net.
// Resolved once at submission time (resolveRoutedApprover(...,'director'))
// and stored on procurement_requests.director_approver_id, the same moment
// the Quote Approver is resolved — long before any quote amount (and
// therefore any escalation) exists. See pm.html/engineer.html submission
// and pending_sandy_approval handling, and master.html's Director tab.
// ══════════════════════════════════════════════════════════════
 
// Cached for the page's lifetime; Master's admin UI calls
// _invalidateFallbackApproversCache() after saving so the next resolution
// on that same page picks up the change immediately.
let _fallbackApproversCache = null;
async function _loadFallbackApprovers() {
  if (_fallbackApproversCache) return _fallbackApproversCache;
  try {
    const { data, error } = await db.from('admin_configs').select('config_data').eq('config_type', 'default_fallback_approvers').maybeSingle();
    if (error) throw error;
    _fallbackApproversCache = (data && data.config_data) || {};
  } catch (e) {
    console.warn('_loadFallbackApprovers failed:', e.message);
    _fallbackApproversCache = {};
  }
  return _fallbackApproversCache;
}
window._loadFallbackApprovers = _loadFallbackApprovers;
function _invalidateFallbackApproversCache() { _fallbackApproversCache = null; }
window._invalidateFallbackApproversCache = _invalidateFallbackApproversCache;
 
// ══════════════════════════════════════════════════════════════
// QUOTE AMOUNT ESCALATION — Master-configurable ₹ threshold that decides
// whether a request's quote goes to the Project Manager or is escalated to
// the Director, replacing the old hardcoded ENGINEER_APPROVAL_LIMIT /
// PM_APPROVAL_LIMIT constants (both were 5000, duplicated in two files).
//
// Stored in admin_configs, config_type 'quote_amount_routing':
//   { threshold_inr: 5000, director_id: <uuid|null> }
//
// NOTE: this is a separate mechanism from resolveRoutedApprover() above.
// It doesn't decide WHO the Quote Approver (assigned_pm_id) is — that's
// still resolved by the routing chain at submission time, before any
// quotation (and therefore any amount) exists. This threshold instead
// decides which PHASE a request moves to once a quote amount is actually
// known (quotations_shared / PM final approval): pending_pm_final_approval
// vs pending_sandy_approval. Director access to that phase is still
// role-gated (role='director' or 'master') — director_id here is used for
// display/notification purposes, not as an access check.
//
// DEFAULT BEHAVIOR: when nothing above (routing groups, department
// routing, project default PM) is configured for Quote Approval, routing
// falls through to this amount-based rule automatically — i.e. "goes as
// per the request": under the threshold to the Project Manager, at/above
// it to the Director. See resolveRoutedApprover()'s doc comment for the
// Quote Approver chain itself.
// ══════════════════════════════════════════════════════════════
let _quoteAmountRoutingCache = null;
async function _loadQuoteAmountRouting() {
  if (_quoteAmountRoutingCache) return _quoteAmountRoutingCache;
  try {
    const { data, error } = await db.from('admin_configs').select('config_data').eq('config_type', 'quote_amount_routing').maybeSingle();
    if (error) throw error;
    const cfg = (data && data.config_data) || {};
    _quoteAmountRoutingCache = {
      threshold_inr: (typeof cfg.threshold_inr === 'number' && cfg.threshold_inr >= 0) ? cfg.threshold_inr : 5000,
      director_id: cfg.director_id || null
    };
  } catch (e) {
    console.warn('_loadQuoteAmountRouting failed:', e.message);
    _quoteAmountRoutingCache = { threshold_inr: 5000, director_id: null };
  }
  return _quoteAmountRoutingCache;
}
window._loadQuoteAmountRouting = _loadQuoteAmountRouting;
function _invalidateQuoteAmountRoutingCache() { _quoteAmountRoutingCache = null; }
window._invalidateQuoteAmountRoutingCache = _invalidateQuoteAmountRoutingCache;
 
// ── ANTUNES LOCK ─────────────────────────────────────────────
// A project flagged is_antunes sends EVERYTHING (clearance, quote approval,
// director approval, Local Purchase) to one owner (Arpit), regardless
// of requester, per-user overrides or department routing. Mirrors the DB
// trigger enforce_antunes_routing (antunes_routing_fix.sql), which is the
// actual guarantee; this keeps the client's phase/notification logic in sync.
// Owner (Arpit): admin_configs 'antunes_owner' {user_id}, set by the SQL.
let _antunesOwnerCache = undefined;
async function _loadAntunesOwner() {
  if (_antunesOwnerCache !== undefined) return _antunesOwnerCache;
  let owner = null;
  try {
    const { data: cfg } = await db.from('admin_configs').select('config_data').eq('config_type', 'antunes_owner').maybeSingle();
    owner = (cfg && cfg.config_data && cfg.config_data.user_id) || null;
  } catch (e) { console.warn('_loadAntunesOwner failed:', e.message); }
  _antunesOwnerCache = owner;
  return owner;
}
async function resolveAntunesOwnerForProject(projectId) {
  if (!projectId) return null;
  try {
    const { data } = await db.from('projects').select('is_antunes').eq('id', projectId).maybeSingle();
    if (!data || !data.is_antunes) return null;
    return await _loadAntunesOwner();
  } catch (e) { console.warn('resolveAntunesOwnerForProject failed:', e.message); return null; }
}
window.resolveAntunesOwnerForProject = resolveAntunesOwnerForProject;
 
async function resolveRoutedApprover(projectId, requestFor, discipline, approvalType) {
  if (!discipline || !requestFor) return null;
  approvalType = (approvalType === 'quote' || approvalType === 'director') ? approvalType : 'clearance';
  // Antunes projects: always the Antunes owner, for every approval type.
  const _antunes = await resolveAntunesOwnerForProject(projectId);
  if (_antunes) return _antunes;
  try {
    let proj = null;
    if (projectId) {
      const { data } = await db.from('projects').select('is_antunes, routing_group, default_pm_id').eq('id', projectId).maybeSingle();
      proj = data || null;
      // 1. Generic routing-group override (any project, any admin-named group)
      if (proj && proj.routing_group) {
        const { data: gRow } = await db.from('routing_overrides')
          .select('manager_id').eq('routing_group', proj.routing_group)
          .eq('request_for', requestFor).eq('discipline', discipline).eq('approval_type', approvalType).maybeSingle();
        if (gRow && gRow.manager_id) return gRow.manager_id;
      }
      // 2. Legacy Antunes override — clearance only, project flagged is_antunes.
      if (approvalType === 'clearance' && proj && proj.is_antunes) {
        const { data: aRow } = await db.from('antunes_routing')
          .select('manager_id').eq('request_for', requestFor).eq('discipline', discipline).maybeSingle();
        if (aRow && aRow.manager_id) return aRow.manager_id;
      }
    }
    // 'director' has no department matrix, no project default, and no
    // universal fallback — nothing found above just means "use the default
    // open Director queue", so stop here instead of falling through.
    if (approvalType === 'director') return null;
    // 3. Default Department Routing, for this approval type
    const { data: dRow } = await db.from('department_routing')
      .select('manager_id').eq('request_for', requestFor).eq('discipline', discipline).eq('approval_type', approvalType).maybeSingle();
    if (dRow && dRow.manager_id) return dRow.manager_id;
    // 4. Quote approval only: the project's own linked PM, as a last resort
    //    before the universal fallback.
    if (approvalType === 'quote' && proj && proj.default_pm_id) return proj.default_pm_id;
    // 5. Master's universal Fallback Approver — the safety net.
    const fallback = await _loadFallbackApprovers();
    const fbId = approvalType === 'quote' ? fallback.quote : fallback.clearance;
    if (fbId) return fbId;
    return null;
  } catch (e) {
    console.warn('resolveRoutedApprover failed:', e.message);
    return null;
  }
}
window.resolveRoutedApprover = resolveRoutedApprover;
// Back-compat alias for any code (or cached browser tab) still calling the
// old clearance-only name directly.
window.resolveInitialApprover = function(projectId, requestFor, discipline) {
  return resolveRoutedApprover(projectId, requestFor, discipline, 'clearance');
};
// Convenience wrapper for the Director Approval delegation (see doc block
// above) — null means "no override, use the default open Director queue".
window.resolveDirectorApprover = function(projectId, requestFor, discipline) {
  return resolveRoutedApprover(projectId, requestFor, discipline, 'director');
};
 
// True if this request cannot go straight to the auto-resolved approver and
// instead needs a human at Master Admin to pick and forward it. With the
// Fallback Approver (step 5 above) configured, resolvedApproverId should
// essentially never come back null in normal operation — this is now a
// true last-resort check, covering:
//  - genuinely nothing configured anywhere, including the fallback (null)
//  - the requester IS the resolved approver (can't approve your own request)
//  - the requester has been flagged by Master as always needing manual routing
function needsManualReassignment(requesterUser, resolvedApproverId) {
  if (!resolvedApproverId) return true;
  if (requesterUser?.manual_routing) return true;
  if (resolvedApproverId === requesterUser?.id) return true;
  return false;
}
window.needsManualReassignment = needsManualReassignment;
 
// Single entry point used at submission time, for EITHER role. Priority:
//  1. Fixed per-user override for this exact (request_for, approvalType) —
//     "everything user A submits as NPD Quote goes straight to user B" —
//     set on the user record by Master. Bypasses the routing chain AND the
//     manual-reassignment queue entirely.
//  2. resolveRoutedApprover() — the full admin-configured chain above.
//  3. Self-approval collision (resolved === requester): retry once against
//     Master's universal Fallback Approver before giving up, since that's
//     exactly what the fallback exists for.
//  4. If still empty, or the requester is flagged manual_routing — send to
//     Master's reassignment queue (should be rare once configured).
//
// IMPORTANT: `requesterUser` is normally the cached Session object, which is
// only ever refreshed on login. manual_routing / the override fields are
// exactly the kind of setting Master can change mid-session without the
// requester logging out — so we re-fetch them live from the users table
// here rather than trusting whatever's cached, to avoid acting on a stale
// override/flag.
async function resolveApproverForSubmission(requesterUser, projectId, requestFor, discipline, approvalType) {
  approvalType = approvalType === 'quote' ? 'quote' : 'clearance';
 
  const _antunes = await resolveAntunesOwnerForProject(projectId);
  if (_antunes) return { approverId: _antunes, needsReassignment: false };
 
  let liveUser = requesterUser;
  try {
    const { data, error } = await db.from('users')
      .select('id, manual_routing, override_approver_id, override_approver_npd_id, override_approver_production_id, override_approver_npd_quote_id, override_approver_production_quote_id')
      .eq('id', requesterUser.id).maybeSingle();
    if (error) throw error;
    if (data) liveUser = { ...requesterUser, ...data };
  } catch (e) {
    console.warn('[ROUTING] Could not refresh live routing flags for user, falling back to cached session:', e.message);
  }
 
  // Fixed override, split by request_for AND by approval type. Clearance
  // falls back to the legacy single override_approver_id (pre-split) only
  // if neither NPD/Production clearance field is set, so existing
  // configurations keep working untouched. Quote overrides are new fields
  // with no legacy fallback.
  let overrideId;
  if (approvalType === 'quote') {
    overrideId = requestFor === 'production' ? liveUser?.override_approver_production_quote_id : liveUser?.override_approver_npd_quote_id;
  } else {
    overrideId = requestFor === 'production'
      ? (liveUser?.override_approver_production_id || (!liveUser?.override_approver_npd_id ? liveUser?.override_approver_id : null))
      : (liveUser?.override_approver_npd_id || (!liveUser?.override_approver_production_id ? liveUser?.override_approver_id : null));
  }
 
  if (overrideId && overrideId !== liveUser.id) {
    return { approverId: overrideId, needsReassignment: false };
  }
 
  let resolved = await resolveRoutedApprover(projectId, requestFor, discipline, approvalType);
  if (resolved && resolved === liveUser.id) {
    // Self-approval collision — try the universal fallback once before
    // giving up, instead of dumping straight into the manual queue.
    const fallback = await _loadFallbackApprovers();
    const fbId = approvalType === 'quote' ? fallback.quote : fallback.clearance;
    resolved = (fbId && fbId !== liveUser.id) ? fbId : null;
  }
  const needsReassignment = needsManualReassignment(liveUser, resolved);
  return { approverId: resolved, needsReassignment };
}
window.resolveApproverForSubmission = resolveApproverForSubmission;
 
// ── USER NAME LOOKUP CACHE ───────────────────────────────────
// Lightweight, page-agnostic id → name lookup used to display Clearance
// Manager / Quote Approver names without every page having to preload a
// full user list. Cached for the lifetime of the page.
let _userNameCache = null;
async function _loadUserNameCache() {
  if (_userNameCache) return _userNameCache;
  try {
    const { data, error } = await db.from('users').select('id,name');
    if (error) throw error;
    _userNameCache = new Map((data || []).map(u => [u.id, u.name]));
  } catch (e) {
    console.warn('_loadUserNameCache failed:', e.message);
    _userNameCache = new Map();
  }
  return _userNameCache;
}
async function getUserName(userId) {
  if (!userId) return '';
  const cache = await _loadUserNameCache();
  return cache.get(userId) || '';
}
window.getUserName = getUserName;
 
// ── LOCAL PURCHASE FIXED-ROUTING OVERRIDE ────────────────────
// Local Purchase has a single approval step (assigned_pm_id acts as both
// Clearance Manager and Quote Approver — there is no separate discipline
// routing). Some users are flagged with standing overrides ("everything
// User A submits as NPD is routed to X, everything as Production to Y");
// this resolves that override for LP submissions specifically (live-
// refetched, same split as resolveApproverForSubmission). Returns the
// override user id, or null if no override is in effect for this requester
// + request_for combination.
async function resolveLPFixedOverride(requesterUser, requestFor, projectId) {
  try {
    const _antunes = await resolveAntunesOwnerForProject(projectId);
    if (_antunes) return _antunes;
    const { data, error } = await db.from('users')
      .select('id, override_approver_id, override_approver_npd_id, override_approver_production_id')
      .eq('id', requesterUser.id).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const overrideId = requestFor === 'production'
      ? (data.override_approver_production_id || (!data.override_approver_npd_id ? data.override_approver_id : null))
      : (data.override_approver_npd_id || (!data.override_approver_production_id ? data.override_approver_id : null));
    if (overrideId && overrideId !== requesterUser.id) return overrideId;
    return null;
  } catch (e) {
    console.warn('resolveLPFixedOverride failed:', e.message);
    return null;
  }
}
window.resolveLPFixedOverride = resolveLPFixedOverride;
 
// ── EMAIL NOTIFICATION HELPER ────────────────────────────────
async function notifyPhaseChange(prId, phase, triggerUserId) {
  try {
    await db.functions.invoke('notify-phase', {
      body: { pr_id: prId, phase: phase, trigger_user_id: triggerUserId }
    });
  } catch(e) {
    console.warn('Notification (non-blocking):', e.message);
  }
}
 
function _regFile(url, name) {
  // Reuse existing slot if same file already registered
  const existing = _fileRegistry.findIndex(f => f.url === url && f.name === name);
  if (existing !== -1) return existing;
  return _fileRegistry.push({url, name}) - 1;
}
 
function _safeDownload(url, fileName) {
  if (!url) return;
  if (url.startsWith('data:')) {
    try {
      const arr = url.split(','), mime = arr[0].match(/:(.*?);/)[1];
      const bstr = atob(arr[1]); let n = bstr.length; const u8 = new Uint8Array(n);
      while(n--) u8[n] = bstr.charCodeAt(n);
      const blob = new Blob([u8], {type: mime});
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = fileName || 'file'; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    } catch(e) { window.open(url, '_blank'); }
  } else {
    const a = document.createElement('a'); a.href = url; a.download = fileName || 'file';
    a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove();
  }
}
 
function _safePreview(url, name) {
  if (!url) return;
  // Use page-level preview if available (procurement/accounts pages inject attPreviewOverlay)
  if (typeof openAttPreview === 'function') { openAttPreview(url, name); return; }
  // Fallback: inline modal (for pages without the full preview engine)
  const isImg = /\.(png|jpe?g|gif|webp)$/i.test(name) || url.startsWith('data:image');
  const isPDF = /\.pdf$/i.test(name) || url.startsWith('data:application/pdf');
 
  // Browsers block base64 data URIs inside iframes (blank page / CSP violation).
  // Convert to a real Blob URL so the PDF viewer works.
  let pdfSrc = url;
  let blobUrlToRevoke = null;
  if (isPDF && url.startsWith('data:')) {
    try {
      const arr = url.split(','), mime = arr[0].match(/:(.*?);/)[1];
      const bstr = atob(arr[1]); let n = bstr.length; const u8 = new Uint8Array(n);
      while (n--) u8[n] = bstr.charCodeAt(n);
      pdfSrc = URL.createObjectURL(new Blob([u8], {type: mime}));
      blobUrlToRevoke = pdfSrc;
    } catch(e) { /* fall back to data URI */ }
  }
 
  const o = document.createElement('div');
  o.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.82);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px';
  const inner = isImg
    ? `<div style="max-width:90vw;max-height:85vh;overflow:auto;border-radius:10px;background:white;padding:4px"><img src="${url}" style="max-width:100%;display:block;border-radius:8px" alt="${name}"/></div>`
    : isPDF
    ? `<div style="width:84vw;height:82vh;border-radius:10px;overflow:hidden;background:white"><iframe src="${pdfSrc}" style="width:100%;height:100%;border:none" title="${name}"></iframe></div>`
    : `<div style="padding:48px;background:white;border-radius:10px;text-align:center;color:#6b7280"><div style="font-size:3rem;margin-bottom:12px">📄</div><div style="font-weight:600">${name}</div><div style="font-size:0.8rem;margin-top:8px">Preview not available</div></div>`;
  o.innerHTML = inner + `<div style="display:flex;gap:10px;margin-top:14px">
    <button style="background:white;border:none;padding:8px 22px;border-radius:6px;font-weight:600;cursor:pointer" id="_previewDlBtn">⬇ Download</button>
    <button style="background:white;border:none;padding:8px 22px;border-radius:6px;font-weight:600;cursor:pointer" onclick="this.closest('[style*=fixed]').remove()">✕ Close</button>
  </div>`;
  // Wire download button via closure — avoids stale registry-index bug
  o.querySelector('#_previewDlBtn').addEventListener('click', () => _safeDownload(url, name));
  o.onclick = e => {
    if (e.target === o) {
      if (blobUrlToRevoke) URL.revokeObjectURL(blobUrlToRevoke);
      o.remove();
    }
  };
  // Revoke blob URL when Close button is clicked too
  o.querySelector('[onclick*="remove"]')?.addEventListener('click', () => {
    if (blobUrlToRevoke) URL.revokeObjectURL(blobUrlToRevoke);
  });
  document.body.appendChild(o);
}
 
function _downloadByIdx(i) { const f=_fileRegistry[i]; if(f) _safeDownload(f.url,f.name); }
function _previewByIdx(i)  { const f=_fileRegistry[i]; if(f) _safePreview(f.url,f.name); }
// ══════════════════════════════════════════════════════════════
// ── DOUBLE-LOAD GUARD ───────────────────────────────────────
if (!window._procureSharedLoaded) {
window._procureSharedLoaded = true;
 
// ── TOAST / LOADER / MODAL ──────────────────────────────────
function showToast(msg, type='info') {
  const c=document.getElementById('toast-container'); if(!c)return;
  const t=document.createElement('div'); t.className=`toast ${type}`;
  t.innerHTML=`<span>${{success:'✓',error:'✗',info:'ℹ'}[type]||'ℹ'}</span><span>${msg}</span>`;
  c.appendChild(t); setTimeout(()=>t.remove(),4000);
}
function showLoader(s){ const e=document.getElementById('loadingOverlay'); if(e)e.classList.toggle('active',s); }
function openModal(id){ const m=document.getElementById(id); if(m){m.classList.add('active');document.body.style.overflow='hidden';} if(window.hydrateRevisionHistory) setTimeout(window.hydrateRevisionHistory,0); }
function closeModal(id){ const m=document.getElementById(id); if(m){m.classList.remove('active');document.body.style.overflow='';} }
 
// ── CONSTANTS ────────────────────────────────────────────────
var CURRENCIES = typeof CURRENCIES !== 'undefined' ? CURRENCIES : ['USD','EUR','INR','RMB'];
var SOURCING_OPTIONS = typeof SOURCING_OPTIONS !== 'undefined' ? SOURCING_OPTIONS : [{value:'domestic',label:'🏠 Domestic'},{value:'international',label:'🌍 International'}];
var PAYMENT_TERMS_OPTIONS = typeof PAYMENT_TERMS_OPTIONS !== 'undefined' ? PAYMENT_TERMS_OPTIONS : [
  {value:'50_50',label:'50% Advance — 50% Post Delivery'},
  {value:'full_advance',label:'100% Full Advance'},
  {value:'full_on_delivery',label:'100% On Delivery'},
  {value:'30_70',label:'30% Advance — 70% Post Delivery'},
  {value:'no_advance',label:'No Advance (Net 30/60/90)'},
  {value:'custom',label:'Custom Terms'}
];
// Legacy phase compat: map old keys to new
const PHASE_LEGACY_MAP = {
  'advance_requested':  'advance_raised_to_accounts',
  'advance_approved':   'advance_payment_received',
  'advance_rejected':   'advance_raised_to_accounts',
  'payment_requested':  'payment_raised_to_accounts',
};
 
function getPhaseBadge(phase){
  const map={
    submitted:['Submitted','badge-gray'],
    pending_initial_pm_approval:['Project Manager Clearance','badge-orange'],
    lp_pending_pm_approval:['LP — Awaiting Project Manager','badge-orange'],
    pending_decline_approval:['Decline — Awaiting Project Manager','badge-red'],
    procurement_active:['Procurement Active','badge-blue'],
    pending_tech_verification:['Technical Verification','badge-purple'],
    pending_pi_approval:['PI Change — Awaiting Approval','badge-orange'],
    vendor_info_shared:['Vendor Info Shared','badge-purple'],
    quotations_shared:['Engineer Verification','badge-purple'],
    quotes_revision_requested:['Quote Revision Requested','badge-orange'],
    pending_pm_final_approval:['Project Manager Final Approval','badge-orange'],
    pending_sandy_approval:['Director Approval','badge-purple'],
    approved:['Approved','badge-green'],
    order_placed:['Order Placed','badge-blue'],
    grn_pending:['GRN / QC','badge-orange'],
    grn_initiated:['GRN — Store','badge-orange'],
    qc_pending:['QC Inspection','badge-orange'],
    rework_store_form:['Rework — Store Dispatch','badge-orange'],
    rework_pending:['Rework / JWC','badge-orange'],
    rework_returned:['Rework Returned — Re-QC','badge-yellow'],
    rework2_pending:['2nd Rework / JWC','badge-orange'],
    rework2_returned:['2nd Rework Returned — Re-QC','badge-yellow'],
    qc_deviated:['QC Deviated','badge-purple'],
    deviation_approval:['Deviation — Pending Review','badge-purple'],
    qc_passed:['QC Passed','badge-green'],
    qc_rejected:['QC Rejected','badge-red'],
    accepted:['Closed','badge-green'],
    rejected:['Rejected','badge-red'],
    payment_requested:['Payment Requested','badge-purple'],
    advance_requested:['Advance Requested','badge-orange'],
    advance_approved:['Advance Approved','badge-green'],
    advance_rejected:['Advance Rejected','badge-red'],
    declined:['Declined by Procurement Manager','badge-red'],
    lp_procurement_processing:['LP — Processing','badge-blue'],
    lp_payment_pending:['LP — Payment Pending','badge-orange'],
    lp_payment_done:['LP — Payment Done','badge-green'],
    vendor_info_received:['Vendor Info Received — Closed','badge-green'],
  };
  const[label,cls]=map[phase]||[phase,'badge-gray'];
  return `<span class="badge ${cls}">${label}</span>`;
}
 
function getUrgencyBadge(urgency){
  if(!urgency||urgency==='normal') return '';
  const map={
    urgent:['⚡ Within 24 hours','background:rgba(245,158,11,0.12);color:#b45309;border:1px solid rgba(245,158,11,0.35)'],
    critical:['🔴 Within 48 hours','background:rgba(214,43,43,0.12);color:#b91c1c;border:1px solid rgba(214,43,43,0.35)'],
  };
  const[label,style]=map[urgency]||['',''];
  if(!label) return '';
  return `<span style="font-size:0.68rem;font-weight:700;padding:2px 7px;border-radius:3px;${style};white-space:nowrap">${label}</span>`;
}
 
// ── NAVBAR / FOOTER ─────────────────────────────────────────
function initNavbar(user) {
  const g=id=>document.getElementById(id);
  if(g('navUserName')) g('navUserName').textContent=user.name;
  if(g('navUserDept')) g('navUserDept').textContent=user.department?DEPARTMENTS[user.department]:roleLabel(user.role);
  if(g('navUserAvatar')) g('navUserAvatar').textContent=user.name.split(' ').map(n=>n[0]).join('').slice(0,2).toUpperCase();
  if(g('navRoleBadge')) g('navRoleBadge').textContent=roleLabel(user.role);
  // Inject shared modals (password change, etc.)
  injectSharedModals();
  // Close user menu on outside click
  document.addEventListener('click', e => {
    const menu = document.getElementById('userNavMenu');
    const wrap = document.getElementById('navUserWrap');
    if (menu && wrap && !wrap.contains(e.target)) {
      menu.style.display = 'none';
    }
  });
}
function roleLabel(r){return{master:'Master Admin',procurement_manager:'Procurement Manager',engineer:'Engineer',project_manager:'Project Manager',accounts:'Accounts',director:'Director',store_manager:'Store Manager',qc_inspector:'QC Inspector'}[r]||r;}
function logout(){Session.clear();window.location.href='../index.html';}
 
window.toggleUserMenu = function toggleUserMenu(e) {
  e.stopPropagation();
  const menu = document.getElementById('userNavMenu');
  if (!menu) return;
  menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
}
 
function buildNavbar(user) {
  const navLinks = {
    master: [
      {href:'master.html',label:'Dashboard'},
      {href:'projects.html',label:'Projects'},
      {href:'pm.html',label:'PM Portal'},
      {href:'accounts.html',label:'Accounts'},
      {href:'admin.html',label:'⚙ Admin'}
    ],
    project_manager: [
      {href:'pm.html',label:'My Requests'},
      {href:'projects.html',label:'Manage Projects'},
    ],
    procurement_manager: [
      {href:'procurement.html',label:'Procurement'},
    ],
    accounts: [
      {href:'accounts.html',label:'Payments'},
    ],
    engineer: [
      {href:'engineer.html',label:'My Requests'},
    ],
    director: [
      {href:'master.html',label:'Dashboard'},
      {href:'projects.html',label:'Projects'},
      {href:'pm.html',label:'PM Portal'},
    ],
  };
  const links = [...(navLinks[user.role]||[])];
  // Anyone can be made a requirement-clearance approver for a category
  // (or a fixed per-user override target) regardless of their role — so
  // everyone needs a way to actually reach the page where that clearance
  // happens, not just formal Project Managers.
  if(!links.some(l=>l.href==='pm.html')) links.push({href:'pm.html', label:'✓ Approvals', badge:'navApprovalBadge'});
  const html = `<nav class="navbar">
    <a class="nav-logo" href="#">
      <div class="nav-logo-mark">
        <img src="../on2cooklogo-bg.png" alt="Logo" width="60" height="20">
      </div>
      <div><div class="nav-logo-text">Procure<span>X</span></div></div>
    </a>
    <div class="nav-links" style="display:flex;gap:4px;margin-left:18px">
      ${links.map(l=>`<a href="${l.href}" class="nav-link ${window.location.pathname.includes(l.href)?'active':''}" style="font-size:0.78rem;padding:5px 12px;border-radius:5px;color:rgba(6, 5, 5, 0.8);text-decoration:none;transition:background 0.15s;${window.location.pathname.includes(l.href)?'background:rgba(255,255,255,0.15);color:black':''}" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='${window.location.pathname.includes(l.href)?'rgba(255,255,255,0.15)':'transparent'}'">${l.label}${l.badge?` <span id="${l.badge}" style="display:none;background:#dc2626;color:#fff;border-radius:999px;padding:0 6px;font-size:0.68rem;margin-left:2px"></span>`:''}</a>`).join('')}
    </div>
    <div class="nav-spacer"></div>
    <span class="nav-role-badge" id="navRoleBadge"></span>
 
    <!-- User Menu Wrap -->
    <div id="navUserWrap" style="position:relative">
      <div class="nav-user" style="cursor:pointer;user-select:none" onclick="toggleUserMenu(event)" title="Account options">
        <div class="nav-user-avatar" id="navUserAvatar"></div>
        <div>
          <div class="nav-user-name" id="navUserName"></div>
          <div class="nav-user-dept" id="navUserDept"></div>
        </div>
        <svg width="10" height="6" viewBox="0 0 10 6" fill="none" style="margin-left:6px;opacity:0.6;flex-shrink:0"><path d="M1 1l4 4 4-4" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </div>
      <!-- Dropdown -->
      <div id="userNavMenu" style="display:none;position:absolute;top:calc(100% + 8px);right:0;background:white;border:1px solid #e5e7eb;border-radius:10px;padding:6px;min-width:190px;z-index:9999;box-shadow:0 8px 24px rgba(0,0,0,0.14)">
        <div style="padding:8px 10px 10px;border-bottom:1px solid #f3f4f6;margin-bottom:4px">
          <div style="font-weight:700;font-size:0.82rem;color:#111">${user.name}</div>
          <div style="font-size:0.72rem;color:#6b7280">${roleLabel(user.role)}</div>
        </div>
        <button onclick="openChangePasswordModal()" style="width:100%;text-align:left;padding:8px 10px;border:none;background:none;cursor:pointer;font-size:0.8rem;color:#374151;border-radius:6px;display:flex;align-items:center;gap:8px" onmouseover="this.style.background='#f9fafb'" onmouseout="this.style.background='none'">
          🔑 <span>Change Password</span>
        </button>
        <div style="height:1px;background:#f3f4f6;margin:4px 0"></div>
        <button onclick="logout()" style="width:100%;text-align:left;padding:8px 10px;border:none;background:none;cursor:pointer;font-size:0.8rem;color:#dc2626;border-radius:6px;display:flex;align-items:center;gap:8px" onmouseover="this.style.background='#fef2f2'" onmouseout="this.style.background='none'">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16,17 21,12 16,7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
          <span>Logout</span>
        </button>
      </div>
    </div>
  </nav>`;
  // Schedule after the caller assigns this HTML into the DOM (buildNavbar
  // itself returns synchronously, so the badge element doesn't exist yet
  // at this exact line — a 0ms timeout runs after that assignment).
  setTimeout(() => refreshApprovalBadge(user), 0);
  return html;
}
 
// Live count of clearance items waiting on this user, shown on the
// "Approvals" nav link so nobody has to be told a URL or remember to check.
async function refreshApprovalBadge(user) {
  try {
    const { count, error } = await db.from('procurement_requests')
      .select('id', { count: 'exact', head: true })
      .eq('initial_approver_id', user.id)
      .eq('phase', 'pending_initial_pm_approval');
    if (error) throw error;
    const el = document.getElementById('navApprovalBadge');
    if (el) { el.textContent = count || ''; el.style.display = count ? '' : 'none'; }
  } catch (e) {
    console.warn('refreshApprovalBadge failed:', e.message);
  }
}
window.refreshApprovalBadge = refreshApprovalBadge;
 
function buildFooter() {
  return `<footer>
    <div class="footer-logo">
      <div class="footer-logo-mark">
      <img src="../on2cook no bg.png" alt="Logo" width="50" height="20">
      </div>
      <div class="footer-logo-text">Procure<span>X</span></div>
    </div>
    <div class="footer-copy">© ${new Date().getFullYear()} ProcureX</div>
    <div class="footer-links"><a href="#">Support</a><a href="#">Docs</a><a href="change-password.html">Change Password</a></div>
  </footer>`;
}
 
 
// ── PASSWORD CHANGE MODAL (injected once per page) ───────────
function injectSharedModals() {
  if (document.getElementById('_sharedChangePasswordModal')) return;
  const el = document.createElement('div');
  el.innerHTML = `
    <div class="modal-overlay" id="_sharedChangePasswordModal" onclick="event.target===this&&closeChangePasswordModal()">
      <div class="modal" style="max-width:420px">
        <div class="modal-header">
          <div><div class="modal-title">🔑 Change Password</div><div class="modal-title-sub">Update your account password</div></div>
          <button class="modal-close" onclick="closeChangePasswordModal()">✕</button>
        </div>
        <div class="modal-body">
          <div id="_cpError" style="display:none;padding:9px 12px;background:rgba(214,43,43,0.08);border:1px solid rgba(214,43,43,0.22);border-radius:6px;color:var(--red);font-size:0.8rem;margin-bottom:14px"></div>
          <div class="form-group" style="margin-bottom:14px">
            <label class="form-label">Current Password *</label>
            <input class="form-control" id="_cpOld" type="password" placeholder="Enter your current password" autocomplete="current-password"/>
          </div>
          <div class="form-group" style="margin-bottom:14px">
            <label class="form-label">New Password *</label>
            <input class="form-control" id="_cpNew" type="password" placeholder="At least 6 characters" autocomplete="new-password"/>
          </div>
          <div class="form-group">
            <label class="form-label">Confirm New Password *</label>
            <input class="form-control" id="_cpConfirm" type="password" placeholder="Repeat new password" autocomplete="new-password" onkeydown="if(event.key==='Enter')submitPasswordChange()"/>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" onclick="closeChangePasswordModal()">Cancel</button>
          <button class="btn btn-primary" onclick="submitPasswordChange()">Update Password</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(el.firstElementChild);
}
 
window.openChangePasswordModal = function openChangePasswordModal() {
  const menu = document.getElementById('userNavMenu');
  if (menu) menu.style.display = 'none';
  const m = document.getElementById('_sharedChangePasswordModal');
  if (!m) { injectSharedModals(); }
  ['_cpOld','_cpNew','_cpConfirm'].forEach(id => { const e=document.getElementById(id); if(e) e.value=''; });
  const err = document.getElementById('_cpError');
  if (err) { err.style.display='none'; err.textContent=''; }
  const modal = document.getElementById('_sharedChangePasswordModal');
  if (modal) { modal.classList.add('active'); document.body.style.overflow='hidden'; }
}
 
window.closeChangePasswordModal = function closeChangePasswordModal() {
  const m = document.getElementById('_sharedChangePasswordModal');
  if (m) { m.classList.remove('active'); document.body.style.overflow=''; }
}
 
window.submitPasswordChange = async function submitPasswordChange() {
  const oldPw = document.getElementById('_cpOld')?.value || '';
  const newPw = document.getElementById('_cpNew')?.value || '';
  const confirmPw = document.getElementById('_cpConfirm')?.value || '';
  const errEl = document.getElementById('_cpError');
 
  const showErr = msg => { if(errEl){errEl.textContent=msg;errEl.style.display='block';} };
  errEl.style.display = 'none';
 
  if (!oldPw || !newPw || !confirmPw) { showErr('All fields are required.'); return; }
  if (newPw.length < 6) { showErr('New password must be at least 6 characters.'); return; }
  if (newPw !== confirmPw) { showErr('New passwords do not match.'); return; }
 
  const user = Session.get();
  if (!user) { showErr('Session expired. Please log in again.'); return; }
 
  showLoader(true);
  // Verify current password
  const { data: userRec, error: fetchErr } = await db.from('users').select('id,password').eq('id', user.id).single();
  if (fetchErr || !userRec) { showLoader(false); showErr('Could not verify identity. Try logging out and in.'); return; }
  if (userRec.password !== oldPw) { showLoader(false); showErr('Current password is incorrect.'); return; }
 
  // Update password
  const { error: updateErr } = await db.from('users').update({ password: newPw }).eq('id', user.id);
  showLoader(false);
  if (updateErr) { showErr('Update failed: ' + updateErr.message); return; }
 
  closeChangePasswordModal();
  showToast('Password updated successfully!', 'success');
}
 
// ── WORKFLOW TRACK ──────────────────────────────────────────
// PIPELINE_WF_STEPS is defined in supabase-config.js so it's
// available to both shared.js and pages that don't load shared.js (e.g. admin.html)
// Legacy flat alias kept for backward compat
const WF_STEPS = PIPELINE_WF_STEPS.RFQ;
 
function renderWorkflowTrack(phase, phaseTimestamps, createdAt, requestCategory) {
  var ts = Object.assign({}, phaseTimestamps || {});
  // Fall back to created_at for submitted timestamp
  if (!ts.submitted && createdAt) ts.submitted = createdAt;
  var phaseToStep = {
    'advance_approved': 'advance_payment_received',
    'advance_rejected': 'advance_raised_to_accounts',
    // legacy compat
    'advance_requested': 'advance_raised_to_accounts',
    'payment_requested': 'payment_raised_to_accounts'
  };
  // Pick the right step set for this pipeline — MUST come before indexOf usage
  var pipelineKey = requestCategory === 'local_purchase' ? 'local_purchase'
                  : requestCategory === 'vendor_info'    ? 'vendor_info'
                  : 'RFQ';
  var _pwf = typeof PIPELINE_WF_STEPS !== 'undefined' ? PIPELINE_WF_STEPS : null;
  var steps = (_pwf && _pwf[pipelineKey]) || (_pwf && _pwf.RFQ) || WF_STEPS || [];
  var pipelinePhaseOrder = steps.map(function(s){ return s.key; });
 
  var effectivePhase = phaseToStep[phase] || phase;
  var idx = pipelinePhaseOrder.indexOf(effectivePhase);
  if (idx === -1) idx = PHASE_ORDER.indexOf(effectivePhase); // fallback
  var isRej = phase === 'rejected';
 
  function shortDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleDateString('en-GB', {day:'2-digit', month:'short'});
  }
  function shortTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'});
  }
 
  return '<div class="workflow-track">' + steps.map(function(s, i) {
    var si = pipelinePhaseOrder.indexOf(s.key);
    if (si === -1) si = PHASE_ORDER.indexOf(s.key);
    var isCurrent = effectivePhase === s.key;
    var isDone = si < idx;
    var hasTs = !!ts[s.key];
    // Optional phases (advance) shown as skipped if done but no timestamp
    var isSkipped = isDone && !hasTs && s.optional;
    var cls = isCurrent ? 'current' : (isDone && !isSkipped) ? 'done' : isSkipped ? 'skipped' : '';
 
    // Email notification indicator
    var emailKey = s.key + '_email_sent';
    var emailTs = ts[emailKey];
    var emailHtml = emailTs
      ? '<div class="wf-email-tag">✉ ' + shortDate(emailTs) + '</div>'
      : (isCurrent || isDone) && !isSkipped ? '<div class="wf-email-tag wf-email-pending"></div>' : '';
 
    var nodeStyle = '', labelStyle = '', nodeContent = isDone && !isSkipped ? '✓' : i + 1;
    var nodeLabel = s.label;
    if (isSkipped) { nodeStyle = 'style="background:var(--off-white);border-color:var(--border);color:var(--gray-4)"'; labelStyle = 'style="color:var(--gray-4)"'; nodeContent = '—'; }
 
    // Date: show for all done/current phases even if timestamp missing (show '—' placeholder)
    var dateStr = (isDone || isCurrent) && !isSkipped ? (shortDate(ts[s.key]) || '') : '';
    var dateHtml = '<div class="wf-date">' + dateStr + '</div>';
 
    return '<div class="wf-step ' + cls + '">' +
      '<div class="wf-node" ' + nodeStyle + '>' + nodeContent + '</div>' +
      '<div class="wf-label" ' + labelStyle + '>' + nodeLabel + '</div>' +
      dateHtml +
      '</div>';
  }).join('') +
  (isRej ? '<div class="wf-step current"><div class="wf-node" style="background:var(--red);border-color:var(--red);color:white">✗</div><div class="wf-label" style="color:var(--red)">Rejected</div><div class="wf-date">' + shortDate(ts['rejected']) + '</div></div>' : '') +
  '</div>';
}
 
// ── LEAD TIME HELPERS ────────────────────────────────────────
// holdSeconds/isOnHold/holdStartedAt are optional — omitting them behaves
// exactly as before (plain created→closed/now day count). When supplied,
// any accumulated hold time is subtracted, and while currently on hold the
// clock freezes at hold_started_at instead of ticking to "now".
function calcLeadTimeDays(createdAt, closedAt, holdSeconds, isOnHold, holdStartedAt) {
  if (!createdAt) return null;
  var endTime = closedAt ? new Date(closedAt) : (isOnHold && holdStartedAt ? new Date(holdStartedAt) : Date.now());
  var elapsedMs = endTime - new Date(createdAt);
  var heldMs = (holdSeconds || 0) * 1000;
  var netMs = Math.max(0, elapsedMs - heldMs);
  return Math.floor(netMs / 86400000);
}
function leadTimeBadge(createdAt, closedAt, holdSeconds, isOnHold, holdStartedAt) {
  var days = calcLeadTimeDays(createdAt, closedAt, holdSeconds, isOnHold, holdStartedAt);
  if (days === null) return '';
  var isClosed = !!closedAt;
  var color = isOnHold ? '#f59e0b' : isClosed ? '#6b7280' : (days <= 7 ? '#22c55e' : days <= 21 ? '#f59e0b' : '#ef4444');
  var suffix = isClosed ? 'd ✓' : isOnHold ? 'd ⏸' : 'd';
  return '<span style="font-family:var(--font-mono);font-size:0.7rem;padding:1px 7px;border-radius:10px;background:'+color+'15;color:'+color+';border:1px solid '+color+'35">'+days+suffix+'</span>';
}
 
// ── HOLD / CONTINUE ──────────────────────────────────────────
// Lets Procurement Managers and the Master admin pause a request's lead-time
// clock (e.g. waiting on an external dependency that isn't anyone's active
// action) and resume it later. Requires these columns on procurement_requests
// (see migration): is_on_hold boolean, hold_reason text,
// hold_started_at timestamptz, total_hold_seconds numeric, hold_history jsonb.
function canManageHold(user) {
  return !!user && (user.role === 'procurement_manager' || user.role === 'master');
}
window.canManageHold = canManageHold;
 
async function setPRHold(prId, currentUser, reason) {
  const nowIso = new Date().toISOString();
  const { data: cur } = await db.from('procurement_requests').select('hold_history').eq('id', prId).single();
  const history = (cur && cur.hold_history) || [];
  history.push({ action: 'hold', at: nowIso, by: currentUser?.id || null, by_name: currentUser?.name || '', reason: reason || '' });
  const { error } = await db.from('procurement_requests').update({
    is_on_hold: true,
    hold_reason: reason || '',
    hold_started_at: nowIso,
    hold_history: history,
    updated_at: nowIso
  }).eq('id', prId);
  if (!error) {
    await window.postComment(prId, currentUser?.id, `⏸ Request put ON HOLD${reason ? ' — ' + reason : ''}. Lead time paused.`);
  }
  return { error };
}
window.setPRHold = setPRHold;
 
async function clearPRHold(prId, currentUser) {
  const { data: cur } = await db.from('procurement_requests').select('hold_started_at,total_hold_seconds,hold_history').eq('id', prId).single();
  if (!cur) return { error: { message: 'Request not found' } };
  const nowIso = new Date().toISOString();
  const heldForSec = cur.hold_started_at ? Math.max(0, (new Date(nowIso) - new Date(cur.hold_started_at)) / 1000) : 0;
  const newTotal = (cur.total_hold_seconds || 0) + heldForSec;
  const history = cur.hold_history || [];
  history.push({ action: 'resume', at: nowIso, by: currentUser?.id || null, by_name: currentUser?.name || '' });
  const { error } = await db.from('procurement_requests').update({
    is_on_hold: false,
    hold_reason: null,
    hold_started_at: null,
    total_hold_seconds: newTotal,
    hold_history: history,
    updated_at: nowIso
  }).eq('id', prId);
  if (!error) {
    const heldDays = (heldForSec / 86400).toFixed(1);
    await window.postComment(prId, currentUser?.id, `▶ Request resumed — was on hold for ${heldDays} day(s). Lead time continues.`);
  }
  return { error };
}
window.clearPRHold = clearPRHold;
 
// Informational banner shown to everyone viewing a held request.
function buildHoldBanner(pr) {
  if (!pr || !pr.is_on_hold) return '';
  const since = pr.hold_started_at ? fmtDateTime(pr.hold_started_at) : '—';
  return `<div style="margin-top:12px;padding:10px 14px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.3);border-radius:var(--radius);display:flex;align-items:flex-start;gap:8px">
    <span style="font-size:1rem;line-height:1.3">⏸</span>
    <div style="font-size:0.8rem">
      <div style="font-weight:700;color:#b45309">ON HOLD${pr.hold_reason ? ' — ' + pr.hold_reason : ''}</div>
      <div style="color:var(--gray-3);font-size:0.74rem;margin-top:2px">Since ${since} — lead time is paused and will resume ticking once the request is continued.</div>
    </div>
  </div>`;
}
window.buildHoldBanner = buildHoldBanner;
 
// Actionable hold/continue control, only rendered for users who can manage
// holds (Procurement Manager, Master) and only for still-open requests.
// Callers must define global handleHoldPR()/handleContinuePR() wrappers
// that call setPRHold()/clearPRHold() with their page's currentPR/currentUser
// and then refresh their own modal + list.
function buildHoldControlHTML(pr, currentUser) {
  if (!pr || !canManageHold(currentUser)) return '';
  if (pr.is_closed || (typeof CLOSED_PHASES !== 'undefined' && CLOSED_PHASES.has(pr.phase))) return '';
  if (pr.is_on_hold) {
    return `<div class="action-section" style="background:rgba(245,158,11,0.05);border:1px solid rgba(245,158,11,0.25);border-radius:var(--radius);padding:14px;margin-top:14px">
      <div class="action-section-title" style="color:#b45309">⏸ Request On Hold</div>
      <p style="font-size:0.8rem;color:var(--gray-3);margin-bottom:10px">Lead time is paused. Continue the request once it's ready to move forward again.</p>
      <button class="btn btn-primary" onclick="handleContinuePR()">▶ Continue Request</button>
    </div>`;
  }
  return `<div class="action-section" style="border:1px dashed var(--border);border-radius:var(--radius);padding:14px;margin-top:14px">
    <div class="action-section-title">⏸ Hold Request</div>
    <p style="font-size:0.8rem;color:var(--gray-3);margin-bottom:8px">Pausing stops lead-time tracking until you continue it.</p>
    <input class="form-control" id="holdReasonInput" placeholder="Reason for hold (required)" style="margin-bottom:8px;font-size:0.82rem"/>
    <button class="btn btn-secondary" onclick="handleHoldPR()">⏸ Put on Hold</button>
  </div>`;
}
window.buildHoldControlHTML = buildHoldControlHTML;
 
 
 
// ── PARTS TABLE RENDER (read-only) ──────────────────────────
function renderPartsTable(parts) {
  if(!parts||!parts.length) return '';
  return `<div style="margin-top:14px">
    <div class="detail-key" style="margin-bottom:8px">Parts / Items (BOM)</div>
    <div style="overflow-x:auto">
    <table class="parts-table">
      <thead><tr><th style="width:28px">#</th><th>Part Name</th><th style="width:80px">Qty</th><th>Specification</th></tr></thead>
      <tbody>${parts.map((p,i)=>`<tr><td style="color:var(--gray-4);text-align:center;font-family:var(--font-mono);font-size:0.72rem">${i+1}</td>
        <td>${p.name||'—'}</td>
        <td style="text-align:center;font-family:var(--font-mono)">${p.qty||0}</td>
        <td style="color:var(--gray-3)">${p.spec||'—'}</td></tr>`).join('')}
      </tbody>
    </table></div>
  </div>`;
}
 
// ── PR DETAIL HTML ──────────────────────────────────────────
// ── EDITABLE REQUEST FORM (Procurement) ────────────────────────
// Renders an editable version of the core request fields + BOM/parts.
// Used only where the caller explicitly wires up an edit/save flow
// (currently: procurement.html). Does not touch workflow-status
// sections (QC results, GRN, payments) which have their own flows.
function buildPRDetailEditableHTML(pr) {
  const sourcingArr = pr.sourcing ? (Array.isArray(pr.sourcing)?pr.sourcing:JSON.parse(pr.sourcing||'[]')) : [];
  const deptOpts = Object.keys(DEPARTMENTS).map(k=>`<option value="${k}" ${pr.department===k?'selected':''}>${DEPARTMENTS[k]}</option>`).join('');
  const orderTypeOpts = ['',...Object.keys(ORDER_TYPES)].map(k=>`<option value="${k}" ${(pr.order_type||'')===k?'selected':''}>${k?ORDER_TYPES[k]:'— None —'}</option>`).join('');
  return `
    <div style="padding:12px 14px;background:rgba(99,102,241,0.05);border:1px solid rgba(99,102,241,0.2);border-radius:var(--radius);margin-bottom:14px;font-size:0.78rem;color:#4f46e5">
      ✏️ Editing request details. Changes save directly to this request when you click <strong>Save Changes</strong>.
    </div>
    <div class="form-grid">
      <div class="form-group"><label class="form-label">Project</label><input class="form-control" id="editReqProject" value="${_shEsc(pr.project_name)}"/></div>
      <div class="form-group"><label class="form-label">Phase</label><input class="form-control" id="editReqPhase" value="${_shEsc(pr.project_phase)}"/></div>
      <div class="form-group"><label class="form-label">Project Manager</label><input class="form-control" id="editReqPM" value="${_shEsc(pr.project_manager_name)}"/></div>
      <div class="form-group"><label class="form-label">Team Member</label><input class="form-control" id="editReqTeamMember" value="${_shEsc(pr.team_member_name)}"/></div>
      <div class="form-group"><label class="form-label">Department</label><select class="form-control" id="editReqDept">${deptOpts}</select></div>
      <div class="form-group"><label class="form-label">Order Type</label><select class="form-control" id="editReqOrderType">${orderTypeOpts}</select></div>
      <div class="form-group full"><label class="form-label">Product Link</label><input class="form-control" id="editReqProductLink" value="${_shEsc(pr.product_link)}" placeholder="https://…"/></div>
      <div class="form-group full">
        <label class="form-label">Sourcing</label>
        <div style="display:flex;gap:16px;margin-top:4px">
          <label style="display:flex;align-items:center;gap:6px;font-size:0.82rem"><input type="checkbox" id="editReqSourcingDomestic" ${sourcingArr.includes('domestic')?'checked':''}/> 🏠 Domestic</label>
          <label style="display:flex;align-items:center;gap:6px;font-size:0.82rem"><input type="checkbox" id="editReqSourcingIntl" ${sourcingArr.includes('international')?'checked':''}/> 🌍 International</label>
        </div>
      </div>
      <div class="form-group full"><label class="form-label">Item Tag / Note</label><input class="form-control" id="editReqItemNote" value="${_shEsc(pr.item_note)}" placeholder="e.g. gearbox seal"/></div>
      <div class="form-group full"><label class="form-label">Description / Notes</label><textarea class="form-control" id="editReqDescription" style="min-height:80px">${_shEsc(pr.description)}</textarea></div>
    </div>
    <div style="margin-top:16px">
      <div class="detail-key" style="margin-bottom:8px">BOM / Items</div>
      <div id="reqEditPartsContainer"></div>
    </div>
  `;
}
function _shEsc(v) { return v==null ? '' : String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
window.buildPRDetailEditableHTML = buildPRDetailEditableHTML;
 
function buildPRDetailHTML(pr, quotations=[], vendorName='', pmName='', extras={}) {
  // extras: { poData, advPayRec, payRec }
  // poData       = purchase_orders row (or null)
  // advPayRec    = advance_payment_requests row (or null)
  // payRec       = payment_requests row (or null)
  const parts = pr.parts||[];
  return `
    <div class="detail-grid">
      <div class="detail-item"><div class="detail-key">Request #</div>
        <div class="detail-value"><span class="pr-number${pr.is_modification?' modified':''}">PR-${String(pr.request_number).padStart(4,'0')}</span>${window.revBadgeHTML?window.revBadgeHTML(pr.revision_no||0):''}
        ${pr.is_modification?`<span class="mod-badge" style="margin-left:6px">↺ Modified</span>`:''}
        ${pr.split_group_id?`<span class="mod-badge" style="margin-left:6px;background:#6366f114;color:#6366f1;border-color:#6366f130">⑂ Split Order</span>`:''}
        </div></div>
      <div class="detail-item"><div class="detail-key">Category</div><div class="detail-value">${pr.request_category==='vendor_info'?'Vendor Info Request':'RFQ'}</div></div>
      <div class="detail-item"><div class="detail-key">Project</div><div class="detail-value">${pr.project_name}</div></div>
      <div class="detail-item"><div class="detail-key">Phase</div><div class="detail-value">${pr.project_phase}</div></div>
      <div class="detail-item"><div class="detail-key">Project Manager (Quote Approver)</div><div class="detail-value">${pmName||pr.project_manager_name||'—'}</div></div>
      <div class="detail-item"><div class="detail-key">Clearance Manager</div><div class="detail-value">${extras.clearanceManagerName||pr.clearance_manager_name||'—'}</div></div>
      <div class="detail-item"><div class="detail-key">Team Member</div><div class="detail-value">${pr.team_member_name}</div></div>
      <div class="detail-item"><div class="detail-key">Department</div><div class="detail-value">${DEPARTMENTS[pr.department]||pr.department}</div></div>
      ${pr.request_for?`<div class="detail-item"><div class="detail-key">Request For</div><div class="detail-value">${pr.request_for==='npd'?'NPD':'Production'}${pr.discipline?' · '+(DISCIPLINES[pr.discipline]||pr.discipline):''}</div></div>`:''}
      ${pr.order_type?`<div class="detail-item"><div class="detail-key">Order Type</div><div class="detail-value">${ORDER_TYPES[pr.order_type]||pr.order_type}</div></div>`:''}
      ${pr.product_link?`<div class="detail-item"><div class="detail-key">Product Link</div><div class="detail-value"><a href="${pr.product_link}" target="_blank" style="color:var(--red)">🔗 View Product</a></div></div>`:''}
      ${pr.sourcing?`<div class="detail-item"><div class="detail-key">Sourcing</div><div class="detail-value">${(Array.isArray(pr.sourcing)?pr.sourcing:JSON.parse(pr.sourcing||'[]')).map(s=>s==='domestic'?'🏠 Domestic':'🌍 International').join(', ')}</div></div>`:''}
      <div class="detail-item"><div class="detail-key">Assigned Vendor</div><div class="detail-value">${vendorName||'—'}</div></div>
      <div class="detail-item"><div class="detail-key">Submitted</div><div class="detail-value">${fmtDate(pr.created_at)}</div></div>
      ${pr.item_note?`<div class="detail-item" style="grid-column:1/-1"><div class="detail-key">🏷️ Item Tag / Note</div><div class="detail-value">${pr.item_note}</div></div>`:''}
      ${pr.description?`<div class="detail-item" style="grid-column:1/-1"><div class="detail-key">Description / Notes</div><div class="detail-value" style="line-height:1.5">${pr.description}</div></div>`:''}
      ${pr.modification_note?`<div class="detail-item" style="grid-column:1/-1"><div class="detail-key" style="color:#6366f1">Modification Note</div><div class="detail-value">${pr.modification_note}</div></div>`:''}
    </div>
 
    ${pr.qc_criteria&&(pr.qc_criteria.preferred_color||pr.qc_criteria.preferred_material||pr.qc_criteria.custom)?`
    <div style="margin-top:14px;padding:12px 14px;background:rgba(99,102,241,0.05);border:1px solid rgba(99,102,241,0.18);border-radius:var(--radius)">
      <div class="detail-key" style="color:#6366f1;margin-bottom:8px">🔍 QC Criteria</div>
      <div class="detail-grid" style="gap:8px">
        ${pr.qc_criteria.preferred_color?`<div class="detail-item"><div class="detail-key">Preferred Color</div><div class="detail-value">${pr.qc_criteria.preferred_color}</div></div>`:''}
        ${pr.qc_criteria.preferred_material?`<div class="detail-item"><div class="detail-key">Preferred Material</div><div class="detail-value">${pr.qc_criteria.preferred_material}</div></div>`:''}
        ${pr.qc_criteria.custom?`<div class="detail-item" style="grid-column:1/-1"><div class="detail-key">Additional Criteria</div><div class="detail-value">${pr.qc_criteria.custom}</div></div>`:''}
      </div>
    </div>`:''}
 
    ${renderPartsTable(parts)}
    ${(pr.revision_no||0)>0?`<div data-rev-history="${pr.id}"></div>`:''}
    <div style="margin-top:12px;display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--off-white);border:1px solid var(--border);border-radius:var(--radius)">
      <span style="font-size:0.8rem;color:var(--gray-3)">Total Lead Time:</span>
      <strong style="font-family:var(--font-mono);font-size:0.88rem">${calcLeadTimeDays(pr.created_at, pr.closed_at, pr.total_hold_seconds, pr.is_on_hold, pr.hold_started_at)} days${pr.closed_at ? ' (final)' : pr.is_on_hold ? ' (paused)' : ''}</strong>
      <span style="font-size:0.75rem;color:var(--gray-4)">(from ${fmtDate(pr.created_at)}${pr.closed_at ? ' to ' + fmtDate(pr.closed_at) : ' to today'})</span>
    </div>
    ${extras.splitSibling?`<div style="margin-top:12px;padding:10px 14px;background:rgba(99,102,241,0.05);border:1px solid rgba(99,102,241,0.2);border-radius:var(--radius);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div style="font-size:0.8rem;color:#4338ca"><strong>⑂ Split order</strong> — this request shares its BOM with <strong>PR-${String(extras.splitSibling.request_number).padStart(4,'0')}</strong>, tracked and closed separately.</div>
      ${extras.onOpenSplitSibling?`<button class="btn btn-ghost btn-sm" onclick="${extras.onOpenSplitSibling}('${extras.splitSibling.id}')">View Linked PR →</button>`:''}
    </div>`:''}
    ${buildHoldBanner(pr)}
    ${extras.currentUser ? buildHoldControlHTML(pr, extras.currentUser) : ''}
    <div style="margin-top:16px">${renderWorkflowTrack(pr.phase, pr.phase_timestamps, pr.created_at, pr.request_category)}</div>
 
    ${(pr.phase==='advance_requested'||pr.phase==='advance_approved'||pr.phase==='advance_rejected')?`<div style="margin-top:14px;padding:12px 14px;background:${pr.phase==='advance_approved'?'rgba(22,163,74,0.06)':pr.phase==='advance_rejected'?'rgba(214,43,43,0.06)':'rgba(245,158,11,0.06)'};border:1px solid ${pr.phase==='advance_approved'?'rgba(22,163,74,0.25)':pr.phase==='advance_rejected'?'rgba(214,43,43,0.25)':'rgba(245,158,11,0.25)'};border-radius:var(--radius)">
      <div class="detail-key" style="color:${pr.phase==='advance_approved'?'#16a34a':pr.phase==='advance_rejected'?'var(--red)':'#b45309'};margin-bottom:6px">
        ${{advance_approved:' Advance Payment Approved',advance_rejected:' Advance Payment Rejected',advance_requested:'⏳ Advance Payment Pending'}[pr.phase]||'💳 Advance Payment'}
      </div>
    </div>`:''}
    ${quotations.length?`<div style="margin-top:14px">
      <div class="detail-key" style="margin-bottom:8px">Quotations (${quotations.length})</div>
      <div style="display:flex;flex-direction:column;gap:8px">${quotations.map(q=>renderQuotationCard(q,false,pr.selected_quotation_id)).join('')}</div>
    </div>`:''}
 
    ${pr.vendor_info_details?`<div style="margin-top:14px;padding:14px;background:rgba(139,92,246,0.06);border:1px solid rgba(139,92,246,0.2);border-radius:var(--radius)">
      <div class="detail-key" style="color:#7c3aed;margin-bottom:6px">🏢 Vendor Information (from Procurement)</div>
      <p style="font-size:0.83rem;line-height:1.5;white-space:pre-wrap">${pr.vendor_info_details}</p>
    </div>`:''}
 
    ${pr.client_approval_screenshot?`<div style="margin-top:14px;padding:12px;background:rgba(22,163,74,0.06);border:1px solid rgba(22,163,74,0.2);border-radius:var(--radius)">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <div class="detail-key" style="color:#16a34a">✓ Client Approval</div>
        <button class="btn btn-secondary btn-sm" onclick="_previewByIdx(${_regFile(pr.client_approval_screenshot,'client_approval')})">👁 Preview</button>
        <button class="btn btn-secondary btn-sm" onclick="_downloadByIdx(${_regFile(pr.client_approval_screenshot,'client_approval')})">⬇ Download</button>
      </div>
      <img src="${pr.client_approval_screenshot}" style="max-width:100%;max-height:240px;object-fit:contain;border-radius:6px;border:1px solid var(--border)" onerror="this.style.display='none'"/>
      ${pr.client_approval_notes?`<p style="font-size:0.8rem;color:var(--gray-3);margin-top:6px">${pr.client_approval_notes}</p>`:''}
    </div>`:''}
 
    ${pr.pm_final_approval_notes?`<div style="margin-top:14px;padding:12px;background:${pr.pm_final_approval_status==='approved'?'rgba(22,163,74,0.06)':'rgba(214,43,43,0.06)'};border:1px solid ${pr.pm_final_approval_status==='approved'?'rgba(22,163,74,0.2)':'rgba(214,43,43,0.2)'};border-radius:var(--radius)">
      <div class="detail-key" style="color:${pr.pm_final_approval_status==='approved'?'#16a34a':'var(--red)'};margin-bottom:4px">Project Manager ${pr.pm_final_approval_status==='approved'?'Approved':'Rejected'}</div>
      <p style="font-size:0.83rem">${pr.pm_final_approval_notes}</p>
    </div>`:''}
 
    ${pr.rejection_reason?`<div style="margin-top:14px;padding:12px;background:rgba(214,43,43,0.06);border:1px solid rgba(214,43,43,0.18);border-radius:var(--radius)">
      <div class="detail-key" style="color:var(--red);margin-bottom:4px">Rejection Reason</div>
      <p style="font-size:0.83rem">${pr.rejection_reason}</p>
    </div>`:''}
 
    ${pr.qc_notes?`<div style="margin-top:14px;padding:12px;background:${pr.qc_result==='qc_passed'||pr.qc_result==='accepted'?'rgba(22,163,74,0.06)':pr.phase==='qc_rejected'?'rgba(124,58,237,0.06)':'rgba(214,43,43,0.06)'};border:1px solid ${pr.qc_result==='qc_passed'||pr.qc_result==='accepted'?'rgba(22,163,74,0.2)':pr.phase==='qc_rejected'?'rgba(124,58,237,0.25)':'rgba(214,43,43,0.2)'};border-radius:var(--radius)">
      <div class="detail-key" style="color:${pr.qc_result==='qc_passed'||pr.qc_result==='accepted'?'#16a34a':pr.phase==='qc_rejected'?'#7c3aed':'var(--red)'};margin-bottom:4px">QC — ${pr.qc_result==='qc_passed'||pr.qc_result==='accepted'?'Passed ✓':pr.phase==='qc_rejected'?'Rejected 🚫':'Failed ✗'}</div>
      <p style="font-size:0.83rem">${pr.qc_notes}</p>
    </div>`:''}
 
    ${(()=>{
      /* ── GRN / QC FORM (stored in qc_criteria.grn after engineer submits) ── */
      const grn = pr.qc_criteria?.grn;
      if (!grn) return '';
      const lines = grn.lines||[];
      const resultVal = pr.qc_result;
      const isPassed = resultVal==='accepted'||resultVal==='qc_passed';
      return `<div style="margin-top:16px;border:1px solid ${isPassed?'rgba(22,163,74,0.25)':'rgba(214,43,43,0.25)'};border-radius:var(--radius);overflow:hidden">
        <div style="padding:10px 14px;background:${isPassed?'rgba(22,163,74,0.08)':'rgba(214,43,43,0.08)'};display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
          <div style="font-weight:700;font-size:0.85rem;color:${isPassed?'#16a34a':'var(--red)'}">📋 GRN / QC Form — ${isPassed?'Passed ✓':'Rejected ✗'}</div>
          <span style="font-family:var(--font-mono);font-size:0.72rem;font-weight:600;padding:2px 8px;border-radius:3px;background:${isPassed?'rgba(22,163,74,0.12)':'rgba(214,43,43,0.12)'};color:${isPassed?'#16a34a':'var(--red)'}">GRN# ${grn.grn_number||'—'}</span>
        </div>
        <div style="padding:12px 14px;background:white">
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px 14px;margin-bottom:12px">
            ${grn.grn_date?`<div><div class="detail-key">GRN Date</div><div class="detail-value" style="font-family:var(--font-mono);font-size:0.82rem">${grn.grn_date}</div></div>`:''}
            ${grn.invoice_no?`<div><div class="detail-key">Invoice No</div><div class="detail-value" style="font-family:var(--font-mono);font-size:0.82rem">${grn.invoice_no}</div></div>`:''}
            ${grn.transporter?`<div><div class="detail-key">Transporter</div><div class="detail-value" style="font-size:0.82rem">${grn.transporter}</div></div>`:''}
            ${grn.gate_inward_no?`<div><div class="detail-key">Gate Inward No</div><div class="detail-value" style="font-family:var(--font-mono);font-size:0.82rem">${grn.gate_inward_no}</div></div>`:''}
            ${grn.gate_inward_date?`<div><div class="detail-key">Gate Inward Date</div><div class="detail-value" style="font-family:var(--font-mono);font-size:0.82rem">${grn.gate_inward_date}</div></div>`:''}
            ${grn.received_by?`<div><div class="detail-key">Received By</div><div class="detail-value" style="font-size:0.82rem">${grn.received_by}</div></div>`:''}
            ${grn.qc_checked_by?`<div><div class="detail-key">QC Checked By</div><div class="detail-value" style="font-size:0.82rem">${grn.qc_checked_by}</div></div>`:''}
          </div>
          ${lines.length?`<div style="overflow-x:auto">
            <table style="width:100%;border-collapse:collapse;font-size:0.78rem">
              <thead><tr style="background:var(--gray-6)">
                <th style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-size:0.68rem">SR#</th>
                <th style="padding:5px 8px;border:1px solid var(--border);font-size:0.68rem">ITEM CODE</th>
                <th style="padding:5px 8px;border:1px solid var(--border);font-size:0.68rem">ITEM NAME</th>
                <th style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-size:0.68rem">UOM</th>
                <th style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-size:0.68rem;background:rgba(99,102,241,0.06)">PO QTY</th>
                <th style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-size:0.68rem">RCVD</th>
                <th style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-size:0.68rem;background:rgba(34,197,94,0.06)">ACCEPTED</th>
                <th style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-size:0.68rem;background:rgba(239,68,68,0.06)">REJECTED</th>
              </tr></thead>
              <tbody>${lines.map(l=>`<tr>
                <td style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-family:var(--font-mono);font-size:0.72rem">${l.sr}</td>
                <td style="padding:5px 8px;border:1px solid var(--border);font-family:var(--font-mono);font-size:0.72rem">${l.item_code||'—'}</td>
                <td style="padding:5px 8px;border:1px solid var(--border);font-size:0.78rem;font-weight:500">${l.item_name||'—'}</td>
                <td style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-family:var(--font-mono);font-size:0.72rem">${l.uom||'pcs'}</td>
                <td style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-family:var(--font-mono);font-weight:700;color:#6366f1">${l.po_qty}</td>
                <td style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-family:var(--font-mono)">${l.received}</td>
                <td style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-family:var(--font-mono);color:#16a34a;font-weight:600">${l.accepted}</td>
                <td style="padding:5px 8px;border:1px solid var(--border);text-align:center;font-family:var(--font-mono);color:var(--red);font-weight:600">${l.rejected}</td>
              </tr>`).join('')}</tbody>
            </table>
          </div>`:''}
        </div>
      </div>`;
    })()}
 
    ${(()=>{
      /* ── GENERATED PURCHASE ORDER ── */
      const po = extras.poData;
      if (!po) return '';
      return `<div style="margin-top:16px;border:1px solid rgba(99,102,241,0.25);border-radius:var(--radius);overflow:hidden">
        <div style="padding:10px 14px;background:rgba(99,102,241,0.07);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
          <div style="font-weight:700;font-size:0.85rem;color:#4f46e5">📄 Purchase Order</div>
          <span style="font-family:var(--font-mono);font-size:0.75rem;font-weight:700;padding:3px 10px;border-radius:3px;background:rgba(99,102,241,0.12);color:#4f46e5">${po.po_number}${(po.revision_no||0)>0?' · Rev.'+po.revision_no:''}</span>
        </div>
        <div style="padding:12px 14px;background:white;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px 14px">
          <div><div class="detail-key">PO Date</div><div class="detail-value" style="font-family:var(--font-mono);font-size:0.82rem">${fmtDate(po.po_date||po.created_at)}</div></div>
          <div><div class="detail-key">Total Amount</div><div class="detail-value" style="font-family:var(--font-mono);font-weight:700;font-size:0.9rem">${po.currency||'AED'} ${Number(po.total_amount||0).toLocaleString()}</div></div>
          ${po.ship_to?`<div style="grid-column:1/-1"><div class="detail-key">Ship To</div><div class="detail-value" style="font-size:0.82rem">${po.ship_to}</div></div>`:''}
          ${po.pdf_url?`<div><div class="detail-key">PO Document</div><div class="detail-value"><a href="${escHtml(po.pdf_url)}" target="_blank" rel="noopener" style="color:var(--red);font-size:0.82rem"> View PDF</a></div></div>`:''}
          ${(po.revision_no||0)>0&&po.revision_reason?`<div style="grid-column:1/-1"><div class="detail-key">Last revision reason</div><div class="detail-value" style="font-size:0.82rem">${escHtml(po.revision_reason)}</div></div>`:''}
        </div>
        ${extras.poActionsHTML?`<div style="padding:0 14px 12px;background:white;display:flex;gap:8px;flex-wrap:wrap">${extras.poActionsHTML}</div>`:''}
      </div>`;
    })()}
 
    ${(()=>{
      /* ── SMARTSHEET PAYMENT SCREENSHOTS ── */
      const adv = extras.advPayRec;
      const pay = extras.payRec;
      if (!adv && !pay) return '';
      let html = `<div style="margin-top:16px">`;
      if (adv && (adv.smartsheet_screenshot || adv.smartsheet_payment_id)) {
        html += `<div style="margin-bottom:10px;border:1px solid rgba(245,158,11,0.3);border-radius:var(--radius);overflow:hidden">
          <div style="padding:9px 14px;background:rgba(245,158,11,0.07);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
            <div style="font-weight:700;font-size:0.83rem;color:#b45309">🧾 Advance Payment — Smartsheet</div>
            ${adv.smartsheet_payment_id?`<span style="font-family:var(--font-mono);font-size:0.72rem;font-weight:700;padding:2px 8px;background:rgba(245,158,11,0.12);color:#b45309;border-radius:3px">ID: ${adv.smartsheet_payment_id}</span>`:''}
          </div>
          <div style="padding:10px 14px;background:white">
            <div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:${adv.smartsheet_screenshot?'10px':'0'}">
              <div><div class="detail-key">Amount</div><div class="detail-value" style="font-family:var(--font-mono);font-weight:700">${adv.currency||'AED'} ${Number(adv.amount||0).toLocaleString()}</div></div>
              <div><div class="detail-key">Raised On</div><div class="detail-value" style="font-size:0.82rem">${fmtDate(adv.raised_at||adv.created_at)}</div></div>
              <div><div class="detail-key">Status</div><div class="detail-value"><span style="font-size:0.72rem;font-weight:600;padding:2px 8px;border-radius:3px;background:${adv.status==='payment_received'?'rgba(22,163,74,0.1)':'rgba(245,158,11,0.1)'};color:${adv.status==='payment_received'?'#16a34a':'#b45309'}">${(adv.status||'').replace(/_/g,' ').toUpperCase()}</span></div></div>
            </div>
            ${adv.smartsheet_screenshot?`<div>
              <div class="detail-key" style="margin-bottom:6px">Screenshot</div>
              <img src="${adv.smartsheet_screenshot}" style="max-width:100%;max-height:220px;object-fit:contain;border-radius:6px;border:1px solid var(--border);display:block" onerror="this.style.display='none'"/>
              <div style="margin-top:6px;display:flex;gap:6px">
                <button class="btn btn-secondary btn-sm" onclick="_previewByIdx(${_regFile(adv.smartsheet_screenshot,'adv_smartsheet_screenshot')})">👁 Preview</button>
                <button class="btn btn-secondary btn-sm" onclick="_downloadByIdx(${_regFile(adv.smartsheet_screenshot,'adv_smartsheet_screenshot')})">⬇ Download</button>
              </div>
            </div>`:''}
            ${adv.notes?`<p style="font-size:0.78rem;color:var(--gray-3);margin-top:6px">${adv.notes}</p>`:''}
          </div>
        </div>`;
      }
      if (pay && (pay.smartsheet_screenshot || pay.smartsheet_payment_id)) {
        html += `<div style="border:1px solid rgba(139,92,246,0.3);border-radius:var(--radius);overflow:hidden">
          <div style="padding:9px 14px;background:rgba(139,92,246,0.07);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px">
            <div style="font-weight:700;font-size:0.83rem;color:#7c3aed">💰 Full Payment — Smartsheet</div>
            ${pay.smartsheet_payment_id?`<span style="font-family:var(--font-mono);font-size:0.72rem;font-weight:700;padding:2px 8px;background:rgba(139,92,246,0.12);color:#7c3aed;border-radius:3px">ID: ${pay.smartsheet_payment_id}</span>`:''}
          </div>
          <div style="padding:10px 14px;background:white">
            <div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:${pay.smartsheet_screenshot?'10px':'0'}">
              <div><div class="detail-key">Invoice Amount</div><div class="detail-value" style="font-family:var(--font-mono);font-weight:700">${pay.currency||'AED'} ${Number(pay.invoice_amount||0).toLocaleString()}</div></div>
              <div><div class="detail-key">Raised On</div><div class="detail-value" style="font-size:0.82rem">${fmtDate(pay.raised_at||pay.request_date)}</div></div>
              <div><div class="detail-key">Status</div><div class="detail-value"><span style="font-size:0.72rem;font-weight:600;padding:2px 8px;border-radius:3px;background:${pay.status==='paid'?'rgba(22,163,74,0.1)':'rgba(139,92,246,0.1)'};color:${pay.status==='paid'?'#16a34a':'#7c3aed'}">${(pay.status||'').replace(/_/g,' ').toUpperCase()}</span></div></div>
            </div>
            ${pay.smartsheet_screenshot?`<div>
              <div class="detail-key" style="margin-bottom:6px">Screenshot</div>
              <img src="${pay.smartsheet_screenshot}" style="max-width:100%;max-height:220px;object-fit:contain;border-radius:6px;border:1px solid var(--border);display:block" onerror="this.style.display='none'"/>
              <div style="margin-top:6px;display:flex;gap:6px">
                <button class="btn btn-secondary btn-sm" onclick="_previewByIdx(${_regFile(pay.smartsheet_screenshot,'pay_smartsheet_screenshot')})">👁 Preview</button>
                <button class="btn btn-secondary btn-sm" onclick="_downloadByIdx(${_regFile(pay.smartsheet_screenshot,'pay_smartsheet_screenshot')})">⬇ Download</button>
              </div>
            </div>`:''}
            ${pay.notes||pay.payment_notes?`<p style="font-size:0.78rem;color:var(--gray-3);margin-top:6px">${pay.notes||pay.payment_notes}</p>`:''}
          </div>
        </div>`;
      }
      html += `</div>`;
      return html;
    })()}`;
}
 
// ── QUOTATION CARD ──────────────────────────────────────────
// selectedId may be a single id (legacy, single-select pages) or an array of
// up to 2 ids (split-order pages, e.g. pm.html's multi-accept flow).
function renderQuotationCard(q, showSelectBtn=false, selectedId=null) {
  const selectedIds = Array.isArray(selectedId) ? selectedId : (selectedId ? [selectedId] : []);
  const isSelected = selectedIds.includes(q.id) || q.is_selected;
  const otherCount = selectedIds.filter(id=>id!==q.id).length;
  const isImg = q.file_type?.includes('image');
  const isPDF = q.file_type==='application/pdf'||q.file_name?.toLowerCase().includes('.pdf');
  const currency = q.currency||'AED';
  const fi = _regFile(q.file_url, q.file_name||'quotation');
  // Button label: first pick = "Select as Final", second pick (split order,
  // when one quote is already chosen) = "Also Accept (Both Needed)".
  const selectLabel = otherCount>0 ? '✓ Also Accept (Both Needed)' : '✓ Select as Final';
  return `<div class="quotation-card ${isSelected?'selected':''}" id="qcard-${q.id}">
    <div class="quotation-card-header">
      <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:0">
        <span style="font-size:1.1rem;flex-shrink:0">${isPDF?'📄':isImg?'🖼️':'🔗'}</span>
        <div style="min-width:0">
          <div style="font-weight:600;font-size:0.82rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${q.file_name}</div>
          <div style="font-family:var(--font-mono);font-size:0.65rem;color:var(--gray-4)">${q.vendor_name||'—'} · ${fmtDate(q.created_at)}</div>
        </div>
      </div>
      ${isSelected?`<span style="background:#22c55e14;color:#16a34a;border:1px solid #22c55e30;padding:2px 8px;border-radius:3px;font-family:var(--font-mono);font-size:0.62rem;font-weight:600;white-space:nowrap">✓ SELECTED${otherCount>0?' (BOTH)':''}</span>`:''}
    </div>
    <div class="quotation-card-body">
      ${q.amount?`<div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:8px">
        <div><div class="detail-key">Amount</div><div style="font-family:var(--font-mono);font-size:0.95rem;font-weight:700">${currency} ${Number(q.amount).toLocaleString()}</div></div>
        ${q.lead_time_days?`<div><div class="detail-key">Lead Time</div><div style="font-family:var(--font-mono);font-weight:600">${q.lead_time_days}d</div></div>`:''}
      </div>`:''}
      ${q.notes?`<p style="font-size:0.78rem;color:var(--gray-3);margin-bottom:8px">${q.notes}</p>`:''}
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button class="btn btn-secondary btn-sm" onclick="_previewByIdx(${fi})">👁 Preview</button>
        <button class="btn btn-secondary btn-sm" onclick="_downloadByIdx(${fi})">⬇ Download</button>
        ${showSelectBtn&&!isSelected?`<button class="btn btn-primary btn-sm" onclick="selectQuotation('${q.id}')">${selectLabel}</button>`:''}
        ${showSelectBtn&&isSelected?`<button class="btn btn-danger btn-sm" onclick="selectQuotation('${q.id}')">Deselect</button>`:''}
      </div>
    </div>
  </div>`;
}
 
function previewImage(url, name) { _safePreview(url, name); }
 
// ── VENDOR VIEW ─────────────────────────────────────────────
async function loadAndRenderVendors(gridId, searchId) {
  const {data} = await db.from('vendors').select('*').order('name');
  const allVendors = data||[];
  renderVendorCards(allVendors, gridId);
  if(searchId) {
    document.getElementById(searchId)?.addEventListener('input', e=>{
      const s=e.target.value.toLowerCase();
      renderVendorCards(allVendors.filter(v=>!s||v.name.toLowerCase().includes(s)||(v.specialization||'').toLowerCase().includes(s)), gridId);
    });
  }
  return allVendors;
}
 
function renderVendorCards(vendors, gridId, canEdit=false) {
  const grid=document.getElementById(gridId);
  if(!grid) return;
  if(!vendors.length){grid.innerHTML=`<div style="grid-column:1/-1;color:var(--gray-4);padding:32px;text-align:center">No vendors found.</div>`;return;}
  grid.innerHTML=vendors.map(v=>{
    const pt = PAYMENT_TERMS_OPTIONS.find(p=>p.value===v.payment_terms);
    return `
    <div class="vendor-card">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:7px">
        <div><div class="vendor-name">${v.name}</div><div class="vendor-spec">${v.specialization||'—'}</div></div>
        <span style="font-size:0.62rem;font-family:var(--font-mono);padding:2px 6px;border-radius:3px;white-space:nowrap;flex-shrink:0;${v.is_active?'background:var(--black);color:var(--white);border:1px solid var(--black)':'background:var(--off-white);color:var(--gray-4);border:1px solid var(--border)'}">
          ${v.is_active?'Active':'Inactive'}
        </span>
      </div>
      <div style="margin-bottom:6px">${starRating(v.avg_rating,v.rating_count)}</div>
      ${pt?`<div class="vendor-payment-tag" style="margin-bottom:8px"><span class="vendor-icon">💳</span>${pt.label}</div>`:''}
      <div style="display:flex;flex-direction:column;gap:2px;margin-bottom:9px">
      ${v.contact_person?`<div class="vendor-meta"><span class="vendor-icon">👤</span>${v.contact_person}</div>`:''}
      ${v.email?`<div class="vendor-meta"><span class="vendor-icon">✉</span><a href="mailto:${v.email}" style="color:var(--red);text-decoration:none">${v.email}</a></div>`:''}
      ${v.phone?`<div class="vendor-meta"><span class="vendor-icon">📞</span>${v.phone}</div>`:''}
 
      ${(v.gstin||v.GSTIN)?`<div class="vendor-meta"><span class="vendor-icon">🧾</span>GSTIN: ${v.gstin||v.GSTIN}</div>`:''}
        ${v.country?`<div class="vendor-meta"><span class="vendor-icon">🌍</span>${v.country}</div>`:''}
        ${v.vendor_type?`<div class="vendor-meta"><span class="vendor-icon">🏷</span>${v.vendor_type}</div>`:''}
    </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:auto">
        ${canEdit?`
          <button class="btn btn-secondary btn-sm" onclick="editVendor('${v.id}')">Edit</button>
          <button class="btn btn-danger btn-sm" onclick="toggleVendorActive('${v.id}',${v.is_active})">${v.is_active?'Deactivate':'Activate'}</button>
          <button class="btn btn-ghost btn-sm" onclick="openVendorHistory('${v.id}')">History</button>
          <button class="btn btn-ghost btn-sm" onclick="openVendorPartsModal('${v.id}','${v.name.replace(/'/g,'\\\'')}')" style="color:#6366f1;border-color:rgba(99,102,241,0.3)">Parts</button>
        `:
        `
          <button class="btn btn-secondary btn-sm" onclick="openVendorEnquiry(${JSON.stringify(v).split('"').join('&quot;')})">Enquire</button>
          <button class="btn btn-ghost btn-sm" onclick="openVendorHistory('${v.id}')">History</button>
        `}
      </div>
    </div>`;
  }).join('');
}
 
// ── VENDOR HISTORY MODAL ─────────────────────────────────────
async function openVendorHistory(vendorId) {
  let ov=document.getElementById('_vendorHistoryModal');
  if(!ov){
    ov=document.createElement('div');ov.id='_vendorHistoryModal';ov.className='modal-overlay';
    ov.onclick=e=>{if(e.target===ov)ov.classList.remove('active');};
    document.body.appendChild(ov);
  }
  ov.innerHTML=`<div class="modal" style="max-width:960px"><div class="modal-header"><div class="modal-title">Vendor History</div><button class="modal-close" onclick="document.getElementById('_vendorHistoryModal').classList.remove('active')">✕</button></div><div class="modal-body" id="_vhBody"><div style="text-align:center;padding:24px;color:var(--gray-4)">Loading...</div></div><div class="modal-footer"><button class="btn btn-secondary" onclick="document.getElementById('_vendorHistoryModal').classList.remove('active')">Close</button></div></div>`;
  ov.classList.add('active');
 
  const [vendorRes, ratingsRes, ordersRes] = await Promise.all([
    db.from('vendors').select('*').eq('id',vendorId).single(),
    db.from('vendor_ratings').select('*,users(name),procurement_requests(project_name,request_number)').eq('vendor_id',vendorId).order('created_at',{ascending:false}),
    db.from('procurement_requests').select(PR_LIST_COLUMNS).eq('assigned_vendor_id',vendorId).order('created_at',{ascending:false})
  ]);
 
  const v = vendorRes.data||{};
  const ratings = ratingsRes.data||[];
  const orders = ordersRes.data||[];
  const pt = PAYMENT_TERMS_OPTIONS.find(p=>p.value===v.payment_terms);
 
  document.getElementById('_vhBody').innerHTML=`
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border)">
      <div style="width:48px;height:48px;border-radius:10px;background:var(--off-white);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-size:1.4rem">🏢</div>
      <div>
        <div style="font-weight:700;font-size:1rem">${v.name}</div>
        <div style="font-size:0.78rem;color:var(--gray-3)">${v.specialization||''}</div>
        <div style="margin-top:3px">${starRating(v.avg_rating,v.rating_count)}</div>
      </div>
      ${v.email?`<div style="font-size:0.76rem;color:var(--gray-3);margin-left:8px">${v.email}${v.phone?' · '+v.phone:''}</div>`:''}
      ${pt?`<div style="margin-left:auto;font-size:0.72rem;padding:4px 10px;background:rgba(99,102,241,0.07);border:1px solid rgba(99,102,241,0.18);border-radius:5px;color:#6366f1;white-space:nowrap">💳 ${pt.label}</div>`:''}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start">
      <div>
        <div style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:var(--gray-4);margin-bottom:10px;display:flex;align-items:center;gap:6px">
          📦 Orders <span style="background:var(--off-white);border:1px solid var(--border);border-radius:10px;padding:1px 7px;font-size:0.68rem">${orders.length}</span>
        </div>
        ${orders.length?`<div style="display:flex;flex-direction:column;gap:6px;max-height:340px;overflow-y:auto">
          ${orders.map(o=>`<div style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:var(--off-white);border:1px solid var(--border);border-radius:6px">
            <div style="flex:1;min-width:0">
              <div style="font-weight:600;font-size:0.78rem">PR-${String(o.request_number).padStart(4,'0')}</div>
              <div style="font-size:0.7rem;color:var(--gray-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${o.project_name}</div>
              <div style="font-size:0.65rem;color:var(--gray-4)">${fmtDate(o.created_at)}</div>
            </div>
            ${getPhaseBadge(o.phase)}
          </div>`).join('')}
        </div>`:`<div style="padding:20px;text-align:center;background:var(--off-white);border:1px solid var(--border);border-radius:6px"><div style="font-size:1.5rem;margin-bottom:4px">📭</div><p style="color:var(--gray-4);font-size:0.78rem">No orders yet</p></div>`}
      </div>
      <div>
        <div style="font-size:0.72rem;font-weight:700;text-transform:uppercase;letter-spacing:0.6px;color:var(--gray-4);margin-bottom:10px;display:flex;align-items:center;gap:6px">
          ⭐ Ratings <span style="background:var(--off-white);border:1px solid var(--border);border-radius:10px;padding:1px 7px;font-size:0.68rem">${ratings.length}</span>
        </div>
        ${ratings.length?`<div style="display:flex;flex-direction:column;gap:6px;max-height:340px;overflow-y:auto">
          ${ratings.map(r=>{
            let tatR=0,qualR=0,noteText='';
            try{ const p=JSON.parse(r.comment||'{}'); tatR=p.tat||0; qualR=p.quality||0; noteText=p.note||''; }catch(e){ noteText=r.comment||''; }
            const hasDual = tatR>0 && qualR>0;
            function miniStars(n){ return [1,2,3,4,5].map(i=>`<span style="color:${i<=n?'#f59e0b':'#d1d5db'};font-size:0.75rem">★</span>`).join(''); }
            return `<div style="padding:9px 10px;background:var(--off-white);border:1px solid var(--border);border-radius:6px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px">
                <span style="color:#f59e0b;letter-spacing:1px;font-size:0.82rem">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}<span style="color:var(--gray-4);font-size:0.65rem;margin-left:4px">(overall)</span></span>
                <span style="font-size:0.65rem;color:var(--gray-4)">${fmtDate(r.created_at)}</span>
              </div>
              ${hasDual?`<div style="display:flex;gap:12px;padding:6px 8px;background:white;border:1px solid var(--border);border-radius:4px;margin-bottom:5px">
                <div><div style="font-size:0.6rem;color:var(--gray-4);font-weight:600;margin-bottom:2px">⏱ TAT</div><div>${miniStars(tatR)}</div></div>
                <div style="width:1px;background:var(--border)"></div>
                <div><div style="font-size:0.6rem;color:var(--gray-4);font-weight:600;margin-bottom:2px">✅ Quality</div><div>${miniStars(qualR)}</div></div>
              </div>`:''}
              <div style="font-size:0.7rem;color:var(--gray-4);margin-bottom:3px">${r.users?.name||'Unknown'}${r.procurement_requests?.project_name?' · '+r.procurement_requests.project_name:''}</div>
              ${noteText?`<p style="font-size:0.76rem;color:var(--gray-3);line-height:1.4">${noteText}</p>`:(!hasDual&&r.comment?`<p style="font-size:0.76rem;color:var(--gray-3);line-height:1.4">${r.comment}</p>`:'<p style="font-size:0.7rem;color:var(--gray-4);font-style:italic">No comment</p>')}
            </div>`;
          }).join('')}
        </div>`:`<div style="padding:20px;text-align:center;background:var(--off-white);border:1px solid var(--border);border-radius:6px"><div style="font-size:1.5rem;margin-bottom:4px">⭐</div><p style="color:var(--gray-4);font-size:0.78rem">No ratings yet</p></div>`}
      </div>
    </div>`;
}
 
// ── VENDOR ENQUIRY ───────────────────────────────────────────
function openVendorEnquiry(vendor) {
  if(typeof vendor === 'string') {
    try { vendor = JSON.parse(vendor.split('&quot;').join('"')); } catch(e) { return; }
  }
  let ov=document.getElementById('_vendorEnquiryModal');
  if(!ov){ov=document.createElement('div');ov.id='_vendorEnquiryModal';ov.className='modal-overlay';ov.onclick=e=>{if(e.target===ov)ov.classList.remove('active');};document.body.appendChild(ov);}
  const pt = PAYMENT_TERMS_OPTIONS.find(p=>p.value===vendor.payment_terms);
  ov.innerHTML=`<div class="modal" style="max-width:500px">
    <div class="modal-header"><div><div class="modal-title">${vendor.name}</div><div class="modal-title-sub">${vendor.specialization||'General Supplier'}</div></div><button class="modal-close" onclick="document.getElementById('_vendorEnquiryModal').classList.remove('active')">✕</button></div>
    <div class="modal-body">
      <div class="enquiry-contact-grid">
        <div><div class="enquiry-contact-label">Contact Person</div><div class="enquiry-contact-value">${vendor.contact_person||'—'}</div></div>
        <div><div class="enquiry-contact-label">Specialization</div><div class="enquiry-contact-value">${vendor.specialization||'—'}</div></div>
        <div><div class="enquiry-contact-label">Email</div><div class="enquiry-contact-value">${vendor.email?`<a href="mailto:${vendor.email}">${vendor.email}</a>`:'—'}</div></div>
        <div><div class="enquiry-contact-label">Phone</div><div class="enquiry-contact-value">${vendor.phone||'—'}</div></div>
        ${pt?`<div style="grid-column:1/-1"><div class="enquiry-contact-label">Payment Terms</div><div class="enquiry-contact-value" style="color:#6366f1">💳 ${pt.label}</div></div>`:''}
      </div>
      ${vendor.notes?`<div style="border-top:1px solid var(--border);padding-top:12px"><div class="detail-key" style="margin-bottom:5px">Notes</div><p style="font-size:0.8rem;color:var(--gray-3);line-height:1.5">${vendor.notes}</p></div>`:''}
      <div style="margin-top:14px;border-top:1px solid var(--border);padding-top:13px"><div class="detail-key" style="margin-bottom:5px">Rating</div><div>${starRating(vendor.avg_rating,vendor.rating_count)}</div></div>
    </div>
    <div class="modal-footer">
      ${vendor.email?`<a href="mailto:${vendor.email}?subject=Enquiry%20from%20ProcureOps" class="btn btn-primary">✉ Send Email</a>`:''}
      <button class="btn btn-secondary" onclick="document.getElementById('_vendorEnquiryModal').classList.remove('active')">Close</button>
    </div>
  </div>`;
  ov.classList.add('active');
}
 
// ── COMMENTS  
// Cache of all users for @mention autocomplete
var _allUsersCache = null;
async function _loadAllUsers() {
  if (_allUsersCache && _allUsersCache.length) return _allUsersCache;
  const { data, error } = await db.from('users').select('id,name,email').order('name');
  if (error) { console.warn('_loadAllUsers failed:', error.message); return _allUsersCache || []; }
  _allUsersCache = data || [];
  return _allUsersCache;
}
window._loadAllUsers = _loadAllUsers;
 
window.loadComments = async function (prId) {
  const { data, error } = await db.from('pr_comments').select('*,users(name)').eq('pr_id', prId).order('created_at');
  if (error) { console.error("Load comments error:", error); return []; }
  return data || [];
};
 
window.postComment = async function(prId, userId, text) {
  if (!text?.trim()) return;
  const { error } = await db.from('pr_comments').insert({ pr_id: prId, user_id: userId, comment: text.trim() });
  if (error) throw error;
  // Extract @mentions and notify tagged users (matched against real user list)
  const targets = await resolveMentionedUsers(text, userId);
  if (targets.length > 0) {
    await sendMentionNotifications(prId, userId, text, targets);
  }
};
 
// Finds every "@..." occurrence in the text and matches it against the real
// user list, preferring the longest name match so multi-word names aren't
// cut short and single-word names don't swallow the next sentence word
// (e.g. "@Sandy please approve" must resolve to "Sandy", not "Sandy please").
async function resolveMentionedUsers(text, actorId) {
  const users = await _loadAllUsers();
  if (!users.length) return [];
 
  // Build every possible match string per user: the full name, plus each
  // leading-word prefix (e.g. "Sandy Mehta" -> ["sandy mehta", "sandy"]).
  // This lets "@Sandy please approve" resolve to "Sandy Mehta" using just
  // the first name, while "@Rajesh Kumar Patel" still prefers the fullest
  // match available for that user.
  const candidates = [];
  for (const u of users) {
    const words = u.name.toLowerCase().split(/\s+/).filter(Boolean);
    for (let i = words.length; i >= 1; i--) {
      candidates.push({ user: u, text: words.slice(0, i).join(' ') });
    }
  }
  // Longest candidate strings first, so fuller names win over shorter ones.
  candidates.sort((a, b) => b.text.length - a.text.length);
 
  const found = new Map(); // id -> user
  const atRe = /@/g;
  let m;
  while ((m = atRe.exec(text)) !== null) {
    const startIdx = m.index + 1;
    // Only consider the start of a mention (not mid-word, e.g. an email address)
    if (m.index > 0 && /\S/.test(text[m.index - 1])) continue;
 
    const rest = text.slice(startIdx);
    const restLower = rest.toLowerCase();
 
    for (const c of candidates) {
      if (restLower.startsWith(c.text)) {
        // Require the match to end at a word boundary (end of string,
        // whitespace, or punctuation) so "Sam" doesn't match inside "Samuel".
        const nextChar = rest[c.text.length];
        if (nextChar === undefined || /[^A-Za-z]/.test(nextChar)) {
          if (c.user.id !== actorId) found.set(c.user.id, c.user);
          break; // longest match already found for this @, stop here
        }
      }
    }
  }
  return [...found.values()];
}
 
async function sendMentionNotifications(prId, actorId, commentText, targets) {
  try {
    if (!targets?.length) return;
    const mentionedUserIds = targets.map(u => u.id);
 
    // Delegate to edge function — it handles both DB notification insert AND email.
    // NOTE: supabase-js functions.invoke() resolves with {data, error} on a
    // non-2xx response, it does NOT throw — so the error must be checked
    // explicitly or failures (and missing notification rows) go unnoticed.
    const { data, error } = await db.functions.invoke('notify-mention', {
      body: {
        pr_id:               prId,
        actor_id:            actorId,
        comment_text:        commentText,
        mentioned_user_ids:  mentionedUserIds,
      },
    });
    if (error) {
      console.error('notify-mention failed:', error.message || error, error.context || '');
    } else {
      console.log('notify-mention ok:', data);
    }
  } catch(e) {
    // Non-blocking — log but don't surface to user
    console.warn('Mention notification failed (non-blocking):', e?.message || e);
  }
}
window.sendMentionNotifications = sendMentionNotifications;
window.resolveMentionedUsers = resolveMentionedUsers;
 
function renderComments(comments) {
  if(!comments.length) return '<p style="color:var(--gray-4);font-size:0.78rem;text-align:center;padding:14px 0">No comments yet</p>';
  return `<div class="comment-list">${comments.map(c=>`
    <div class="comment-item">
      <div class="comment-avatar">${(c.users?.name||'?').split(' ').map(n=>n[0]).join('').slice(0,2)}</div>
      <div class="comment-bubble">
        <div class="comment-meta">${c.users?.name||'Unknown'} · ${fmtDateTime(c.created_at)}</div>
        <div class="comment-text">${highlightMentions(c.comment)}</div>
      </div>
    </div>`).join('')}</div>`;
}
 
function highlightMentions(text) {
  if (!text) return '';
  // Escape HTML first
  const safe = text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  // Highlight @mentions
  return safe.replace(/@([A-Za-z]+(?:\s+[A-Za-z]+)?)/g,
    '<span style="color:#6366f1;font-weight:600;background:rgba(99,102,241,0.08);border-radius:3px;padding:0 3px">@$1</span>'
  );
}
 
// ── BOM PARSER (CSV + XLSX) ─────────────────────────────────────────────
// Exact BOM Template Columns (positions A→I):
//   A: Sr. No.
//   B: Part Number
//   C: Part Name  ← REQUIRED
//   D: Material Specifications
//   E: Department  (Electronics / ID / Mechanical / General Hardware / Others)
//   F: Quantity (per Set)
//   G: Unit of Measurement  (per-set unit)
//   H: Total Qty
//   I: Unit of Measurement  (total unit)
 
function parseBOMRows(rows) {
  if (!rows || rows.length < 2) throw new Error('File has no data rows');
 
  // Normalize header (handles merged headers, extra rows, etc.)
  // Try up to row 3 to find the header row (some templates have title rows above)
  var headerRowIdx = 0;
  for (var h = 0; h < Math.min(3, rows.length); h++) {
    var testH = rows[h].map(function(c){ return String(c||'').toLowerCase().trim(); });
    if (testH.some(function(c){ return c.includes('part name') || c.includes('item name') || c.includes('part number'); })) {
      headerRowIdx = h;
      break;
    }
  }
 
  var header = rows[headerRowIdx].map(function(h){ return String(h||'').toLowerCase().trim(); });
 
  // Map exact template positions — fall back to flexible detection
  function col(tests, exactPos) {
    if (exactPos !== undefined && !header[exactPos]?.includes('uom') && !header[exactPos]?.includes('unit')) {
      // exact positional match — check it's roughly right
    }
    for (var t of tests) {
      var i = header.findIndex(function(c){ return c.includes(t); });
      if (i >= 0) return i;
    }
    return -1;
  }
 
  // Template: A=Sr.No B=PartNo C=PartName D=MatSpec E=Dept F=QtyPerSet G=UOM H=TotalQty I=TotalUOM
  var snoIdx    = col(['sr. no','sr no','s.no','sno','#','sl no','serial']);
  var partNoIdx = col(['part number','part no','pn','code','item code']);
  var nameIdx   = col(['part name','item name','name','description']); // Col C
  var specIdx   = col(['material spec','specification','spec','material description','material']); // Col D
  var deptIdx   = col(['department','dept']); // Col E
  var qtySetIdx = col(['quantity (per','qty (per','per set','quantity per set']); // Col F
  var uomSetIdx = -1; // Col G — first "unit of measurement" that isn't col I
  var totalQtyIdx = col(['total qty','total quantity']); // Col H
  var totalUomIdx = -1; // Col I — second "unit of measurement"
 
  // Find the two UOM columns (G and I)
  var uomPositions = [];
  header.forEach(function(h, i) {
    if (h === 'unit of measurement' || h === 'uom' || h === 'unit') uomPositions.push(i);
  });
  if (uomPositions.length >= 1) uomSetIdx   = uomPositions[0];
  if (uomPositions.length >= 2) totalUomIdx = uomPositions[1];
 
  if (nameIdx < 0) throw new Error('Could not find "Part Name" column. Please use the official BOM template.');
 
  var parts = [];
  for (var r = headerRowIdx + 1; r < rows.length; r++) {
    var row = rows[r];
    if (!row || row.every(function(c){ return !String(c||'').trim(); })) continue;
 
    var rawName = String(row[nameIdx] || '').trim();
    if (!rawName || rawName.toLowerCase() === 'nan' || rawName.toLowerCase() === 'example') continue;
 
    var partNo   = partNoIdx >= 0 ? String(row[partNoIdx] || '').trim() : '';
    var matSpec  = specIdx   >= 0 ? String(row[specIdx]   || '').trim() : '';
    var dept     = deptIdx   >= 0 ? String(row[deptIdx]   || '').trim() : '';
    // Normalize dept to allowed values
    var deptNorm = '';
    if (dept) {
      var dl = dept.toLowerCase();
      if (dl.includes('electron'))       deptNorm = 'Electronics';
      else if (dl.includes('id')||dl.includes('industrial')) deptNorm = 'ID';
      else if (dl.includes('mech'))      deptNorm = 'Mechanical';
      else if (dl.includes('hardware'))  deptNorm = 'General Hardware';
      else if (dl.includes('other'))     deptNorm = 'Others';
      else                               deptNorm = dept; // keep as-is
    }
 
    // Qty: prefer Total Qty (col H) if available and non-zero, else Qty per Set (col F)
    var totalQtyRaw = totalQtyIdx >= 0 ? String(row[totalQtyIdx] || '').replace(/[^0-9.]/g, '') : '';
    var qtySetRaw   = qtySetIdx   >= 0 ? String(row[qtySetIdx]   || '').replace(/[^0-9.]/g, '') : '';
    var qty = parseInt(totalQtyRaw) || parseInt(qtySetRaw) || 1;
 
    // UOM: prefer total UOM (col I) if available, else per-set UOM (col G)
    var totalUom = totalUomIdx >= 0 ? String(row[totalUomIdx] || '').trim() : '';
    var setUom   = uomSetIdx   >= 0 ? String(row[uomSetIdx]   || '').trim() : '';
    var uom = totalUom || setUom || 'pcs';
 
    // Part Number enrichment
    var partNoStr = (partNo && partNo !== 'NA' && partNo !== 'na') ? partNo : '';
 
    parts.push({
      name:       rawName,
      qty:        qty,
      uom:        uom,
      department: deptNorm,
      spec:       matSpec,
      part_number: partNoStr,
    });
  }
 
  if (!parts.length) throw new Error('No valid parts found. Please check your BOM file.');
  return parts;
}
 
function parseCSVToRows(text) {
  var lines = text.split(/\r?\n/);
  return lines.map(function(line){
    var result=[], cur='', inQ=false;
    for(var i=0;i<line.length;i++){
      if(line[i]==='"'){inQ=!inQ;}
      else if(line[i]===','&&!inQ){result.push(cur.trim());cur='';}
      else{cur+=line[i];}
    }
    result.push(cur.trim());
    return result.map(function(c){ return c.replace(/^"|"$/g,''); });
  }).filter(function(r){ return r.length > 1 || (r.length===1 && r[0]); });
}
 
function parseBOMFile(file) {
  return new Promise(function(resolve, reject) {
    var reader = new FileReader();
    var isCSV  = /\.(csv|txt)$/i.test(file.name) || file.type === 'text/csv';
    var isXLSX = /\.(xlsx|xls|xlsm|ods)$/i.test(file.name) || file.type.includes('spreadsheet') || file.type.includes('excel');
 
    if (isCSV) {
      reader.onload = function(e) {
        try { resolve(parseBOMRows(parseCSVToRows(e.target.result))); }
        catch(err) { reject(err); }
      };
      reader.readAsText(file);
    } else if (isXLSX) {
      if (typeof XLSX === 'undefined') { reject(new Error('XLSX library not loaded — please refresh.')); return; }
      reader.onload = function(e) {
        try {
          var wb = XLSX.read(new Uint8Array(e.target.result), {type:'array'});
          // Prefer "BoM" sheet, then first sheet
          var sheetName = wb.SheetNames.find(function(n){ return n.toLowerCase().replace(/\s/g,'').includes('bom'); }) || wb.SheetNames[0];
          var ws = wb.Sheets[sheetName];
          var rows = XLSX.utils.sheet_to_json(ws, {header:1, defval:''});
          resolve(parseBOMRows(rows));
        } catch(err) { reject(err); }
      };
      reader.readAsArrayBuffer(file);
    } else {
      reject(new Error('Unsupported file type. Please upload a CSV or Excel (.xlsx) file.'));
    }
  });
}
 
// ── PARTS EDITOR ─────────────────────────────────────────────
var _partsEditorRows = _partsEditorRows || [];
var _partsEditorProductionMode = false; // true when project phase is "Production"
var _partsCatalogCache = null; // in-memory cache to avoid re-fetching
// opts.showPartNumber: show the (optional) Part Number / RM code column outside production mode
//                      - used when editing an existing request so codes can be added later.
// opts.partNumbersOnly: only the Part Number column is editable (requester adding RM codes
//                      to a request that is past the normal edit window).
var _partsEditorOpts = {};
 
function initPartsEditor(containerId, initialParts=[], productionMode=false, opts={}) {
  // ids start at 1: rows are looked up by _id, and 0 would be treated as "missing"
  _partsEditorRows = initialParts.map((p,i)=>({...p,_id:p._id||i+1}));
  _partsEditorProductionMode = productionMode;
  _partsEditorOpts = opts || {};
  renderPartsEditor(containerId);
  if ((productionMode || _partsEditorOpts.showPartNumber || _partsEditorOpts.partNumbersOnly) && !_partsCatalogCache) _preloadPartsCatalog();
}
function _partsShowPartNo() { return _partsEditorProductionMode || !!_partsEditorOpts.showPartNumber || !!_partsEditorOpts.partNumbersOnly; }
window.initPartsEditor = initPartsEditor;
 
// Pre-fetch parts catalog so autocomplete feels instant
async function _preloadPartsCatalog() {
  _partsCatalogCache = await dbFetch(() => db.from('parts_catalog')
    .select('id,part_number,part_name,category,unit,description')
    .order('part_number'), 'parts catalog');
}
const DEPT_OPTIONS = [
  {val:'',label:'— Dept —'},
  {val:'npd',label:'Production & Operations - NPD'},
  {val:'electronics',label:'Production & Operations - Electronics'},
  {val:'id',label:'Industrial Design'},
  {val:'assembly',label:'Production & Operations - Assembly'},
  {val:'scm_stores',label:'SCM - Stores & Logistics'},
  {val:'service',label:'Production & Operations - Service'},
  {val:'machine_shop',label:'Production & Operations - Machine Shop'},
  {val:'quality',label:'Production & Operations - Quality'},
  {val:'mech_design',label:'Mechanical Design Engineering'},
  {val:'other',label:'Other'},
];
let _partsEditorContainerId = 'partsEditorContainer';
function renderPartsEditor(containerId) {
  const c=document.getElementById(containerId); if(!c) return;
  _partsEditorContainerId = containerId;
  // Row ids (prow-N, pname-N ...) are global. Two editors in the DOM at once (e.g. the hidden
  // "New Request" form + the "Edit Request" form) made getPartsFromEditor() read the WRONG row
  // and silently drop items - so only one editor is ever mounted.
  ['partsEditorContainer','reqEditPartsContainer'].forEach(function(id){
    if (id !== containerId) { var o = document.getElementById(id); if (o) o.innerHTML = ''; }
  });
  const pm = _partsEditorProductionMode;
  const showPN = _partsShowPartNo();
  const pnOnly = !!_partsEditorOpts.partNumbersOnly;
  c.innerHTML=`
    ${pnOnly ? `<div style="margin-bottom:10px;padding:8px 12px;background:rgba(99,102,241,0.06);border:1px solid rgba(99,102,241,0.2);border-radius:6px;font-size:0.78rem;color:#4f46e5">
      🔩 Adding part numbers only. Type a code or search the catalog by name. Items, quantities and specs can't be changed at this stage.
    </div>` : ''}
    ${showPN && !pm ? `<details style="margin-bottom:10px;font-size:0.78rem">
      <summary style="cursor:pointer;color:#4f46e5">Paste part numbers / RM codes for many rows at once</summary>
      <div style="margin-top:6px">
        <textarea id="partsBulkPN" class="form-control" rows="4" style="font-family:var(--font-mono);font-size:0.75rem" placeholder="One code per line, in the same order as the items below. Leave a line blank to skip that row."></textarea>
        <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:0.74rem"><input type="checkbox" id="partsBulkPNOverwrite" style="width:auto;margin:0"/> Overwrite codes already filled in</label>
        <button type="button" class="btn btn-secondary btn-sm" style="margin-top:6px" onclick="applyBulkPartNumbers('${containerId}')">Fill part numbers</button>
      </div>
    </details>` : ''}
    ${pm ? `<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;padding:8px 12px;background:rgba(99,102,241,0.06);border:1px solid rgba(99,102,241,0.2);border-radius:6px;font-size:0.78rem;color:#6366f1">
      🔩 <strong>Production mode</strong> — Part numbers are required. Use the search to auto-fill from catalog.
    </div>` : ''}
    <div style="overflow-x:auto">
    <table class="parts-table" style="width:100%;min-width:${showPN?'720':'600'}px">
      <thead><tr>
        <th style="width:28px">#</th>
        ${showPN ? `<th style="width:130px">${pm ? 'Part Number *' : 'Part No. / RM Code'}</th>` : ''}
        <th>Part Name *</th>
        <th style="width:65px">Qty *</th>
        <th style="width:50px">UOM</th>
        <th style="width:110px">Department</th>
        <th>Material Spec</th>
        ${pnOnly ? '' : '<th style="width:36px"></th>'}
      </tr></thead>
      <tbody id="partsRows">${_partsEditorRows.map((p,i)=>partsRowHTML(i,p)).join('')}</tbody>
    </table>
    </div>
    ${pnOnly ? '' : `<button type="button" class="btn btn-ghost btn-sm" style="margin-top:8px;border:1px dashed var(--border-strong)" onclick="addPartsRow('${containerId}')">+ Add Part</button>`}
  `;
}
function partsRowHTML(i, p={}) {
  const E = _shEsc;
  const deptOpts = DEPT_OPTIONS.map(d=>`<option value="${d.val}" ${(p.department||'')==d.val?'selected':''}>${d.label}</option>`).join('');
  const showPN = _partsShowPartNo();
  const lock = _partsEditorOpts.partNumbersOnly ? 'readonly tabindex="-1"' : '';
  const lockSel = _partsEditorOpts.partNumbersOnly ? 'disabled' : '';
  const rid = p._id??i;
  const partNumCell = showPN ? `<td style="position:relative">
    <input type="text" class="parts-table part-num-input" id="pnum-${rid}"
      placeholder="Search #…" value="${E(p.part_number)}"
      autocomplete="off"
      oninput="onPartNumInput(${rid}, this.value, '${_partsEditorContainerId}')"
      onchange="updatePartField(${rid},'part_number',this.value)"
      style="width:100%;border:1px solid var(--border);border-radius:4px;font-family:var(--font-mono);font-size:0.75rem;padding:3px 6px;background:white"/>
    <div id="pnum-dropdown-${rid}" style="display:none;position:absolute;z-index:9999;left:0;top:100%;min-width:260px;max-height:200px;overflow-y:auto;background:white;border:1px solid var(--border);border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,0.12)"></div>
  </td>` : '';
  return `<tr id="prow-${rid}">
    <td style="color:var(--gray-4);text-align:center;font-family:var(--font-mono);font-size:0.72rem">${i+1}</td>
    ${partNumCell}
    <td><input type="text" class="parts-table" id="pname-${rid}" placeholder="e.g. M8 Bolt" value="${E(p.name)}" ${lock} onchange="updatePartField(${rid},'name',this.value)" style="width:100%;border:none;outline:none;font-family:var(--font-body);font-size:0.82rem;padding:2px 4px;background:transparent"/></td>
    <td><div class="qty-cell">
      ${lock ? '' : `<button type="button" class="qty-btn" onclick="changeQty(${rid},-1)">−</button>`}
      <input type="number" class="qty-input" id="pqty-${rid}" value="${p.qty||1}" min="1" ${lock} onchange="updatePartField(${rid},'qty',+this.value||1)"/>
      ${lock ? '' : `<button type="button" class="qty-btn" onclick="changeQty(${rid},1)">+</button>`}
    </div></td>
    <td><input type="text" id="puom-${rid}" placeholder="pcs" value="${E(p.uom)}" ${lock} onchange="updatePartField(${rid},'uom',this.value)" style="width:100%;border:none;outline:none;font-size:0.78rem;padding:2px 4px;background:transparent;text-align:center"/></td>
    <td><select id="pdept-${rid}" ${lockSel} onchange="updatePartField(${rid},'department',this.value)" style="width:100%;border:1px solid var(--border);border-radius:4px;font-size:0.75rem;padding:2px 4px;background:white">${deptOpts}</select></td>
    <td><input type="text" id="pspec-${rid}" placeholder="Material, grade, dimensions..." value="${E(p.spec)}" ${lock} onchange="updatePartField(${rid},'spec',this.value)" style="width:100%;border:none;outline:none;font-family:var(--font-body);font-size:0.82rem;padding:2px 4px;background:transparent"/></td>
    ${_partsEditorOpts.partNumbersOnly ? '' : `<td><button type="button" class="btn btn-danger btn-sm" style="padding:3px 7px" onclick="removePartsRow(${rid},'${_partsEditorContainerId}')" title="Remove item" aria-label="Remove item">&times;</button></td>`}
  </tr>`;
}
 
// Fill the Part Number column from a pasted list (one code per line, in row order).
function applyBulkPartNumbers(containerId) {
  const ta = document.getElementById('partsBulkPN'); if (!ta) return;
  const overwrite = !!document.getElementById('partsBulkPNOverwrite')?.checked;
  getPartsFromEditor(); // pull current DOM values into _partsEditorRows first
  const lines = ta.value.split(/\r?\n/);
  let filled = 0;
  _partsEditorRows.forEach((r, i) => {
    const code = (lines[i] || '').trim();
    if (!code) return;
    if (r.part_number && !overwrite) return;
    r.part_number = code; filled++;
  });
  renderPartsEditor(containerId || _partsEditorContainerId);
  if (typeof showToast === 'function') showToast(filled ? `Filled ${filled} part number${filled!==1?'s':''}` : 'No empty rows to fill (tick Overwrite to replace existing codes)', filled ? 'success' : 'info');
}
 
// ── Catalog autocomplete for production mode ──────────────────
async function onPartNumInput(rowId, query, containerId) {
  updatePartField(rowId, 'part_number', query);
  const dd = document.getElementById(`pnum-dropdown-${rowId}`);
  if (!dd) return;
  if (!query || query.length < 1) { dd.style.display='none'; return; }
 
  // Ensure catalog is loaded
  if (!_partsCatalogCache) await _preloadPartsCatalog();
 
  const q = query.toLowerCase();
  const matches = (_partsCatalogCache||[]).filter(p =>
    p.part_number.toLowerCase().includes(q) ||
    p.part_name.toLowerCase().includes(q)
  ).slice(0, 10);
 
  if (!matches.length) { dd.style.display='none'; return; }
 
  // Store matches in a temporary lookup so onclick can reference by index (avoids HTML-attribute JSON escaping issues)
  dd._catalogMatches = matches;
 
  dd.style.display = 'block';
  dd.innerHTML = matches.map((p, idx) => `
    <div data-catalog-idx="${idx}"
         style="padding:8px 12px;cursor:pointer;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px;transition:background 0.1s"
         onmouseover="this.style.background='rgba(99,102,241,0.06)'"
         onmouseout="this.style.background='white'">
      <span style="font-family:var(--font-mono);font-size:0.75rem;font-weight:700;color:#6366f1;min-width:80px">${p.part_number}</span>
      <div>
        <div style="font-size:0.8rem;font-weight:600">${p.part_name}</div>
        ${p.category ? `<div style="font-size:0.7rem;color:var(--gray-4)">${p.category}${p.unit?' · '+p.unit:''}</div>` : ''}
      </div>
    </div>
  `).join('');
 
  // Attach click handlers via JS (not inline onclick) to avoid HTML-attribute JSON escaping issues
  dd.querySelectorAll('[data-catalog-idx]').forEach(el => {
    el.addEventListener('mousedown', function(e) {
      e.preventDefault(); // prevent input blur before we can read value
      const part = dd._catalogMatches[+el.dataset.catalogIdx];
      if (part) selectCatalogPart(rowId, part, containerId);
    });
  });
 
  // Close on outside click
  document.addEventListener('click', function _closer(e){
    if(!dd.contains(e.target) && e.target.id !== `pnum-${rowId}`){
      dd.style.display='none';
      document.removeEventListener('click',_closer);
    }
  });
}
 
function selectCatalogPart(rowId, partOrJson, containerId) {
  const part = (typeof partOrJson === 'string') ? JSON.parse(partOrJson) : partOrJson;
  const r = _partsEditorRows.find(r => r._id === rowId);
  if (_partsEditorOpts.partNumbersOnly) {
    // the item itself is fixed at this stage - only take the code (and catalog link)
    if (r) { r.part_number = part.part_number; r.catalog_id = part.id; }
    const pn = document.getElementById(`pnum-${rowId}`); if (pn) pn.value = part.part_number;
    const d = document.getElementById(`pnum-dropdown-${rowId}`); if (d) d.style.display = 'none';
    return;
  }
  if (r) {
    r.part_number = part.part_number;
    r.name        = part.part_name;
    r.uom         = part.unit || r.uom || 'pcs';
    r.spec        = part.description || r.spec || '';
    r.catalog_id  = part.id;
  }
  // Update DOM fields directly (avoid full re-render which loses focus)
  const pnum = document.getElementById(`pnum-${rowId}`);
  if (pnum) pnum.value = part.part_number;
  const pname = document.getElementById(`pname-${rowId}`);
  if (pname) pname.value = part.part_name;
  const puom = document.getElementById(`puom-${rowId}`);
  if (puom) puom.value = part.unit || 'pcs';
  const pspec = document.getElementById(`pspec-${rowId}`);
  if (pspec) pspec.value = part.description || '';
  const dd = document.getElementById(`pnum-dropdown-${rowId}`);
  if (dd) dd.style.display = 'none';
}
function addPartsRow(containerId) {
  const id=Date.now();
  _partsEditorRows.push({_id:id,part_number:'',name:'',qty:1,uom:'pcs',department:'',spec:''});
  renderPartsEditor(containerId);
}
function removePartsRow(rowId, containerId) {
  _partsEditorRows=_partsEditorRows.filter(r=>r._id!==rowId);
  renderPartsEditor(containerId||_partsEditorContainerId);
}
function updatePartField(rowId, field, value) {
  const r=_partsEditorRows.find(r=>r._id===rowId); if(r) r[field]=value;
}
function changeQty(rowId, delta) {
  const r=_partsEditorRows.find(r=>r._id===rowId); if(!r) return;
  r.qty=Math.max(1,(r.qty||1)+delta);
  const input=document.querySelector(`#prow-${rowId} .qty-input`); if(input) input.value=r.qty;
}
function getPartsFromEditor() {
  // Read by element id - column positions differ between modes (part number column shown or not).
  const val = (id) => { const el = document.getElementById(id); return el ? el.value : undefined; };
  _partsEditorRows.forEach(r=>{
    if(!document.getElementById(`prow-${r._id}`)) return;
    const pn = val(`pnum-${r._id}`);   if (pn !== undefined) r.part_number = pn.trim();
    if (_partsEditorOpts.partNumbersOnly) return;
    const nm = val(`pname-${r._id}`);  if (nm !== undefined) r.name = nm.trim();
    const q  = val(`pqty-${r._id}`);   if (q  !== undefined) r.qty = +q || 1;
    const u  = val(`puom-${r._id}`);   if (u  !== undefined) r.uom = u.trim();
    const d  = val(`pdept-${r._id}`);  if (d  !== undefined) r.department = d;
    const sp = val(`pspec-${r._id}`);  if (sp !== undefined) r.spec = sp.trim();
  });
  return _partsEditorRows.filter(r=>r.name).map(({part_number,catalog_id,name,qty,uom,department,spec})=>({
    part_number: part_number||'', catalog_id: catalog_id||null,
    name, qty:qty||1, uom:uom||'pcs', department:department||'', spec:spec||''
  }));
}
 
// Expose parts-editor functions called from inline HTML attributes
window.addPartsRow        = addPartsRow;
window.removePartsRow     = removePartsRow;
window.updatePartField    = updatePartField;
window.changeQty          = changeQty;
window.getPartsFromEditor = getPartsFromEditor;
window.onPartNumInput     = onPartNumInput;
window.selectCatalogPart  = selectCatalogPart;
window.applyBulkPartNumbers = applyBulkPartNumbers;
 
}
// ── SHARED NOTIFICATION BELL ─────────────────────────────────────────────
// Call window.initNotifBell(currentUser, openPRCallback) once after login.
window.initNotifBell = function(currentUser, openPRFn) {
  if (!currentUser) return;
 
  async function loadAndRender() {
    try {
      const { data } = await db.from('notifications')
        .select('*').eq('user_id', currentUser.id).eq('is_read', false)
        .order('created_at', { ascending: false }).limit(30);
      _renderBell(data || []);
    } catch(e) { console.warn('Notif load failed', e); }
  }
 
  function _renderBell(items) {
    let bell = document.getElementById('notifBell');
    if (!bell) {
      const anchor = document.querySelector('.page-header, .topbar, nav, header');
      if (!anchor) return;
      bell = document.createElement('div');
      bell.id = 'notifBell';
      bell.style.cssText = 'position:relative;display:inline-flex;align-items:center;cursor:pointer;margin-left:10px;vertical-align:middle';
      bell.innerHTML = [
        '<button id="notifBellBtn" style="background:none;border:none;cursor:pointer;font-size:1.25rem;position:relative;padding:4px 6px;line-height:1" title="Notifications">',
        '  \uD83D\uDD14',
        '  <span id="notifDot" style="display:none;position:absolute;top:3px;right:3px;width:8px;height:8px;background:#ef4444;border-radius:50%;border:2px solid white"></span>',
        '</button>',
        '<div id="notifPanel" style="display:none;position:absolute;top:calc(100% + 6px);right:0;width:330px;max-height:400px;overflow-y:auto;background:white;border:1px solid var(--border);border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,0.16);z-index:10000">',
        '  <div style="padding:11px 14px;border-bottom:1px solid var(--border);font-weight:600;font-size:0.85rem;display:flex;justify-content:space-between;align-items:center;position:sticky;top:0;background:white;z-index:1">',
        '    \uD83D\uDD14 Notifications',
        '    <button id="notifMarkAll" style="font-size:0.72rem;color:#6366f1;background:none;border:none;cursor:pointer;font-weight:500">Mark all read</button>',
        '  </div>',
        '  <div id="notifList"></div>',
        '</div>'
      ].join('');
      anchor.appendChild(bell);
 
      document.getElementById('notifBellBtn').addEventListener('click', function(e) {
        e.stopPropagation();
        var p = document.getElementById('notifPanel');
        var isOpen = p.style.display !== 'none';
        p.style.display = isOpen ? 'none' : 'block';
        if (!isOpen) {
          setTimeout(function() {
            document.addEventListener('click', function _nc(e2) {
              if (!bell.contains(e2.target)) {
                p.style.display = 'none';
                document.removeEventListener('click', _nc);
              }
            });
          }, 0);
        }
      });
 
      document.getElementById('notifMarkAll').addEventListener('click', async function() {
        try { await db.from('notifications').update({ is_read: true }).eq('user_id', currentUser.id).eq('is_read', false); } catch(e) {}
        await loadAndRender();
      });
    }
 
    var dot = document.getElementById('notifDot');
    if (dot) dot.style.display = items.length ? 'block' : 'none';
 
    var list = document.getElementById('notifList');
    if (!list) return;
    if (!items.length) {
      list.innerHTML = '<div style="padding:28px 16px;text-align:center;color:var(--gray-4);font-size:0.8rem">\u2705 You\'re all caught up!</div>';
      return;
    }
 
    list.innerHTML = items.map(function(n) {
      var msg = (n.message||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      var ts  = typeof fmtDateTime === 'function' ? fmtDateTime(n.created_at) : n.created_at;
      return '<div class="_notif-item" data-id="'+n.id+'" data-pr="'+(n.pr_id||'')+'" '+
        'style="padding:10px 14px;border-bottom:1px solid var(--border);cursor:pointer;transition:background 0.12s" '+
        'onmouseover="this.style.background=\'rgba(99,102,241,0.05)\'" onmouseout="this.style.background=\'white\'">'+
        '<div style="font-size:0.79rem;color:var(--gray-1);line-height:1.45">'+msg+'</div>'+
        '<div style="font-size:0.68rem;color:var(--gray-4);margin-top:3px">'+ts+'</div>'+
        '</div>';
    }).join('');
 
    list.querySelectorAll('._notif-item').forEach(function(el) {
      el.addEventListener('click', async function() {
        var nid = el.dataset.id, prId = el.dataset.pr;
        try { await db.from('notifications').update({ is_read: true }).eq('id', nid); } catch(e) {}
        var p = document.getElementById('notifPanel');
        if (p) p.style.display = 'none';
        if (prId && typeof openPRFn === 'function') openPRFn(prId);
        await loadAndRender();
      });
    });
  }
 
  loadAndRender();
  setInterval(loadAndRender, 60000);
};
 
// ── SHARED COMMENT BOX WITH @MENTION ─────────────────────────────────────
// Call window.initCommentBox(inputId, dropdownId) after the modal renders.
window.initCommentBox = function(inputId, dropdownId) {
  var _mentionStart = -1;
  var input = document.getElementById(inputId);
  var dd    = document.getElementById(dropdownId);
  if (!input || !dd) return;
 
  input.addEventListener('input', async function() {
    var text   = input.value;
    var cursor = input.selectionStart;
    var before = text.slice(0, cursor);
    var atIdx  = before.lastIndexOf('@');
 
    if (atIdx === -1 || (atIdx > 0 && /\S/.test(before[atIdx - 1]))) {
      dd.style.display = 'none'; _mentionStart = -1; return;
    }
    var query = before.slice(atIdx + 1);
    if (query.length > 25 || /\s{2}/.test(query)) { dd.style.display = 'none'; return; }
    _mentionStart = atIdx;
 
    var users = await window._loadAllUsers();
    var q = query.toLowerCase();
    var matches = users.filter(function(u) { return u.name.toLowerCase().includes(q); }).slice(0, 8);
    if (!matches.length) { dd.style.display = 'none'; return; }
 
    dd.style.display = 'block';
    dd.innerHTML = matches.map(function(u) {
      var initials = u.name.split(' ').map(function(n){ return n[0]; }).join('').slice(0,2);
      var safeName = u.name.replace(/</g,'&lt;').replace(/"/g,'&quot;');
      return '<div data-name="'+safeName+'" '+
        'style="padding:8px 12px;cursor:pointer;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--border)" '+
        'onmouseover="this.style.background=\'rgba(99,102,241,0.07)\'" onmouseout="this.style.background=\'white\'">'+
        '<div style="width:27px;height:27px;border-radius:50%;background:rgba(99,102,241,0.14);display:flex;align-items:center;justify-content:center;font-size:0.7rem;font-weight:700;color:#6366f1;flex-shrink:0">'+initials+'</div>'+
        '<span style="font-size:0.82rem;font-weight:500">'+u.name.replace(/</g,'&lt;')+'</span>'+
        '</div>';
    }).join('');
 
    dd.querySelectorAll('[data-name]').forEach(function(el) {
      el.addEventListener('mousedown', function(e) {
        e.preventDefault();
        var name = el.dataset.name;
        var t    = input.value;
        var bef  = t.slice(0, _mentionStart);
        var aft  = t.slice(input.selectionStart);
        input.value = bef + '@' + name + ' ' + aft;
        var pos = bef.length + name.length + 2;
        input.setSelectionRange(pos, pos);
        dd.style.display = 'none';
        _mentionStart = -1;
        input.focus();
      });
    });
  });
};
 
// Shared renderComments exposed for all pages
window.renderComments = window.renderComments || function(comments) {
  if (!comments || !comments.length)
    return '<p style="color:var(--gray-4);font-size:0.78rem;text-align:center;padding:14px 0">No comments yet</p>';
  function _hlMention(text) {
    if (!text) return '';
    var safe = text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    return safe.replace(/@([A-Za-z]+(?:\s+[A-Za-z]+)?)/g,
      '<span style="color:#6366f1;font-weight:600;background:rgba(99,102,241,0.08);border-radius:3px;padding:0 3px">@$1</span>'
    );
  }
  return '<div class="comment-list">'+comments.map(function(c) {
    var initials = (c.users&&c.users.name?c.users.name:'?').split(' ').map(function(n){return n[0];}).join('').slice(0,2);
    var name     = c.users&&c.users.name ? c.users.name : 'Unknown';
    var ts       = typeof fmtDateTime==='function' ? fmtDateTime(c.created_at) : c.created_at;
    return '<div class="comment-item">'+
      '<div class="comment-avatar">'+initials+'</div>'+
      '<div class="comment-bubble">'+
        '<div class="comment-meta">'+name+' \u00B7 '+ts+'</div>'+
        '<div class="comment-text">'+_hlMention(c.comment)+'</div>'+
      '</div>'+
      '</div>';
  }).join('')+'</div>';
};
 
