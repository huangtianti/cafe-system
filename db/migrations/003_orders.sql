-- The last order number of each day. Numbers start again at 1 every morning,
-- because the staff call them out: "Number 12!"
CREATE TABLE order_days (
  day         date    PRIMARY KEY,
  last_number integer NOT NULL
);

-- Names, prices and the exchange rate are copied into each order, so an old
-- order never changes when the owner changes the menu.
CREATE TABLE orders (
  id            integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- The random code in the link of the customer's status page.
  code          text        NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  -- Made by the phone. If the phone sends the same order twice, only one is saved.
  request_key   text        UNIQUE,
  day           date        NOT NULL DEFAULT current_date,
  number        integer     NOT NULL,
  table_id      integer     REFERENCES cafe_tables ON DELETE SET NULL,
  table_name    text        NOT NULL,
  is_takeaway   boolean     NOT NULL,
  status        text        NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'new', 'preparing', 'ready', 'served', 'cancelled')),
  note          text        NOT NULL DEFAULT '',
  exchange_rate integer     NOT NULL CHECK (exchange_rate > 0),
  total_cents   integer     NOT NULL CHECK (total_cents >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (day, number)
);

CREATE TABLE order_items (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id     integer NOT NULL REFERENCES orders ON DELETE CASCADE,
  menu_item_id integer REFERENCES menu_items ON DELETE SET NULL,
  name_en      text    NOT NULL,
  name_km      text    NOT NULL,
  price_cents  integer NOT NULL CHECK (price_cents >= 0), -- One piece, without options.
  quantity     integer NOT NULL CHECK (quantity > 0),
  total_cents  integer NOT NULL CHECK (total_cents >= 0), -- All pieces, with options.
  note         text    NOT NULL DEFAULT ''
);
CREATE INDEX order_items_order_idx ON order_items (order_id);
CREATE INDEX order_items_menu_item_idx ON order_items (menu_item_id);

CREATE TABLE order_item_options (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_item_id integer NOT NULL REFERENCES order_items ON DELETE CASCADE,
  group_name_en text    NOT NULL,
  group_name_km text    NOT NULL,
  name_en       text    NOT NULL,
  name_km       text    NOT NULL,
  extra_cents   integer NOT NULL CHECK (extra_cents >= 0)
);
CREATE INDEX order_item_options_item_idx ON order_item_options (order_item_id);
