alter table public.fan_restaurants
  add column evidence text not null default '' check (char_length(evidence) <= 1200),
  add column foods text not null default '' check (char_length(foods) <= 500);

grant select (evidence, foods)
  on public.fan_restaurants to anon, authenticated;
grant insert (evidence, foods)
  on public.fan_restaurants to authenticated;
grant update (evidence, foods)
  on public.fan_restaurants to authenticated;
