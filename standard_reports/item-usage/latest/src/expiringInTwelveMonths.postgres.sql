WITH 
    twelve_months AS (
        SELECT instant_to_calendar_date(now() AT TIME ZONE 'UTC', $timezone) + interval '12 months' AS twelve_months
    )
SELECT 
    i.item_id,
    SUM(s.total_number_of_packs * s.pack_size) AS quantity
FROM stock_line s
INNER JOIN item_link i ON i.id = s.item_link_id
INNER JOIN twelve_months ON true
WHERE s.expiry_date < twelve_months AND s.store_id = $storeId
GROUP BY i.item_id
