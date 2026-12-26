-- Reads bookings, leads and blocked times from the WordPress database, one JSON record per line. Changes nothing.
-- Table names use the prefix wp_. Change it here if wp-config.php has another $table_prefix.
-- Run: mysql --batch --raw --skip-column-names --default-character-set=utf8mb4 DATABASE < export.sql > rows.jsonl
SET SESSION TRANSACTION READ ONLY;
START TRANSACTION WITH CONSISTENT SNAPSHOT;
SELECT JSON_OBJECT('t','booking','id',id,'token_hash',token_hash,'start_at',CAST(start_at AS CHAR),'end_at',CAST(end_at AS CHAR),
  'status',status,'name',name,'email',email,'email_lower',email_lower,'company',company,'website',website,'need',need,
  'timezone',timezone,'meet_link',meet_link,'sequence',sequence,'cancel_reason',cancel_reason,'source',source,
  'reminder_24',reminder_24,'reminder_1',reminder_1,'slack_1',slack_1,'owner_email_1',owner_email_1,
  'fail_24',fail_24,'fail_1',fail_1,'created_at',CAST(created_at AS CHAR),'updated_at',CAST(updated_at AS CHAR))
  FROM wp_ttlb_bookings ORDER BY created_at, id;
SELECT JSON_OBJECT('t','lead','id',id,'name',name,'email',email,'email_lower',email_lower,'phone',phone,'company',company,
  'website',website,'status',status,'tags',tags,'value',CAST(value AS CHAR),'next_follow_up',next_follow_up,
  'first_source',first_source,'last_source',last_source,'created_at',CAST(created_at AS CHAR),'updated_at',CAST(updated_at AS CHAR))
  FROM wp_ttlb_leads ORDER BY created_at, id;
SELECT JSON_OBJECT('t','event','id',id,'lead_id',lead_id,'at',CAST(at AS CHAR),'type',type,'text',text,'data',data)
  FROM wp_ttlb_lead_events ORDER BY seq;
SELECT JSON_OBJECT('t','block','start_at',CAST(start_at AS CHAR),'end_at',CAST(end_at AS CHAR),'recurrence',recurrence)
  FROM wp_ttlb_blocks ORDER BY start_at;
COMMIT;
