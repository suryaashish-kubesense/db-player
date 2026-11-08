CREATE DATABASE IF NOT EXISTS shop;
DROP TABLE IF EXISTS shop.events;
DROP TABLE IF EXISTS shop.page_views;
DROP TABLE IF EXISTS shop.log_buffer;

CREATE TABLE shop.events (
  id UInt64,
  ts DateTime,
  user String,
  action LowCardinality(String),
  amount Nullable(Float64)
) ENGINE = MergeTree ORDER BY id;

CREATE TABLE shop.page_views (
  day Date,
  path String,
  views UInt32
) ENGINE = MergeTree ORDER BY (day, path);

CREATE TABLE shop.log_buffer (message String) ENGINE = Log;

INSERT INTO shop.events
SELECT number + 1, toDateTime('2026-01-01 00:00:00') + number * 60, concat('user', toString(number % 7)),
       arrayElement(['view','click','buy'], (number % 3) + 1),
       if(number % 3 = 2, number * 1.5, NULL)
FROM numbers(2500);
INSERT INTO shop.page_views VALUES ('2026-01-01','/',10),('2026-01-01','/cart',3),('2026-01-02','/',12);
INSERT INTO shop.log_buffer VALUES ('a'),('b');
