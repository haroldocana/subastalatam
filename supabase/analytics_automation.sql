CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule(
  'subastalatam_refresh_analytics_mvs',
  '*/5 * * * *',
  $$SELECT analytics.refresh_all_mvs();$$
);

SELECT COUNT(*) AS raw_events_count FROM analytics.events_raw;
SELECT * FROM analytics.mv_daily_funnel ORDER BY 1 DESC LIMIT 20;
SELECT * FROM analytics.mv_carrier_performance ORDER BY 1 DESC LIMIT 20;
