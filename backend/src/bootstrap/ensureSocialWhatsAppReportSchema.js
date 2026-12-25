import db from '../config/db.js';

// Safe boot-time twin of migration 212. The WhatsApp Employee Report reads
// attribution columns and a few range indexes that older databases do not have.
export async function ensureSocialWhatsAppReportSchema() {
  await db._pool.query(`
    ALTER TABLE whatsapp_bulk_recipients
      ADD COLUMN IF NOT EXISTS sent_by_user_id TEXT,
      ADD COLUMN IF NOT EXISTS sent_by_name TEXT;
  `);
  await db._pool.query(`
    ALTER TABLE campaigns
      ADD COLUMN IF NOT EXISTS created_by_user_id TEXT;
  `);
  await db._pool.query(
    `CREATE INDEX IF NOT EXISTS idx_whatsapp_bulk_recipients_created_at
       ON whatsapp_bulk_recipients(created_at);`,
  );
  await db._pool.query(
    `CREATE INDEX IF NOT EXISTS idx_whatsapp_bulk_recipients_sent_by_user_id
       ON whatsapp_bulk_recipients(sent_by_user_id);`,
  );
  await db._pool.query(
    `CREATE INDEX IF NOT EXISTS idx_campaigns_created_by_user_id
       ON campaigns(created_by_user_id);`,
  );
  await db._pool.query(
    `CREATE INDEX IF NOT EXISTS idx_messages_outbound_service_created_at
       ON messages(created_at)
       WHERE direction = 'outbound' AND message_category = 'service';`,
  );
}

export default ensureSocialWhatsAppReportSchema;
