# 03. Data Contracts and Data Quality

## Data contract
A written promise about what the data looks like. For orders: `order_id` is present and unique, status is from a known list, and delivery is not before purchase.

## Quality gate
Code that checks the contract before data moves on. Each row goes one of two ways:
- **Passes:** written to `staged/`, ready for Silver.
- **Fails:** written to `quarantine/` with a `dq_reason`.

Nothing is silently dropped: valid + quarantined = total.

## Orphan rows
If an order is rejected, its items, payments and reviews have no parent. They are quarantined too, as `order_not_valid`.

## Pass rate
valid / total. A sudden fall usually means something changed at the source.

## Check your understanding
1. Why save a reason with each rejected row?
2. Only a few items had a negative price. Why can there be more quarantined items than that?
3. At what pass rate would you stop the pipeline, and why?