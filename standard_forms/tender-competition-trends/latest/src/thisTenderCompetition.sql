-- For each item on the tender, how many invited suppliers quoted for it
SELECT
    il.item_id AS item_id,
    COUNT(DISTINCT ts.id) AS suppliers_quoting
FROM tender t
JOIN tender_line tl ON tl.tender_id = t.id
JOIN item_link il ON il.id = tl.item_link_id
LEFT JOIN tender_quote tq ON tq.tender_line_id = tl.id
LEFT JOIN tender_supplier ts ON ts.id = tq.tender_supplier_id AND ts.tender_id = t.id
WHERE t.id = $dataId AND t.store_id = $storeId
GROUP BY il.item_id
