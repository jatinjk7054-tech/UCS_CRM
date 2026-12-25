import db from '../config/db.js';

/**
 * Access rules for the Social / Digital team.
 *
 *  - super_admin, accounts, admin, master are full-access staff.
 *  - workers with role social/digital are restricted team members UNLESS their
 *    workers.is_digital_head flag is on (the Digital Head).
 *  - super_admin is always a manager (can assign accounts/emails). A flagged
 *    Digital Head can manage too.
 *
 * Restricted members only see WhatsApp accounts and email senders assigned to
 * them in social_account_assignments, and only extractor leads/folders they own.
 */

const FULL_ACCESS_ROLES = new Set(['super_admin', 'accounts', 'admin', 'master']);
const TEAM_ROLES = new Set(['social', 'digital']);

const roleOf = (user) => String(user?.role || '').trim().toLowerCase();
const userIdOf = (user) => (user?.id != null ? String(user.id) : null);

export function ownerIdOf(user) {
  return userIdOf(user);
}

export async function isDigitalHeadFlag(userId) {
  const id = String(userId || '').trim();
  if (!id) return false;
  try {
    const { rows } = await db._pool.query(
      'SELECT is_digital_head FROM workers WHERE id::text = $1 LIMIT 1',
      [id],
    );
    return rows[0]?.is_digital_head === true;
  } catch {
    return false;
  }
}

export async function resolveSocialAccess(user) {
  const role = roleOf(user);
  const userId = userIdOf(user);
  if (role === 'super_admin') {
    return { role, userId, fullAccess: true, restricted: false, canManage: true, isHead: true };
  }
  if (FULL_ACCESS_ROLES.has(role)) {
    return { role, userId, fullAccess: true, restricted: false, canManage: false, isHead: false };
  }
  if (TEAM_ROLES.has(role)) {
    // Developers also derive role 'digital' from their department; they are
    // not part of the Social/Digital content team and keep full access.
    if (role === 'digital' && String(user?.department || '').toLowerCase().includes('develop')) {
      return { role, userId, fullAccess: true, restricted: false, canManage: false, isHead: false };
    }
    const head = await isDigitalHeadFlag(userId);
    return {
      role,
      userId,
      fullAccess: head,
      restricted: !head,
      canManage: head,
      isHead: head,
    };
  }
  // Roles outside the Social/Digital team (HR, FRO, ...) are never treated as
  // restricted here; their own guards decide what they may reach.
  return { role, userId, fullAccess: true, restricted: false, canManage: false, isHead: false };
}

/** True when the caller may assign accounts / manage accounts & templates. */
export async function canManageSocial(user) {
  return (await resolveSocialAccess(user)).canManage;
}

/** True when the caller is a named task head OR the flagged Digital Head. */
export async function hasDigitalHeadAccess(user) {
  const access = await resolveSocialAccess(user);
  return access.canManage === true;
}

export async function getAssignedIds(userId, accountType) {
  const id = String(userId || '').trim();
  if (!id) return [];
  const { rows } = await db._pool.query(
    `SELECT account_id FROM social_account_assignments
      WHERE account_type = $1 AND user_id = $2`,
    [accountType, id],
  );
  return rows.map((row) => String(row.account_id));
}

/**
 * For a restricted member, the numeric sender ids assigned to them.
 * Returns null for full-access users (meaning "all senders").
 */
export async function assignedSenderIdsFor(user) {
  const access = await resolveSocialAccess(user);
  if (!access.restricted) return null;
  const ids = await getAssignedIds(access.userId, 'email');
  const numeric = ids
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
  return [...new Set(numeric)];
}

/**
 * For a restricted member, the string account ids assigned to them.
 * Returns null for full-access users (meaning "all accounts").
 */
export async function assignedWhatsAppIdsFor(user) {
  const access = await resolveSocialAccess(user);
  if (!access.restricted) return null;
  return [...new Set(await getAssignedIds(access.userId, 'whatsapp'))];
}

/**
 * Extractor scope for leads/folders/runs.
 * Returns null when the caller sees everything, otherwise the owner id string.
 */
export async function extractorOwnerScope(user) {
  const access = await resolveSocialAccess(user);
  if (!access.restricted) return null;
  return access.userId;
}

/**
 * SQL predicate (uses the single userId parameter placeholder) for leads a
 * restricted member may see: their own captures + anything filed in a folder
 * they own or were granted access to.
 */
export function leadVisibilitySql(alias, userIdParam) {
  const a = alias ? `${alias}.` : '';
  return `(${a}owner_user_id = ${userIdParam} OR ${a}folder_id IN (
    SELECT f.id FROM extractor_folders f
     WHERE f.owner_user_id = ${userIdParam}
        OR EXISTS (
          SELECT 1 FROM extractor_folder_members fm
           WHERE fm.folder_id = f.id AND fm.user_id = ${userIdParam}
        )
  ))`;
}

/**
 * SQL predicate for folders a restricted member may see: own folders +
 * folders granted to them.
 */
export function folderVisibilitySql(alias, userIdParam) {
  const a = alias ? `${alias}.` : '';
  return `(${a}owner_user_id = ${userIdParam} OR EXISTS (
    SELECT 1 FROM extractor_folder_members fm
     WHERE fm.folder_id = ${a}id AND fm.user_id = ${userIdParam}
  ))`;
}

/**
 * Middleware for the new /api/social-access routes: Digital Head or super_admin.
 */
export async function requireSocialManager(req, res, next) {
  try {
    const access = await resolveSocialAccess(req.user);
    if (!access.canManage) {
      return res.status(403).json({ message: 'Only the Digital Head can manage social account access.' });
    }
    req.socialAccess = access;
    return next();
  } catch (error) {
    return res.status(503).json({ message: error?.message || 'Could not verify Digital Head access.' });
  }
}

/**
 * True only for the worker explicitly flagged as the Digital Head. Unlike
 * requireSocialManager, this does not grant report access to super_admin or
 * any other staff role: the employee performance report is head-only.
 */
export async function canViewWhatsAppEmployeeReport(user) {
  return isDigitalHeadFlag(userIdOf(user));
}

/** Strict Digital Head guard for the employee report page and its API. */
export async function requireDigitalHeadOnly(req, res, next) {
  try {
    if (!(await canViewWhatsAppEmployeeReport(req.user))) {
      return res.status(403).json({ message: 'Only the Digital Head can view the employee report.' });
    }
    req.isDigitalHead = true;
    return next();
  } catch (error) {
    return res.status(503).json({ message: error?.message || 'Could not verify Digital Head access.' });
  }
}

/**
 * For account/email management endpoints that staff roles already used before
 * this feature: accounts/master/admin/super_admin keep their existing rights;
 * social/digital only get through with the Digital Head flag.
 */
export async function canManageAccounts(user) {
  const role = roleOf(user);
  if (role === 'super_admin' || role === 'accounts' || role === 'admin' || role === 'master') return true;
  if (TEAM_ROLES.has(role)) return isDigitalHeadFlag(userIdOf(user));
  return false;
}
