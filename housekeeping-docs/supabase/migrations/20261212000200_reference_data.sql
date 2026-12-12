-- Dữ liệu tham chiếu THẬT: 4 tòa, 23 phòng, cài đặt mặc định đã chốt.
-- Đây không phải dữ liệu giả; production cần các dòng này để vận hành.

insert into public.buildings (code, name, sort_order) values
  ('1', 'Tòa 1', 1),
  ('2', 'Tòa 2', 2),
  ('3', 'Tòa 3', 3),
  ('4', 'Tòa 4', 4);

insert into public.rooms (building_id, code, label)
select b.id, r.code, b.name || ' · ' || r.code
from (values
  ('1', '1'), ('1', '2'), ('1', '3'), ('1', '4'), ('1', '5'), ('1', '6'),
  ('2', 'P1'), ('2', 'P2'), ('2', 'P3'),
  ('3', 'T1'), ('3', 'T2'),
  ('4', '101'), ('4', '102'), ('4', '201'), ('4', '202'), ('4', '301'), ('4', '302'),
  ('4', '401'), ('4', '402'), ('4', '501'), ('4', '502'), ('4', '601'), ('4', '602')
) as r (building_code, code)
join public.buildings b on b.code = r.building_code;

insert into public.app_settings (key, value) values
  ('timezone',                    '"Asia/Ho_Chi_Minh"'),
  ('work_window',                 '{"start": "10:30", "end": "14:30"}'),
  ('standard_check_in_time',      '"14:00"'),
  ('standard_check_out_time',     '"11:00"'),
  ('clean_minutes_default',       '45'),
  ('travel_minutes',              '15'),
  ('vacant_threshold_nights',     '3'),
  ('overload_thresholds',         '{"warn": 0.8, "critical": 1.0}'),
  ('forecast_days',               '14'),
  ('overload_lead_days',          '2'),
  ('plan_prepare_time',           '"18:00"'),
  ('plan_reminder_time',          '"19:30"'),
  ('plan_deadline_time',          '"20:00"'),
  ('ical_sync_interval_minutes',  '30'),
  ('no_response_alert_minutes',   '60');
