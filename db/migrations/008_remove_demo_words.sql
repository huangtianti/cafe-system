-- The demo cafe had words such as "(SAMPLE)" and "Sample Owner" on its screens.
-- This changes only those exact words. A name that somebody chose stays.
UPDATE settings SET cafe_name_en = 'Krama Cup' WHERE cafe_name_en = 'Krama Cup (SAMPLE)';
UPDATE settings SET cafe_name_km = 'ក្រមាខាប់' WHERE cafe_name_km = 'ក្រមាខាប់ (គំរូ)';

CREATE TEMPORARY TABLE new_names (old_name text, new_name text) ON COMMIT DROP;
INSERT INTO new_names VALUES
  ('Sample Owner', 'Owner'), ('Sample Cashier', 'Cashier'), ('Sample Kitchen', 'Kitchen'), ('Sample data', 'Setup');

UPDATE users SET display_name = new_name FROM new_names WHERE display_name = old_name AND username LIKE 'demo-%';

-- Orders, payments and the activity log keep their own copy of the name.
UPDATE orders SET created_by = new_name FROM new_names WHERE created_by = old_name;
UPDATE payments SET taken_by = new_name FROM new_names WHERE taken_by = old_name;
UPDATE refunds SET refunded_by = new_name FROM new_names WHERE refunded_by = old_name;
UPDATE audit_log SET user_name = new_name FROM new_names WHERE user_name = old_name;
UPDATE audit_log SET details = details || jsonb_build_object('displayName', new_name)
  FROM new_names WHERE details ->> 'displayName' = old_name;
