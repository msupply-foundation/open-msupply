-- The store's earlier tenders that had any of this tender's items and reached Responses Received,
-- latest first: for each, how many suppliers quoted for each of those items. An earlier tender is
-- one advertised before this one; while this one isn't advertised, every advertised tender is
-- earlier. The report shows only as many of them as its option asks for.
SELECT
    earlier.id AS tender_id,
    earlier.tender_number AS tender_number,
    earlier.advertised_datetime AS advertised_datetime,
    il.item_id AS item_id,
    COUNT(DISTINCT ts.id) AS suppliers_quoting
FROM tender this_tender
JOIN tender earlier ON earlier.store_id = this_tender.store_id AND earlier.id <> this_tender.id
JOIN tender_line tl ON tl.tender_id = earlier.id
JOIN item_link il ON il.id = tl.item_link_id
LEFT JOIN tender_quote tq ON tq.tender_line_id = tl.id
LEFT JOIN tender_supplier ts ON ts.id = tq.tender_supplier_id AND ts.tender_id = earlier.id
WHERE this_tender.id = $dataId
    AND this_tender.store_id = $storeId
    AND earlier.responses_received_datetime IS NOT NULL
    AND earlier.advertised_datetime IS NOT NULL
    AND (
        this_tender.advertised_datetime IS NULL
        OR earlier.advertised_datetime < this_tender.advertised_datetime
    )
    AND il.item_id IN (
        SELECT this_item.item_id
        FROM tender_line this_line
        JOIN item_link this_item ON this_item.id = this_line.item_link_id
        WHERE this_line.tender_id = this_tender.id
    )
GROUP BY earlier.id, earlier.tender_number, earlier.advertised_datetime, il.item_id
ORDER BY earlier.advertised_datetime DESC, earlier.tender_number DESC
