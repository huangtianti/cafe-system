-- Remembers which payments were already sent to Telegram, like orders.is_announced.
-- Payments from before this update count as sent, so nobody gets old messages.
ALTER TABLE payments ADD COLUMN is_announced boolean NOT NULL DEFAULT true;
ALTER TABLE payments ALTER COLUMN is_announced SET DEFAULT false;
