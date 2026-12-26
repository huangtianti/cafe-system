-- Remembers which orders were already sent to Telegram, so a restart of the
-- app does not send an order again or forget one.
ALTER TABLE orders ADD COLUMN is_announced boolean NOT NULL DEFAULT false;
