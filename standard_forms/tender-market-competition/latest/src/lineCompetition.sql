-- For each of the tender's lines, how many invited suppliers quoted for it and how many quotes it has
SELECT
    tl.id AS tender_line_id,
    COUNT(DISTINCT ts.id) AS suppliers_quoting,
    COUNT(ts.id) AS quote_count
FROM tender t
JOIN tender_line tl ON tl.tender_id = t.id
LEFT JOIN tender_quote tq ON tq.tender_line_id = tl.id
LEFT JOIN tender_supplier ts ON ts.id = tq.tender_supplier_id AND ts.tender_id = t.id
WHERE t.id = $dataId AND t.store_id = $storeId
GROUP BY tl.id
