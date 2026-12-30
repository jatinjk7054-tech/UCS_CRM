import { Router } from 'express';
import { authenticate } from '../middleware/authMiddleware.js';
import { requireDigitalHeadOnly } from '../utils/socialAccess.js';
import { getSocialWhatsAppEmployeeReport } from '../controllers/socialWhatsAppEmployeeReportController.js';
import { getSocialEmailEmployeeReport } from '../controllers/socialEmailEmployeeReportController.js';

// Social Panel → WhatsApp Employee Report. Strictly Digital Head only: the
// route does not admit super_admin or any other staff role.
const router = Router();
router.use(authenticate);

router.get('/whatsapp-employees', requireDigitalHeadOnly, getSocialWhatsAppEmployeeReport);
router.get('/email-employees', requireDigitalHeadOnly, getSocialEmailEmployeeReport);

export default router;
