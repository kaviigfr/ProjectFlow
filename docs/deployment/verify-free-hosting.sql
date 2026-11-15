-- READ ONLY. Execute as the actual runtime login; never place a connection URI here.
-- Full inherited/PUBLIC/default-ACL/function and migrator review remains mandatory:
-- docs/PHASE-13-hosted-verification.md sections A-D.
BEGIN READ ONLY;
SELECT current_user, session_user;
SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
FROM pg_roles WHERE rolname=current_user;
SELECT has_database_privilege(current_user,current_database(),'CREATE') AS database_create,
       has_database_privilege(current_user,current_database(),'TEMP') AS database_temp;
SELECT nspname, has_schema_privilege(current_user,oid,'CREATE') AS schema_create
FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema';
SELECT c.relname, pg_has_role(current_user,c.relowner,'MEMBER') AS can_assume_owner,
       has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
       has_table_privilege(current_user,c.oid,'INSERT') AS can_insert,
       has_table_privilege(current_user,c.oid,'UPDATE') AS can_update,
       has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,
       c.relrowsecurity, c.relforcerowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='projectflow' AND c.relkind IN ('r','p') ORDER BY c.relname;
SELECT attname, has_column_privilege(current_user,'auth.users',attname,'SELECT') AS can_read
FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attnum>0 AND NOT attisdropped
ORDER BY attnum;
-- Deliberately prints no Auth rows. Column permission is not proof of RLS visibility.
-- Confirm canary row visibility separately using the existing hosted guide.
ROLLBACK;
