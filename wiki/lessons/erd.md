# Connect orders to payments

Use a service Space with edit rights. Each table is a data dictionary record.

## Create the tables

1. Open **ERD → New table** and name the table orders. Keep the starter id UUID primary key. Save.
2. Create payments. Add order_id with type UUID. Keep its own id as the primary key.
3. Choose **Link table** and select orders. Connect payments.order_id to orders.id using the column handles.

![Orbit Commerce tables, keys and relationships](orbit-erd.png)

## Check the relationship

Reopen the table and trace the line between the two columns. If a target is missing, verify that the other table was saved and linked. Double-click an incorrect relationship to remove it from the draft. Review before saving. Use **Advanced** for SQL imports.
