grant select (id, name, dataset_version, created_at)
  on public.experiments to authenticated;
grant select (experiment_id, mode, metric, value)
  on public.experiment_results to authenticated;

create policy admin_experiments_read
  on public.experiments for select to authenticated
  using ((select public.is_admin()));

create policy admin_experiment_results_read
  on public.experiment_results for select to authenticated
  using ((select public.is_admin()));
