import db from '../config/db.js';

export const applyLeave = async (data) => {
  const { data: result, error } = await db
    .from('leaves')
    .insert([data])
    .select()
    .single();
  if (error) throw error;
  return result;
};

export const getWorkerLeaves = async (workerId) => {
  const { data, error } = await db
    .from('leaves')
    .select('*')
    .eq('worker_id', workerId)
    .order('applied_at', { ascending: false });
  if (error) throw error;
  return data;
};

// Raw join instead of the query-builder embed: embedding workers() ran a
// separate lookup per leave row (~8s for 424 rows). The nested `workers`
// shape matches what the frontend reads on each leave.
// proof_data holds the uploaded proof image as base64 (87 MB across the table);
// list endpoints never return it, so selecting l.* dragged every blob through
// Postgres/JS only to strip it afterwards (~8s per request). List the columns
// the UI actually reads instead.
const LEAVE_SELECT = `
  SELECT l.id, l.worker_id, l.type, l.leave_date, l.start_date, l.end_date,
         l.half_start_time, l.half_end_time, l.days, l.reason, l.status,
         l.admin_remark, l.applied_at, l.updated_at,
         CASE WHEN w.id IS NULL THEN NULL
              ELSE json_build_object('name', w.name, 'login_id', w.login_id, 'email', w.email)
         END AS workers
  FROM leaves l
  LEFT JOIN workers w ON w.id = l.worker_id`;

export const getAllLeaves = async () => {
  const { rows } = await db._pool.query(`${LEAVE_SELECT} ORDER BY l.applied_at DESC NULLS LAST`);
  return rows;
};

export const getPendingLeaves = async () => {
  const { rows } = await db._pool.query(`${LEAVE_SELECT} WHERE l.status = 'pending' ORDER BY l.applied_at DESC NULLS LAST`);
  return rows;
};

export const updateLeaveStatus = async (id, status, adminRemark) => {
  const { data, error } = await db
    .from('leaves')
    .update({ status, admin_remark: adminRemark, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return data;
};

export const getLeaveById = async (id) => {
  const { rows } = await db._pool.query(`${LEAVE_SELECT} WHERE l.id = $1 LIMIT 1`, [id]);
  const data = rows[0];
  if (!data) { const e = new Error('Leave not found'); throw e; }
  return data;
};

export const getApprovedLeaves = async (workerId) => {
  const { data, error } = await db
    .from('leaves')
    .select('*')
    .eq('worker_id', workerId)
    .eq('status', 'approved')
    .order('applied_at', { ascending: false });
  if (error) throw error;
  return data;
};

export const getApprovedHalfDayLeave = async (workerId, date) => {
  const { data, error } = await db
    .from('leaves')
    .select('*')
    .eq('worker_id', workerId)
    .eq('type', 'half_day')
    .eq('status', 'approved')
    .eq('leave_date', date)
    .maybeSingle();
  if (error) throw error;
  return data;
};

// Leaves overlapping a date range (any status). Vacational rows span
// start_date..end_date; single-day rows use leave_date.
export const getLeavesInRange = async (startDate, endDate, workerId = null) => {
  let query = db
    .from('leaves')
    .select('*')
    .or(`and(leave_date.gte.${startDate},leave_date.lte.${endDate}),and(start_date.lte.${endDate},end_date.gte.${startDate})`)
    .order('applied_at', { ascending: true });
  if (workerId) query = query.eq('worker_id', workerId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
};
