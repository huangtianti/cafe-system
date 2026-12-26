-- The names of uploaded files. The files themselves are in the uploads folder.
ALTER TABLE settings
  ADD COLUMN logo_file text,
  ADD COLUMN khqr_file text;

-- The menu. All prices are in US cents: 250 means $2.50.
CREATE TABLE categories (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_en    text    NOT NULL,
  name_km    text    NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE menu_items (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category_id integer NOT NULL REFERENCES categories,
  name_en     text    NOT NULL,
  name_km     text    NOT NULL,
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  photo_file  text,
  is_hidden   boolean NOT NULL DEFAULT false, -- Customers do not see it.
  is_sold_out boolean NOT NULL DEFAULT false, -- Customers see it, but cannot order it.
  sort_order  integer NOT NULL DEFAULT 0
);
CREATE INDEX menu_items_category_idx ON menu_items (category_id);

-- A choice that the customer makes, such as "Size" or "Sugar".
CREATE TABLE option_groups (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name_en     text    NOT NULL,
  name_km     text    NOT NULL,
  min_choices integer NOT NULL CHECK (min_choices >= 0), -- 0 means the customer can skip it.
  max_choices integer NOT NULL CHECK (max_choices >= 1 AND max_choices >= min_choices)
);

-- One answer in a group, such as "Large", with its extra price.
CREATE TABLE options (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id    integer NOT NULL REFERENCES option_groups ON DELETE CASCADE,
  name_en     text    NOT NULL,
  name_km     text    NOT NULL,
  extra_cents integer NOT NULL DEFAULT 0 CHECK (extra_cents >= 0),
  sort_order  integer NOT NULL DEFAULT 0
);
CREATE INDEX options_group_idx ON options (group_id);

-- Which items use which groups.
CREATE TABLE menu_item_option_groups (
  menu_item_id    integer NOT NULL REFERENCES menu_items ON DELETE CASCADE,
  option_group_id integer NOT NULL REFERENCES option_groups ON DELETE CASCADE,
  PRIMARY KEY (menu_item_id, option_group_id)
);

-- Tables in the cafe. The random code is inside the QR link, so nobody can
-- guess the link of another table.
CREATE TABLE cafe_tables (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text    NOT NULL,
  code        text    NOT NULL UNIQUE DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  is_takeaway boolean NOT NULL DEFAULT false
);
-- There is always exactly one takeaway QR code.
CREATE UNIQUE INDEX one_takeaway_idx ON cafe_tables (is_takeaway) WHERE is_takeaway;
INSERT INTO cafe_tables (name, is_takeaway) VALUES ('Takeaway', true);

-- Who changed something important, and when. The app only adds rows here.
CREATE TABLE audit_log (
  id         integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_name  text        NOT NULL,
  action     text        NOT NULL,
  details    jsonb       NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
