-- One row each time a customer hands over money. It can pay for several orders
-- of one table. USD is in cents, and riel is in riel.
CREATE TABLE payments (
  id                 integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  method             text        NOT NULL CHECK (method IN ('cash', 'khqr')),
  amount_cents       integer     NOT NULL CHECK (amount_cents >= 0), -- The price of the orders together.
  exchange_rate      integer     NOT NULL CHECK (exchange_rate > 0),
  -- Only for cash: what the customer gave, and what they got back.
  received_usd_cents integer     NOT NULL DEFAULT 0 CHECK (received_usd_cents >= 0),
  received_riel      integer     NOT NULL DEFAULT 0 CHECK (received_riel >= 0),
  change_usd_cents   integer     NOT NULL DEFAULT 0 CHECK (change_usd_cents >= 0),
  change_riel        integer     NOT NULL DEFAULT 0 CHECK (change_riel >= 0),
  taken_by           text        NOT NULL, -- The person who confirmed the money.
  day                date        NOT NULL DEFAULT current_date,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_day_idx ON payments (day);

-- An order is paid when it has a payment. A refund takes the payment away
-- from the order, and stays in this table for the reports.
ALTER TABLE orders ADD COLUMN payment_id integer REFERENCES payments;
CREATE INDEX orders_payment_idx ON orders (payment_id);

CREATE TABLE refunds (
  id           integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id     integer     NOT NULL REFERENCES orders,
  payment_id   integer     NOT NULL REFERENCES payments,
  amount_cents integer     NOT NULL CHECK (amount_cents >= 0),
  reason       text        NOT NULL,
  refunded_by  text        NOT NULL,
  day          date        NOT NULL DEFAULT current_date,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refunds_day_idx ON refunds (day);

-- The cashier's screen also asks for served orders that are not paid yet.
CREATE INDEX orders_unpaid_idx ON orders (id) WHERE status = 'served' AND payment_id IS NULL;
