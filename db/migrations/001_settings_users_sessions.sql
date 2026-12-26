-- One row with the details of this cafe.
CREATE TABLE settings (
  id            integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  cafe_name_en  text    NOT NULL,
  cafe_name_km  text    NOT NULL,
  brand_color   text    NOT NULL DEFAULT '#9f1d35' CHECK (brand_color ~ '^#[0-9a-f]{6}$'),
  -- How many riel one US dollar is worth, as a whole number.
  exchange_rate integer NOT NULL DEFAULT 4000 CHECK (exchange_rate > 0)
);

INSERT INTO settings (cafe_name_en, cafe_name_km) VALUES ('My Cafe', 'ហាងកាហ្វេរបស់ខ្ញុំ');

-- Staff accounts. Customers do not have accounts.
CREATE TABLE users (
  id            integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  display_name  text        NOT NULL,
  username      text        NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,30}$'),
  password_hash text        NOT NULL,
  role          text        NOT NULL CHECK (role IN ('owner', 'cashier', 'kitchen')),
  is_active     boolean     NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Who is logged in. The connect-pg-simple library needs these three columns.
CREATE TABLE sessions (
  sid    text        PRIMARY KEY,
  sess   json        NOT NULL,
  expire timestamptz NOT NULL
);
CREATE INDEX sessions_expire_idx ON sessions (expire);
