import {
  getTodayAttendance,
  createAttendance,
  getAttendanceById,
  getAttendanceByWorkerDate,
  updateAttendance,
  getMonthlyLateMinutes,
  getAttendanceHistory,
  deleteAttendance,
  getMonthlyAttendance,
  getTodayAttendanceAll,
  getFirstQRCode,
} from '../models/attendanceModel.js';
import db from '../config/db.js';
import { getQRByCode } from '../models/qrModel.js';
import { getSetting } from '../models/settingsModel.js';
import { getApprovedHalfDayLeave, getApprovedLeaves } from '../models/leaveModel.js';
import { getAllAttendance } from '../models/attendanceModel.js';
import { getAllWorkers, getWorkerById } from '../models/workerModel.js';
import { haversineDistance } from '../utils/geo.js';
import { calculateAttendanceStatus } from '../utils/attendanceStatus.js';
import { isVoluntarySunday } from '../utils/sundayRules.js';
import { resolvePunchTime } from '../utils/punchTime.js';
import { attachSignedSelfieUrls, attachSignedSelfieUrlsToList } from '../services/signatureMediaLink.js';

const MAX_LATE_MINUTES = 180;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function getIstTime(date = new Date()) {
  return new Date(date.getTime() + IST_OFFSET_MS);
}

function istDateStr(date = new Date()) {
  const ist = getIstTime(date);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function getOfficeStart(workerId) {
  if (workerId) {
    try {
      const worker = await getWorkerById(workerId);
      if (worker?.shift_start_time) {
        const [h, m] = worker.shift_start_time.split(':').map(Number);
        return { hour: h || 10, minute: m || 0 };
      }
    } catch (_) {}
  }
  const val = await getSetting('office_start_time');
  if (!val) return { hour: 10, minute: 0 };
  const [h, m] = val.split(':').map(Number);
  return { hour: h || 10, minute: m || 0 };
}

async function getOfficeEnd(workerId) {
  if (workerId) {
    try {
      const worker = await getWorkerById(workerId);
      if (worker?.shift_end_time) {
        const [h, m] = worker.shift_end_time.split(':').map(Number);
        return { hour: h || 19, minute: m || 0 };
      }
    } catch (_) {}
  }
  const val = await getSetting('office_end_time');
  if (!val) return { hour: 19, minute: 0 };
  const [h, m] = val.split(':').map(Number);
  return { hour: h || 19, minute: m || 0 };
}
async function calculateLateMinutes(punchInTime, workerId) {
  const ist = getIstTime(new Date(punchInTime));
  const h = ist.getUTCHours();
  const m = ist.getUTCMinutes();
  // A voluntary Sunday has no office start time — arriving late is impossible.
  if (isVoluntarySunday(istDateStr(new Date(punchInTime)))) return 0;

  // If the punch-in is late enough to count as a half-day, the day is already
  // penalised as a half-day — the late minutes must not also be charged.
  if (await isHalfDayByLatePunch(punchInTime, workerId)) return 0;

  let effectiveStart = await getOfficeStart(workerId);
  const todayHalfDay = await getApprovedHalfDayLeave(workerId, istDateStr(new Date(punchInTime)));
  if (todayHalfDay && todayHalfDay.half_start_time) {
    const [hd, hm] = todayHalfDay.half_start_time.split(':').map(Number);
    effectiveStart = { hour: hd, minute: hm };
  }

  return (h > effectiveStart.hour || (h === effectiveStart.hour && m > effectiveStart.minute))
    ? (h - effectiveStart.hour) * 60 + m - effectiveStart.minute
    : 0;
}

async function isHalfDayByLatePunch(punchInTime, workerId) {
  const todayHalfDay = await getApprovedHalfDayLeave(workerId, istDateStr(new Date(punchInTime)));
  if (todayHalfDay && todayHalfDay.half_start_time) return false;
  const start = await getOfficeStart(workerId);
  const startMin = start.hour * 60 + start.minute;
  const ist = getIstTime(new Date(punchInTime));
  const punchMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return (punchMin - startMin) >= 240;
}

async function isHalfDayByEarlyPunchOut(punchOutTime, workerId) {
  const todayHalfDay = await getApprovedHalfDayLeave(workerId, istDateStr(new Date(punchOutTime)));
  if (todayHalfDay && todayHalfDay.half_start_time) return false;
  const end = await getOfficeEnd(workerId);
  const endMin = end.hour * 60 + end.minute;
  const ist = getIstTime(new Date(punchOutTime));
  const punchMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return (endMin - punchMin) >= 180;
}

export const punchIn = async (req, res) => {
  try {
    const { code, latitude, longitude, punch_time, punch_method } = req.body;
    if (!code || latitude === undefined || longitude === undefined) {
      return res.status(400).json({ message: 'QR code, latitude, and longitude are required' });
    }

    const { time: punchTime, error: timeError } = resolvePunchTime(punch_time);
    if (timeError) return res.status(400).json({ message: timeError });

    // The QR/selfie flow that produced this punch, for the audit trail.
    const method = punch_method == null ? null : String(punch_method).slice(0, 20);

    // A punch queued offline belongs to the day it happened, not the day it
    // finally reaches the server.
    const punchDate = istDateStr(punchTime);
    const today = istDateStr();

    const qr = await getQRByCode(code);
    if (!qr) {
      return res.status(404).json({ message: 'Invalid QR code' });
    }

    const distance = haversineDistance(qr.latitude, qr.longitude, latitude, longitude);
    if (distance > qr.radius_meters) {
      return res.status(403).json({
        message: `Outside range (${Math.round(distance)}m / ${qr.radius_meters}m)`,
      });
    }

    const existing = await getAttendanceByWorkerDate(req.user.id, punchDate);
    if (existing && existing.punch_in_time) {
      return res.status(400).json({
        message: punchDate === today ? 'Already punched in today' : `Already punched in for ${punchDate}`,
      });
    }

    const lateMinutes = await calculateLateMinutes(punchTime, req.user.id);
    const status = await calculateAttendanceStatus({ workerId: req.user.id, punchInTime: punchTime });

    if (existing) {
      const updated = await updateAttendance(existing.id, {
        punch_in_time: punchTime.toISOString(),
        punch_in_lat: latitude,
        punch_in_lng: longitude,
        late_minutes: lateMinutes,
        status,
        ...(method ? { punch_method: method } : {}),
      });
      return res.json({ message: 'Punch in recorded', attendance: updated, lateMinutes, date: punchDate });
    }

    const attendance = await createAttendance({
      worker_id: req.user.id,
      date: punchDate,
      punch_in_time: punchTime.toISOString(),
      punch_in_lat: latitude,
      punch_in_lng: longitude,
      late_minutes: lateMinutes,
      status,
      ...(method ? { punch_method: method } : {}),
    });

    return res.status(201).json({ message: 'Punch in recorded', attendance, lateMinutes, date: punchDate });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const punchOut = async (req, res) => {
  try {
    const { latitude, longitude, punch_time, punch_method } = req.body;
    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ message: 'Latitude and longitude are required' });
    }

    const { time: punchTime, error: timeError } = resolvePunchTime(punch_time);
    if (timeError) return res.status(400).json({ message: timeError });

    const method = punch_method == null ? null : String(punch_method).slice(0, 20);

    const punchDate = istDateStr(punchTime);
    const today = istDateStr();
    const dayLabel = punchDate === today ? 'today' : punchDate;

    // Same day the punch happened — a queued punch-out must close that day's
    // record, never whatever happens to be open when the sync finally runs.
    const existing = await getAttendanceByWorkerDate(req.user.id, punchDate);
    if (!existing || !existing.punch_in_time) {
      return res.status(400).json({ message: `No punch in record for ${dayLabel}` });
    }
    if (existing.punch_out_time) {
      return res.status(400).json({ message: `Already punched out ${dayLabel}` });
    }

    const punchInAt = new Date(existing.punch_in_time);
    if (punchTime.getTime() <= punchInAt.getTime()) {
      return res.status(400).json({ message: 'Punch out time is before the punch in time' });
    }

    const MIN_PUNCHOUT_MINUTES = 5;
    const elapsedMin = (punchTime.getTime() - punchInAt.getTime()) / 60000;
    if (elapsedMin < MIN_PUNCHOUT_MINUTES) {
      const remainingSec = Math.ceil(MIN_PUNCHOUT_MINUTES * 60 - elapsedMin * 60);
      return res.status(400).json({
        message: `Punch out is available after ${MIN_PUNCHOUT_MINUTES} minutes (${remainingSec}s remaining)`,
      });
    }

    const updates = {
      punch_out_time: punchTime.toISOString(),
      punch_out_lat: latitude,
      punch_out_lng: longitude,
      ...(method ? { punch_method: method } : {}),
    };
    if (existing.status !== 'leave' && existing.status !== 'absent') {
      updates.status = await calculateAttendanceStatus({
        workerId: req.user.id,
        punchInTime: existing.punch_in_time,
        punchOutTime: punchTime,
      });
      // A half-day caused by a late arrival must not also carry late minutes.
      if (updates.status === 'half-day' && await isHalfDayByLatePunch(existing.punch_in_time, req.user.id)) {
        updates.late_minutes = 0;
      }
    }
    const updated = await updateAttendance(existing.id, updates);

    const hoursWorked = ((punchTime.getTime() - punchInAt.getTime()) / 3600000).toFixed(1);

    return res.json({ message: 'Punch out recorded', attendance: updated, hoursWorked, date: punchDate });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const todayStatus = async (req, res) => {
  try {
    const record = await getTodayAttendance(req.user.id);
    // Stored selfie URLs are raw and 403 now that the bucket is private; sign
    // them on the way out. Never persisted -- the column keeps the plain URL.
    await attachSignedSelfieUrls(record);
    const lateUsed = await getMonthlyLateMinutes(req.user.id);
    const [officeStart, officeEnd] = await Promise.all([
      getOfficeStart(req.user.id),
      getOfficeEnd(req.user.id),
    ]);
    const fmt = (o) => `${o.hour.toString().padStart(2, '0')}:${o.minute.toString().padStart(2, '0')}`;
    return res.json({
      attendance: record || null,
      lateUsed,
      lateRemaining: MAX_LATE_MINUTES - lateUsed,
      officeStartTime: fmt(officeStart),
      officeEndTime: fmt(officeEnd),
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

function expandLeaveDates(leave) {
  const dates = [];
  if ((leave.type === 'full_day' || leave.type === 'emergency') && leave.leave_date) {
    dates.push(leave.leave_date);
  } else if (leave.type === 'half_day' && leave.leave_date) {
    dates.push(leave.leave_date);
  } else if ((leave.type === 'vacational' || leave.type === 'holiday') && leave.start_date && leave.end_date) {
    const start = new Date(leave.start_date + 'T00:00:00+05:30');
    const end = new Date(leave.end_date + 'T00:00:00+05:30');
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      dates.push(`${y}-${m}-${day}`);
    }
  }
  return dates;
}

export const createAttendanceByHR = async (req, res) => {
  try {
    const { worker_id, date, punch_in_time, punch_out_time, status, late_minutes } = req.body;
    if (!worker_id || !date) {
      return res.status(400).json({ message: 'worker_id and date are required' });
    }
    const record = {
      worker_id,
      date,
      punch_in_time: punch_in_time || null,
      punch_out_time: punch_out_time || null,
      status: status || 'present',
      late_minutes: late_minutes || 0,
    };
    const result = await createAttendance(record);
    return res.status(201).json({ message: 'Attendance created', attendance: result });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

// One-time repair for stale half-day statuses created before punch-out
// recalculation was enforced. Only records with both punch times are eligible.
export const repairHalfDayRecords = async (req, res) => {
  try {
    const fromDate = '2026-08-01';
    const { data: records, error } = await db
      .from('attendance')
      .select('id, worker_id, date, status, punch_in_time, punch_out_time')
      .eq('status', 'half-day')
      .gte('date', fromDate)
      .not('punch_in_time', 'is', null)
      .not('punch_out_time', 'is', null)
      .order('date', { ascending: true });
    if (error) throw error;

    let updatedCount = 0;
    let skippedCount = 0;
    for (const record of records || []) {
      const status = await calculateAttendanceStatus({
        workerId: record.worker_id,
        punchInTime: record.punch_in_time,
        punchOutTime: record.punch_out_time,
      });
      if (status === 'half-day') {
        skippedCount++;
        continue;
      }
      await updateAttendance(record.id, { status });
      updatedCount++;
    }

    return res.json({
      fromDate,
      scanned: records?.length || 0,
      updated: updatedCount,
      preserved: skippedCount,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

const BUCKET_NAME = 'worker-documents';

const ensureBucket = async () => {
  const { data: buckets } = await db.storage.listBuckets();
  const exists = buckets?.some((b) => b.name === BUCKET_NAME);
  if (!exists) {
    await db.storage.createBucket(BUCKET_NAME, { public: true });
  }
};

export const hrSelfiePunch = async (req, res) => {
  try {
    const { worker_id, type, selfie_base64, mime_type, latitude, longitude } = req.body;

    if (!worker_id) {
      return res.status(400).json({ message: 'worker_id is required' });
    }
    if (!type || !['punch_in', 'punch_out'].includes(type)) {
      return res.status(400).json({ message: 'type must be punch_in or punch_out' });
    }
    if (!selfie_base64) {
      return res.status(400).json({ message: 'Selfie image is required' });
    }
    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ message: 'Latitude and longitude are required' });
    }

    const worker = await getWorkerById(worker_id);
    if (!worker) {
      return res.status(404).json({ message: 'Worker not found' });
    }

    const qr = await getFirstQRCode();
    if (!qr) {
      return res.status(404).json({ message: 'No office location configured' });
    }
    const distance = haversineDistance(qr.latitude, qr.longitude, latitude, longitude);
    if (distance > qr.radius_meters) {
      return res.status(403).json({
        message: `Outside range (${Math.round(distance)}m / ${qr.radius_meters}m)`,
      });
    }

    await ensureBucket();
    const buffer = Buffer.from(selfie_base64, 'base64');
    const contentType = mime_type || 'image/jpeg';
    const ext = contentType.split('/')[1] || 'jpg';
    const fileName = `selfies/${worker_id}_${type}_${Date.now()}.${ext}`;

    const { error: uploadError } = await db.storage
      .from(BUCKET_NAME)
      .upload(fileName, buffer, { contentType, upsert: true });
    if (uploadError) {
      return res.status(500).json({ message: 'Upload failed: ' + uploadError.message });
    }

    const { data: publicUrlData } = db.storage
      .from(BUCKET_NAME)
      .getPublicUrl(fileName);
    const selfieUrl = publicUrlData?.publicUrl;

    const now = new Date();
    const existing = await getTodayAttendance(worker_id);

    if (type === 'punch_in') {
      if (existing && existing.punch_in_time) {
        return res.status(400).json({ message: 'Already punched in today' });
      }

      const lateMinutes = await calculateLateMinutes(now, worker_id);
      const status = await calculateAttendanceStatus({ workerId: worker_id, punchInTime: now });

      if (existing) {
      const updated = await updateAttendance(existing.id, {
          punch_in_time: now.toISOString(),
          punch_in_lat: latitude,
          punch_in_lng: longitude,
          punch_in_selfie_url: selfieUrl,
          late_minutes: lateMinutes,
          status,
          selfie_status: 'approved',
        });
        await attachSignedSelfieUrls(updated);
        return res.json({ message: 'Punch-in recorded', attendance: updated, lateMinutes });
      }

      const attendance = await createAttendance({
        worker_id,
        date: istDateStr(now),
        punch_in_time: now.toISOString(),
        punch_in_lat: latitude,
        punch_in_lng: longitude,
        punch_in_selfie_url: selfieUrl,
        late_minutes: lateMinutes,
        status,
        selfie_status: 'approved',
      });
      await attachSignedSelfieUrls(attendance);
      return res.status(201).json({ message: 'Punch-in recorded', attendance, lateMinutes });
    }

    if (type === 'punch_out') {
      if (!existing || !existing.punch_in_time) {
        return res.status(400).json({ message: 'No punch in record for today' });
      }
      if (existing.punch_out_time) {
        return res.status(400).json({ message: 'Already punched out today' });
      }

      const updates = {
        punch_out_time: now.toISOString(),
        punch_out_lat: latitude,
        punch_out_lng: longitude,
        punch_out_selfie_url: selfieUrl,
        selfie_status: 'approved',
      };
      if (existing.status !== 'leave' && existing.status !== 'absent') {
        updates.status = await calculateAttendanceStatus({
          workerId: worker_id,
          punchInTime: existing.punch_in_time,
          punchOutTime: now,
        });
      }
      const updated = await updateAttendance(existing.id, updates);
      await attachSignedSelfieUrls(updated);
      return res.json({ message: 'Punch-out recorded', attendance: updated });
    }
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const updateAttendanceRecord = async (req, res) => {
  try {
    const { id } = req.params;
    const { punch_in_time, punch_out_time, status, late_minutes, date } = req.body;
    const updates = {};
    if (punch_in_time !== undefined) updates.punch_in_time = punch_in_time;
    if (punch_out_time !== undefined) updates.punch_out_time = punch_out_time;
    if (status !== undefined) updates.status = status;
    if (late_minutes !== undefined) updates.late_minutes = late_minutes;
    if (date !== undefined) updates.date = date;

    const existing = (punch_in_time !== undefined || punch_out_time !== undefined) ? await getAttendanceById(id) : null;
    if (punch_in_time !== undefined) {
      if (punch_in_time === null) {
        updates.late_minutes = 0;
        if (status === undefined) updates.status = 'absent';
      } else if (late_minutes === undefined || (existing && existing.punch_in_time !== punch_in_time)) {
        if (existing) {
          if (await isHalfDayByLatePunch(punch_in_time, existing.worker_id)) {
            updates.late_minutes = 0;
            if (status === undefined) updates.status = 'half-day';
          } else {
            updates.late_minutes = await calculateLateMinutes(punch_in_time, existing.worker_id);
            if (status === undefined) updates.status = updates.late_minutes > 0 ? 'late' : 'present';
          }
        }
      }
    }
    if (status === undefined && existing && existing.status !== 'leave' && existing.status !== 'absent') {
      const nextPunchIn = punch_in_time !== undefined ? punch_in_time : existing.punch_in_time;
      const nextPunchOut = punch_out_time !== undefined ? punch_out_time : existing.punch_out_time;
      if (nextPunchIn && nextPunchOut) {
        const newStatus = await calculateAttendanceStatus({
          workerId: existing.worker_id,
          punchInTime: nextPunchIn,
          punchOutTime: nextPunchOut,
        });
        updates.status = newStatus;
        if (newStatus === 'half-day' && await isHalfDayByLatePunch(nextPunchIn, existing.worker_id)) {
          updates.late_minutes = 0;
        }
      } else if (nextPunchIn && !nextPunchOut && punch_in_time !== undefined) {
        // keep status already set above
      }
    }

    const result = await updateAttendance(id, updates);
    return res.json({ message: 'Attendance updated', attendance: result });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

// Lightweight dashboard feed: only date + status for the previous month,
// current month and last 7 days. The full /attendance/all payload is ~7 MB of
// rows + worker embeddings, which made the HR Overview wait seconds to paint.
export const getAttendanceOverview = async (req, res) => {
  try {
    const IST_OFFSET = 5.5 * 60 * 60 * 1000;
    const ist = new Date(Date.now() + IST_OFFSET);
    const today = ist.toISOString().slice(0, 10);
    const y = ist.getUTCFullYear();
    const m = ist.getUTCMonth();
    const prevFirst = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
    const weekStart = new Date(Date.UTC(y, m, ist.getUTCDate() - 6)).toISOString().slice(0, 10);
    const from = prevFirst < weekStart ? prevFirst : weekStart;
    const { rows } = await db._pool.query(
      `SELECT date::text AS date, status FROM attendance WHERE date >= $1::date AND date <= $2::date`,
      [from, today]
    );
    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

// Lightweight attendance range feed for the HR Attendance command page.
// Returns only the columns the punch log / history tables show (with the
// worker's name, department and NGO), avoiding the multi-MB /attendance/all
// payload of full rows + signed selfie URLs.
export const getAttendanceHrRange = async (req, res) => {
  try {
    const IST_OFFSET = 5.5 * 60 * 60 * 1000;
    const today = new Date(Date.now() + IST_OFFSET).toISOString().slice(0, 10);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? req.query.from : today;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? req.query.to : today;
    const { rows } = await db._pool.query(
      `SELECT a.id, a.worker_id, a.date::text AS date, a.status, a.punch_in_time, a.punch_out_time,
              a.late_minutes, a.punch_method,
              (a.punch_in_selfie_url IS NOT NULL OR a.punch_out_selfie_url IS NOT NULL) AS has_selfie,
              w.name AS worker_name, w.login_id, w.department, w.ngo_id,
              w.shift_start_time, w.shift_end_time
       FROM attendance a
       LEFT JOIN workers w ON w.id = a.worker_id
       WHERE a.date >= $1::date AND a.date <= $2::date
       ORDER BY a.date DESC, a.punch_in_time ASC NULLS LAST`,
      [from, to]
    );
    return res.json(rows);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const listAll = async (req, res) => {
  try {
    let records = await getAllAttendance();
    const ngoId = ['hr', 'accounts'].includes(req.user.role) ? null : (req.user.ngo_id || req.query.ngo_id);
    const workers = await getAllWorkers(ngoId || undefined);
    const workerIds = new Set(workers.filter((w) => w.is_test !== true).map((w) => w.id));
    records = records.filter((r) => workerIds.has(r.worker_id));
    for (const r of records) {
      if (r.punch_in_time && r.punch_out_time) {
        const pi = new Date(r.punch_in_time).getTime();
        const po = new Date(r.punch_out_time).getTime();
        const diffMs = po - pi;
        const hours = Math.floor(diffMs / 3600000);
        const minutes = Math.floor((diffMs % 3600000) / 60000);
        r.hours_worked = `${hours}h ${minutes}m`;
      } else {
        r.hours_worked = null;
      }
    }
    await attachSignedSelfieUrlsToList(records);
    return res.json(records);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const getWorkerMonthlyAttendance = async (req, res) => {
  try {
    const { id } = req.params;
    const { month } = req.query;
    if (!month) {
      return res.status(400).json({ message: 'month query parameter is required (YYYY-MM)' });
    }
    const startDate = month + '-01';
    const [y, m] = month.split('-').map(Number);
    // Last day of the month as a plain YYYY-MM-DD string. Formatting the
    // locally-constructed date through toISOString() converts it to UTC, so on
    // any server east of UTC (IST is +5:30) midnight on the 1st of next month
    // became 18:30Z on the last day — one day earlier. That silently dropped
    // the final day of every month from the attendance calendar.
    const lastDay = new Date(y, m, 0).getDate();
    const endDate = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const records = await getMonthlyAttendance(id, startDate, endDate);

    const allLeaves = await getApprovedLeaves(id);
    const approvedLeaves = allLeaves.filter(l => {
      const leaveStart = l.leave_date || l.start_date;
      const leaveEnd = l.leave_date || l.end_date;
      return leaveStart && leaveStart <= endDate && (!leaveEnd || leaveEnd >= startDate);
    });
    const leaveByDate = {};
    for (const leave of approvedLeaves) {
      for (const date of expandLeaveDates(leave)) {
        if (date >= startDate && date <= endDate) {
          leaveByDate[date] = true;
        }
      }
    }

    const recordDates = new Set(records.map((r) => r.date));
    for (const [date] of Object.entries(leaveByDate)) {
      if (!recordDates.has(date)) {
        records.push({ date, status: 'leave', late_minutes: 0, hours_worked: null });
      }
    }

    records.sort((a, b) => a.date.localeCompare(b.date));
    await attachSignedSelfieUrlsToList(records);
    return res.json(records);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const myHistory = async (req, res) => {
  try {
    const records = await getAttendanceHistory(req.user.id);
    const approvedLeaves = await getApprovedLeaves(req.user.id);

    const leaveByDate = {};
    for (const leave of approvedLeaves) {
      for (const date of expandLeaveDates(leave)) {
        leaveByDate[date] = true;
      }
    }

    const recordDates = new Set(records.map((r) => r.date));
    for (const [date, _] of Object.entries(leaveByDate)) {
      if (!recordDates.has(date)) {
        records.push({ date, status: 'leave', late_minutes: 0, hours_worked: null });
        recordDates.add(date);
      }
    }

    const today = istDateStr();
    let earliestDate = today;
    for (const r of records) {
      if (r.date && r.date < earliestDate) earliestDate = r.date;
    }
    if (records.length === 0) {
      const threeMonthsAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      earliestDate = istDateStr(threeMonthsAgo);
    }

    const d = new Date(earliestDate + 'T00:00:00+05:30');
    const end = new Date(today + 'T00:00:00+05:30');
    while (d <= end) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${day}`;
      const wd = d.getUTCDay();
      if (wd !== 0 && dateStr < today && !recordDates.has(dateStr)) {
        records.push({ date: dateStr, status: 'absent', late_minutes: 0, hours_worked: null });
      }
      d.setUTCDate(d.getUTCDate() + 1);
    }

    for (const r of records) {
      if (r.punch_in_time && r.punch_out_time) {
        const pi = new Date(r.punch_in_time).getTime();
        const po = new Date(r.punch_out_time).getTime();
        const diffMs = po - pi;
        const hours = Math.floor(diffMs / 3600000);
        const minutes = Math.floor((diffMs % 3600000) / 60000);
        r.hours_worked = `${hours}h ${minutes}m`;
      } else {
        r.hours_worked = null;
      }
    }

    records.sort((a, b) => {
      if (a.date > b.date) return -1;
      if (a.date < b.date) return 1;
      return 0;
    });

    await attachSignedSelfieUrlsToList(records);
    return res.json(records);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const deleteAttendanceRecord = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await getAttendanceById(id);
    if (!existing) {
      return res.status(404).json({ message: 'Attendance record not found' });
    }
    const result = await deleteAttendance(id);
    return res.json({ message: 'Attendance deleted', attendance: result });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const verifySelfie = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status || !['verified', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'status must be verified or rejected' });
    }

    const existing = await getAttendanceById(id);
    if (!existing) {
      return res.status(404).json({ message: 'Attendance record not found' });
    }
    if (!existing.selfie_status || existing.selfie_status !== 'pending') {
      return res.status(400).json({ message: 'No pending selfie to verify' });
    }

    if (status === 'verified') {
      const updates = { selfie_status: 'verified' };
      if (existing.punch_in_time && existing.punch_out_time && existing.status !== 'leave' && existing.status !== 'absent') {
        updates.status = await calculateAttendanceStatus({
          workerId: existing.worker_id,
          punchInTime: existing.punch_in_time,
          punchOutTime: existing.punch_out_time,
        });
      }
      const updated = await updateAttendance(id, updates);
      await attachSignedSelfieUrls(updated);
      return res.json({ message: 'Selfie verified', attendance: updated });
    }

    await attachSignedSelfieUrls(existing);
    await deleteAttendance(id);
    return res.json({ message: 'Selfie rejected — attendance record deleted', attendance: existing });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const todayAll = async (req, res) => {
  try {
    const records = await getTodayAttendanceAll();
    await attachSignedSelfieUrlsToList(records);
    return res.json(records);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};
