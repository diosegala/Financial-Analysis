-- Alíquota variável da unidade (o que sai da receita antes dos custos), usada no "Resultado se todos cumprirem":
-- 1. A receita da planilha de Educação não recebe as regras sobre a receita (os impostos dela vêm da planilha). As
--    regras passam a pesar só sobre a parte da receita lançada que não é da planilha, e os impostos da planilha entram
--    como uma parte a mais: o que a planilha deduz sobre a receita lançada no ano.
-- 2. A alíquota digitada por unidade na antiga tela de Metas não aparece em nenhuma tela e travava a alíquota da
--    unidade. Sai, e vale o cálculo.

CREATE OR REPLACE FUNCTION public.variable_rate_parts(_unit_id UUID, _ref DATE)
RETURNS TABLE (rule_id UUID, rule_name TEXT, rate NUMERIC, included BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH n AS (SELECT count(*) AS total FROM public.revenue_types),
  -- Só procura o peso das categorias quando alguma regra sobre a receita tem valor por categoria.
  by_acc AS (SELECT EXISTS (SELECT 1 FROM public.parameter_values pv JOIN public.calc_rules r
                            ON r.parameter_definition_id = pv.definition_id AND r.active AND r.base_kind = 'receita'
                            WHERE pv.account_id IS NOT NULL) AS yes),
  yr AS (SELECT extract(year FROM _ref)::INT AS y),
  ver AS (SELECT bv.id FROM public.budget_versions bv, yr WHERE bv.year = yr.y ORDER BY bv.created_at DESC LIMIT 1),
  -- Receita lançada no ano, a parte dela que vem da planilha e o que a planilha deduz.
  sheet AS (
    SELECT SUM(v.amount) FILTER (WHERE a.kind = 'receita' AND l.origin IS DISTINCT FROM 'planilha_deducao') AS revenue,
           SUM(v.amount) FILTER (WHERE a.kind = 'receita' AND l.origin = 'planilha') AS sheet_revenue,
           SUM(v.amount) FILTER (WHERE l.origin = 'planilha_deducao') AS deduction
    FROM public.plan_lines l JOIN public.plan_values v ON v.line_id = l.id JOIN public.accounts a ON a.id = l.account_id
    WHERE l.version_id = (SELECT id FROM ver) AND l.unit_id = _unit_id
  ),
  -- Parte da receita sobre a qual as regras incidem (sem receita lançada, toda).
  rule_share AS (
    SELECT CASE WHEN COALESCE(s.revenue, 0) > 0 THEN 1 - COALESCE(s.sheet_revenue, 0) / s.revenue ELSE 1 END AS w
    FROM sheet s
  ),
  planned AS (
    SELECT l.account_id, SUM(v.amount) AS amount
    FROM public.plan_lines l JOIN public.plan_values v ON v.line_id = l.id JOIN public.accounts a ON a.id = l.account_id
    WHERE (SELECT yes FROM by_acc) AND l.version_id = (SELECT id FROM ver) AND l.unit_id = _unit_id AND a.kind = 'receita'
      AND COALESCE(l.origin, '') NOT IN ('planilha', 'planilha_deducao')
    GROUP BY l.account_id HAVING SUM(v.amount) > 0
  ),
  mix AS (
    SELECT p.account_id, p.amount / SUM(p.amount) OVER () AS w FROM planned p
    UNION ALL
    SELECT r.account_id, SUM(r.amount) / SUM(SUM(r.amount)) OVER () FROM public.reference_rows((SELECT y FROM yr) - 1) r
    WHERE (SELECT yes FROM by_acc) AND NOT EXISTS (SELECT 1 FROM planned) AND r.unit_id = _unit_id AND r.kind = 'receita'
    GROUP BY r.account_id HAVING SUM(r.amount) > 0
  )
  SELECT r.id, r.name,
    (SELECT w FROM rule_share) *
    CASE WHEN EXISTS (SELECT 1 FROM public.parameter_values pv
                      WHERE pv.definition_id = r.parameter_definition_id AND pv.account_id IS NOT NULL)
              AND EXISTS (SELECT 1 FROM mix)
      THEN (SELECT SUM(m.w * COALESCE(public.param_value(r.parameter_definition_id, _ref, _unit_id, NULL, NULL, NULL,
                                                         m.account_id), 0)) FROM mix m)
      ELSE COALESCE(public.param_value(r.parameter_definition_id, _ref, _unit_id, NULL, NULL, NULL), 0) END,
    CASE WHEN r.revenue_type_ids IS NOT NULL THEN cardinality(r.revenue_type_ids)
         ELSE n.total - COALESCE(cardinality(r.exclude_revenue_type_ids), 0) END * 2 >= n.total
  FROM public.calc_rules r CROSS JOIN n
  WHERE r.active AND r.base_kind = 'receita'
  UNION ALL
  -- Comissões e repasses lançados: o total do ano sobre a receita lançada no ano.
  SELECT NULL::UUID, 'Comissões e repasses lançados',
    COALESCE((SELECT SUM(v.amount) FILTER (WHERE a.variable_cost)
                     / NULLIF(SUM(v.amount) FILTER (WHERE a.kind = 'receita'), 0)
              FROM public.plan_lines l JOIN public.plan_values v ON v.line_id = l.id
              JOIN public.accounts a ON a.id = l.account_id
              WHERE l.version_id = (SELECT id FROM ver) AND l.unit_id = _unit_id), 0),
    true
  UNION ALL
  -- Impostos da planilha de Educação sobre a receita lançada no ano (só nas unidades com planilha).
  SELECT NULL::UUID, 'Impostos da planilha', COALESCE(s.deduction, 0) / s.revenue, true
  FROM sheet s WHERE COALESCE(s.revenue, 0) > 0 AND COALESCE(s.sheet_revenue, 0) > 0
$$;

UPDATE public.target_unit_shares SET variable_pct_override = NULL WHERE variable_pct_override IS NOT NULL;
COMMENT ON COLUMN public.target_unit_shares.variable_pct_override IS
  'Sem uso: a alíquota variável da unidade vem sempre do cálculo (variable_rate_parts).';
