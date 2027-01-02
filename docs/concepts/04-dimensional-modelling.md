# 04. Dimensional Modeling

## Grain
**Grain** means what one row stands for. Decide it before writing any SQL.

| Table | One row is |
|---|---|
| fact_order_sla | an order |
| mart_daily_sla_summary | a day and a customer state |
| mart_seller_performance | a seller |
| mart_category_delay_drivers | a product category |

## Facts and dimensions
- **Fact:** something that happened, with numbers (an order, its value, its delay).
- **Dimension:** what describes it (customer, seller, product).
- **Mart:** a pre-summarised table that answers a specific question.

## The join trap
An order can have several items and several reviews. Joining both directly to orders multiplies the rows and inflates money totals. So summarise each to one row per order **first**, then join.

## Silver and Gold here
Silver is built one month at a time. Gold is rebuilt from all of Silver: simple and safe to rerun, but slower as data grows.

## Check your understanding
1. What is the grain of `fact_order_sla`, and how would you prove it with SQL?
2. An order has 3 items and 2 reviews. How many rows would a direct join give?
3. Why is `is_late_delivery` empty, not false, for an undelivered order?