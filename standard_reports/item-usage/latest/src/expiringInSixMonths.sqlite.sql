WITH 
    six_months AS (
        SELECT date(instant_to_calendar_date(datetime('now'), $timezone), '+6 months', 'floor') AS six_months
    )
SELECT 
    i.item_id,
    SUM(stock_line.total_number_of_packs * stock_line.pack_size) AS quantity
FROM stock_line, six_months
INNER JOIN item_link i ON i.id = stock_line.item_link_id
WHERE stock_line.expiry_date < six_months AND stock_line.store_id = $storeId
GROUP BY i.item_id
