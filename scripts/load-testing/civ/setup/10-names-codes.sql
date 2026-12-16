-- 10-names-codes.sql  READ ONLY.  Step 6 of setup/README.md.
--
-- Item names and patient codes for k6's data/stores.json: the top items and patients per busy
-- store in 09d's /tmp/k6-items.csv and /tmp/k6-patients.csv. Writes /tmp/k6-item-names.csv and
-- /tmp/k6-patient-codes.csv and prints only counts. Patient codes stay on the server: build
-- stores.json there (setup/build_k6_data.py) and don't copy the CSVs anywhere else.
--
--   sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=120s -c lock_timeout=5s' \
--     psql -d open-msupply-database -f setup/10-names-codes.sql
--
-- Reads the CSVs with pg_read_file, so it runs as postgres (or a role with pg_read_server_files).
-- Optional: -v top=20   how many items and patients per store (build_k6_data.py uses 20)

\set ON_ERROR_STOP on
\pset footer off
\if :{?top} \else \set top 20 \endif
SHOW default_transaction_read_only;

-- Both CSVs start store_id, rank, then the id. Line 1 is the header.
\set item_ids    'SELECT DISTINCT c[3] AS id FROM (SELECT string_to_array(l, '','') AS c FROM string_to_table(pg_read_file(''/tmp/k6-items.csv''), chr(10)) WITH ORDINALITY t(l, n) WHERE n > 1 AND l <> '''') x WHERE c[2]::int <= ' :top
\set patient_ids 'SELECT DISTINCT c[3] AS id FROM (SELECT string_to_array(l, '','') AS c FROM string_to_table(pg_read_file(''/tmp/k6-patients.csv''), chr(10)) WITH ORDINALITY t(l, n) WHERE n > 1 AND l <> '''') x WHERE c[2]::int <= ' :top

COPY (
  SELECT v.id AS item_id, i.name, i.code
    FROM ( :item_ids ) v
    LEFT JOIN item_link il ON il.id = v.id
    LEFT JOIN item i ON i.id = coalesce(il.item_id, v.id)
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-item-names.csv

COPY (
  SELECT v.id AS patient_id, n.code
    FROM ( :patient_ids ) v
    LEFT JOIN name_link nl ON nl.id = v.id
    LEFT JOIN name n ON n.id = coalesce(nl.name_id, v.id)
) TO STDOUT WITH (FORMAT csv, HEADER) \g /tmp/k6-patient-codes.csv

SELECT (SELECT count(*) FROM ( :item_ids ) v)    AS items_asked_for,
       (SELECT count(*) FROM ( :patient_ids ) v) AS patients_asked_for;
\echo 'Written: /tmp/k6-item-names.csv /tmp/k6-patient-codes.csv'
