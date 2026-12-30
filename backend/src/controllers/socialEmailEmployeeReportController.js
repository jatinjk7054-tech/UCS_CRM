import {
  resolveReportRange,
} from '../services/socialWhatsAppEmployeeReportService.js';
import { loadEmailEmployeeReport } from '../services/socialEmailEmployeeReportService.js';

export async function getSocialEmailEmployeeReport(req, res) {
  try {
    const range = resolveReportRange(req.query);
    const report = await loadEmailEmployeeReport(range);
    res.set('Cache-Control', 'no-store');
    return res.json(report);
  } catch (error) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error('[social-email-employee-report] failed:', error?.message || error);
    return res.status(500).json({ message: 'Could not load the email employee report.' });
  }
}
