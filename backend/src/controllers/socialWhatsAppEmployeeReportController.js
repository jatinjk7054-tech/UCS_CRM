import {
  loadWhatsAppEmployeeReport,
  resolveReportRange,
} from '../services/socialWhatsAppEmployeeReportService.js';

export async function getSocialWhatsAppEmployeeReport(req, res) {
  try {
    const range = resolveReportRange(req.query);
    const report = await loadWhatsAppEmployeeReport(range);
    res.set('Cache-Control', 'no-store');
    return res.json(report);
  } catch (error) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error('[social-employee-report] failed:', error?.message || error);
    return res.status(500).json({ message: 'Could not load the WhatsApp employee report.' });
  }
}
