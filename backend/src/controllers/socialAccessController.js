import db from '../config/db.js';
import { resolveSocialAccess, canManageAccounts, canViewWhatsAppEmployeeReport } from '../utils/socialAccess.js';
import { listAccounts } from '../models/whatsappAccountModel.js';
import { listSenders } from '../models/bulkEmailSenderModel.js';

const ACCOUNT_TYPES = new Set(['whatsapp', 'email']);

export async function getAccess(req, res) {
  try {
    const access = await resolveSocialAccess(req.user);
    const accountsManager = access.canManage || (await canManageAccounts(req.user));
    const canViewEmployeeReport = await canViewWhatsAppEmployeeReport(req.user);
    return res.json({
      can_manage: access.canManage === true,
      can_manage_accounts: accountsManager,
      can_view_employee_report: canViewEmployeeReport === true,
      is_head: access.isHead === true,
      restricted: access.restricted === true,
      role: access.role,
      user_id: access.userId,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
}

async function loadTeam() {
  const { rows } = await db._pool.query(`
    SELECT id::text AS id, name, email, login_id, department
      FROM workers
     WHERE is_active IS NOT FALSE
       AND COALESCE(employment_status, 'active') <> 'terminated'
       AND COALESCE(is_digital_head, FALSE) = FALSE
       AND (
         lower(COALESCE(department, '')) LIKE '%social%'
         OR lower(COALESCE(department, '')) LIKE '%media%'
         OR lower(COALESCE(department, '')) LIKE '%digital%'
       )
       AND lower(COALESCE(department, '')) NOT LIKE '%develop%'
     ORDER BY name ASC
  `);
  const workers = rows.map((row) => ({
    id: row.id,
    name: row.name || row.email || row.login_id || 'Team member',
    email: row.email || null,
    login_id: row.login_id || null,
    department: row.department || null,
    source: 'worker',
  }));

  const seen = new Set(workers.map((w) => String(w.id)));
  try {
    const usersResult = await db._pool.query(`
      SELECT id::text AS id, name, email, role, department
        FROM users
       WHERE is_active IS NOT FALSE
         AND lower(COALESCE(role, '')) IN ('social', 'digital')
       ORDER BY name ASC
    `);
    for (const row of usersResult.rows) {
      if (seen.has(String(row.id))) continue;
      workers.push({
        id: String(row.id),
        name: row.name || row.email || 'Team member',
        email: row.email || null,
        login_id: null,
        department: row.department || row.role || null,
        source: 'user',
      });
    }
  } catch { /* users table shape may differ; workers roster is enough */ }

  return workers;
}

export async function getTeam(_req, res) {
  try {
    return res.json({ members: await loadTeam() });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
}

async function assignmentsByType(accountType) {
  const { rows } = await db._pool.query(
    `SELECT account_id, user_id FROM social_account_assignments WHERE account_type = $1`,
    [accountType],
  );
  const map = new Map();
  for (const row of rows) {
    const key = String(row.account_id);
    const list = map.get(key) || [];
    list.push(String(row.user_id));
    map.set(key, list);
  }
  return map;
}

export async function listAccessAccounts(_req, res) {
  try {
    const [waMap, emailMap, waAccounts, senders] = await Promise.all([
      assignmentsByType('whatsapp'),
      assignmentsByType('email'),
      listAccounts(),
      listSenders(),
    ]);

    const whatsapp = (waAccounts || []).map((acc) => {
      const { access_token, ...safe } = acc;
      return {
        ...safe,
        has_token: Boolean(access_token),
        assigned_user_ids: waMap.get(String(acc.id)) || [],
      };
    });

    const emails = (senders || []).map((sender) => ({
      id: sender.id,
      display_name: sender.display_name || null,
      email: sender.email,
      smtp_host: sender.smtp_host,
      smtp_port: sender.smtp_port,
      is_active: sender.is_active !== false,
      company_id: sender.company_id || null,
      app_password: sender.app_password,
      assigned_user_ids: emailMap.get(String(sender.id)) || [],
    }));

    return res.json({ whatsapp, emails });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
}

export async function setAccountMembers(req, res) {
  const type = String(req.params.type || '').trim().toLowerCase();
  const accountId = String(req.params.id || '').trim();
  if (!ACCOUNT_TYPES.has(type)) {
    return res.status(400).json({ message: 'Account type must be whatsapp or email.' });
  }
  if (!accountId) return res.status(400).json({ message: 'Account id is required.' });

  const raw = Array.isArray(req.body?.user_ids) ? req.body.user_ids : [];
  const requested = [...new Set(raw.map((id) => String(id ?? '').trim()).filter(Boolean))];

  try {
    if (type === 'whatsapp') {
      const numeric = Number(accountId);
      if (!Number.isInteger(numeric) || numeric <= 0) {
        return res.status(404).json({ message: 'WhatsApp account not found.' });
      }
      const found = await db._pool.query('SELECT id FROM whatsapp_accounts WHERE id = $1', [numeric]);
      if (!found.rows[0]) return res.status(404).json({ message: 'WhatsApp account not found.' });
    } else {
      const numeric = Number(accountId);
      if (!Number.isInteger(numeric) || numeric <= 0) {
        return res.status(404).json({ message: 'Email sender not found.' });
      }
      const found = await db._pool.query('SELECT id FROM bulk_email_senders WHERE id = $1', [numeric]);
      if (!found.rows[0]) return res.status(404).json({ message: 'Email sender not found.' });
    }

    if (requested.length > 0) {
      const team = await loadTeam();
      const allowed = new Set(team.map((m) => String(m.id)));
      // Also allow any existing worker/user id in case the roster filter missed
      // a department spelling; the id must exist somewhere.
      const missing = [];
      for (const id of requested) {
        if (allowed.has(id)) continue;
        const found = await db._pool.query(
          `SELECT 1 FROM workers WHERE id::text = $1
           UNION ALL
           SELECT 1 FROM users WHERE id::text = $1
           LIMIT 1`,
          [id],
        ).catch(() => ({ rows: [] }));
        if (!found.rows[0]) missing.push(id);
      }
      if (missing.length) {
        return res.status(400).json({ message: 'One or more selected team members no longer exist.' });
      }
    }

    const client = await db._pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'DELETE FROM social_account_assignments WHERE account_type = $1 AND account_id = $2',
        [type, accountId],
      );
      for (const userId of requested) {
        await client.query(
          `INSERT INTO social_account_assignments (account_type, account_id, user_id, assigned_by)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (account_type, account_id, user_id) DO NOTHING`,
          [type, accountId, userId, req.user?.id != null ? String(req.user.id) : null],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    } finally {
      client.release();
    }

    return res.json({ ok: true, account_type: type, account_id: accountId, user_ids: requested });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
}
