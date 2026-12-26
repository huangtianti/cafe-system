-- What the cashier and the kitchen do with an order.
ALTER TABLE orders
  ADD COLUMN created_by       text, -- The cashier's name. Empty when a customer sent it.
  -- total_cents is the price after this discount.
  ADD COLUMN discount_percent integer     NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
  ADD COLUMN discount_cents   integer     NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  ADD COLUMN discount_reason  text        NOT NULL DEFAULT '',
  ADD COLUMN cancel_reason    text        NOT NULL DEFAULT '',
  ADD COLUMN accepted_at      timestamptz,
  ADD COLUMN edited_at        timestamptz,
  ADD COLUMN preparing_at     timestamptz,
  ADD COLUMN ready_at         timestamptz,
  ADD COLUMN served_at        timestamptz,
  ADD COLUMN cancelled_at     timestamptz,
  -- Goes up with each change. It stops two people from changing the same
  -- order without seeing each other's work.
  ADD COLUMN version          integer     NOT NULL DEFAULT 1;

-- The screens ask for the open orders every few seconds.
CREATE INDEX orders_open_idx ON orders (id) WHERE status IN ('waiting', 'new', 'preparing', 'ready');

-- The largest discount that a cashier can give. The owner has no limit.
ALTER TABLE settings
  ADD COLUMN max_discount_percent integer NOT NULL DEFAULT 10 CHECK (max_discount_percent BETWEEN 0 AND 100);
