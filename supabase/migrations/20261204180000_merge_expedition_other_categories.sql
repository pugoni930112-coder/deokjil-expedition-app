alter table public.expedition_records
  drop constraint expedition_records_category_check;

update public.expedition_records
set category = '기타 (생일파티, 팬싸인회 등)'
where category in (
  '기타 (생일파티 등)',
  '그 외 (팬싸인회, 행사 등)',
  '기타',
  '그 외'
);

alter table public.expedition_records
  add constraint expedition_records_category_check
  check (category in (
    '도경수 콘서트',
    '도경수 팬미팅',
    'EXO 콘서트',
    'EXO 팬미팅',
    '기타 (생일파티, 팬싸인회 등)',
    '무대인사',
    '팝업스토어'
  ));

notify pgrst, 'reload schema';
