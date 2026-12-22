## Database rule for parcel rate sheets (#701)

Publishing a parcel rate sheet (`PARCEL_SERVICE_PUBLISHED`, #698) is now admin-only in the team database as well as on the page: the migration `20261222090000_parcel_admin_rule.sql` adds it to the admin event types, and it moves from the list awaiting a database rule to the admin-only list.
