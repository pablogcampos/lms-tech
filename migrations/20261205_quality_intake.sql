begin;
-- Aggregate operational counters only; never store raw OCR text. Historical rows stay empty.
alter table public.quality_alerts add column if not exists intake_metrics jsonb not null default '{}'::jsonb check(jsonb_typeof(intake_metrics)='object');
create or replace function public.quality_create_alert(p_alert jsonb,p_evidence jsonb) returns jsonb
language plpgsql set search_path=public as $$
declare old quality_alerts; row quality_alerts; image jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(concat(p_alert->>'auditor_id',':',p_alert->>'request_key'),0));
 select * into old from quality_alerts where auditor_id=(p_alert->>'auditor_id')::bigint and request_key=(p_alert->>'request_key')::uuid;
 if found then
   if old.request_hash<>p_alert->>'request_hash' then raise exception 'Idempotency conflict' using errcode='23505'; end if;
   return jsonb_build_object('id',old.id,'duplicate',true);
 end if;
 perform pg_advisory_xact_lock(hashtextextended(concat(p_alert->>'campaign_id',':',p_alert->>'lead_id',':',p_alert->>'assigned_at'),0));
 select * into old from quality_alerts where campaign_id=(p_alert->>'campaign_id')::uuid and lead_id=p_alert->>'lead_id' and assigned_at=(p_alert->>'assigned_at')::timestamptz;
 if found then return jsonb_build_object('id',old.id,'duplicate',true); end if;
 if jsonb_array_length(p_evidence) not between 1 and 5 then raise exception 'Evidence required'; end if;
 row:=jsonb_populate_record(null::quality_alerts,p_alert);
 insert into quality_alerts(request_key,request_hash,auditor_id,auditor_name,campaign_id,campaign_name,supervisor_id,supervisor_name,advisor_id,advisor_name,lead_id,assigned_at,responded_at,detected_at,unanswered,sla_seconds,elapsed_seconds,excess_seconds,observation,message,template_id,intake_metrics)
 values(row.request_key,row.request_hash,row.auditor_id,row.auditor_name,row.campaign_id,row.campaign_name,row.supervisor_id,row.supervisor_name,row.advisor_id,row.advisor_name,row.lead_id,row.assigned_at,row.responded_at,row.detected_at,row.unanswered,row.sla_seconds,row.elapsed_seconds,row.excess_seconds,row.observation,row.message,row.template_id,coalesce(row.intake_metrics,'{}'::jsonb)) returning * into row;
 for image in select * from jsonb_array_elements(p_evidence) loop
 insert into quality_evidence(alert_id,content,filename) values(row.id,decode(image->>'data','base64'),image->>'filename');
 end loop;
 insert into quality_events(alert_id,actor_id,actor_name,state,comment) values(row.id,row.auditor_id,row.auditor_name,'Pendiente','Alerta registrada');
 return jsonb_build_object('id',row.id,'duplicate',false);
end $$;
revoke all on function public.quality_create_alert(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.quality_create_alert(jsonb,jsonb) to service_role;
commit;
