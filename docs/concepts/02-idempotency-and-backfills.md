# 02. Idempotency and Backfills

## Idempotency
A job is **idempotent** if running it twice leaves the same result as running it once.

It matters because jobs fail halfway and get rerun.

- Not idempotent: each run writes a new file with a timestamp in its name. A rerun doubles the rows.
- Idempotent: each month has one fixed path, and a rerun overwrites it.

## Backfill
A **backfill** is running the pipeline for past periods, for example January to March 2018. It is safe when each month is independent and idempotent.

## Which month does a row belong to?
An order belongs to the month it was **purchased**. Its items, payments and reviews follow it, even if a review was written later. Otherwise a month's batch would not join.

Customers, sellers and products have no month here, so each is kept as one full **snapshot**.

## Why Bronze accepts bad rows
Bronze records what the source sent. The `--corrupt-rate` flag plays the part of a faulty source. M3 will catch those rows.

## Check your understanding
1. A run fails after uploading 2 of 4 monthly files. What do you do, and why is it safe?
2. Why not add a timestamp to the file name?
3. Why does a review written in February sit in January's batch?