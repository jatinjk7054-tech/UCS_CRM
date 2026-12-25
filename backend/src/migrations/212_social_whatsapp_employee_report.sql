-- 212_social_whatsapp_employee_report.sql
--
-- Sender attribution and report indexes for the Social Panel's WhatsApp
-- Employee Report. Template sends (bulk campaigns and single template sends)
-- had no sender id, and direct-chat message rows were logged with a NULL
-- user_id. Both now record the authenticated employee so the Digital Head can
-- review sent / delivered / read / failed counts employee-wise and day-wise.
--
-- Rollback:
--   DROP INDEX IF EXISTS idx_messages_outbound_service_created_at;
--   DROP INDEX IF EXISTS idx_campaigns_created_by_user_id;
--   DROP INDEX IF EXISTS idx_whatsapp_bulk_recipients_sent_by_user_id;
--   DROP INDEX IF EXISTS idx_whatsapp_bulk_recipients_created_at;
--   ALTER TABLE campaigns DROP COLUMN IF EXISTS created_by_user_id;
--   ALTER TABLE whatsapp_bulk_recipients
--     DROP COLUMN IF EXISTS sent_by_user_id,
--     DROP COLUMN IF EXISTS sent_by_name;

ALTER TABLE whatsapp_bulk_recipients
  ADD COLUMN IF NOT EXISTS sent_by_user_id TEXT,
  ADD COLUMN IF NOT EXISTS sent_by_name TEXT;

ALTER TABLE campaigns
  ADD COLUMN IF NOT EXISTS created_by_user_id TEXT;

CREATE INDEX IF NOT EXISTS idx_whatsapp_bulk_recipients_created_at
  ON whatsapp_bulk_recipients(created_at);

CREATE INDEX IF NOT EXISTS idx_whatsapp_bulk_recipients_sent_by_user_id
  ON whatsapp_bulk_recipients(sent_by_user_id);

CREATE INDEX IF NOT EXISTS idx_campaigns_created_by_user_id
  ON campaigns(created_by_user_id);

-- The report's direct-chat slice is outbound service messages in a send-time
-- range. A partial index keeps that slice small even as the shared messages
-- table (inbound replies, FRO replies, templates, automation) grows.
CREATE INDEX IF NOT EXISTS idx_messages_outbound_service_created_at
  ON messages(created_at)
  WHERE direction = 'outbound' AND message_category = 'service';
