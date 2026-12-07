WITH 
    twelve_months AS (
        SELECT date(instant_to_calendar_date(datetime('now'), $timezone), '+12 months', 'floor') AS twelve_months
    )
SELECT 
    i.item_id,
    SUM(stock_line.total_number_of_packs * stock_line.pack_size) AS quantity
FROM stock_line, twelve_months
INNER JOIN item_link i ON i.id = stock_line.item_link_id
WHERE stock_line.expiry_date < twelve_months AND stock_line.store_id = $storeId
GROUP BY i.item_id
