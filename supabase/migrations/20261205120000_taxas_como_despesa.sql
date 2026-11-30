-- "Taxas sobre ROB" das planilhas de Educação passam a ser despesa do produto, na conta de custo dele, e aparecem
-- com as outras despesas do produto na grade de Despesas. Os "Impostos sobre ROB" continuam deduzindo a receita.
-- O resultado não muda: o valor sai de "Impostos sobre a receita" e vai para a linha da conta de custo do produto.

CREATE OR REPLACE FUNCTION public.edu_sheet_account(p public.products, st public.edu_sheet_settings, _kind TEXT, _label TEXT)
RETURNS UUID LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _kind
    WHEN 'receita' THEN CASE
      WHEN lower(btrim(_label)) LIKE 'ingresso%' THEN p.revenue_account_id
      WHEN lower(btrim(_label)) LIKE 'patroc%' THEN COALESCE(p.sponsor_account_id, p.revenue_account_id)
      ELSE COALESCE(p.extra_account_id, p.revenue_account_id) END
    WHEN 'imposto' THEN st.tax_account_id
    ELSE p.cost_account_id END
$$;

CREATE OR REPLACE FUNCTION public.edu_sheet_store(_run_id uuid, _tab text, _title text, _blocks jsonb, _warnings text[], _error text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  st public.edu_sheet_settings%ROWTYPE;
  t public.edu_sheet_tabs%ROWTYPE;
  p public.products%ROWTYPE;
  v public.budget_versions%ROWTYPE;
  b JSONB;
  _account UUID;
  _origin TEXT;
  _line UUID;
BEGIN
  SELECT * INTO st FROM public.edu_sheet_settings ORDER BY created_at LIMIT 1;
  INSERT INTO public.edu_sheet_tabs (tab_name) VALUES (btrim(_tab)) ON CONFLICT (tab_name) DO NOTHING;
  UPDATE public.edu_sheet_tabs SET title = _title, last_read_at = now(), last_error = _error,
    warnings = COALESCE(_warnings, '{}')
  WHERE tab_name = btrim(_tab) RETURNING * INTO t;
  IF _error IS NOT NULL THEN RETURN 'erro'; END IF;
  IF NOT t.active OR t.product_id IS NULL THEN RETURN 'nao_ligada'; END IF;
  SELECT * INTO p FROM public.products WHERE id = t.product_id;
  SELECT * INTO v FROM public.budget_versions WHERE id = st.version_id;
  IF st.unit_id IS NULL OR v.id IS NULL THEN RAISE EXCEPTION 'Configure a unidade e a versão da planilha.'; END IF;
  IF p.revenue_account_id IS NULL OR p.cost_account_id IS NULL THEN
    UPDATE public.edu_sheet_tabs SET last_error = 'O produto não tem conta de receita e conta de custo.' WHERE id = t.id;
    RETURN 'erro';
  END IF;

  IF v.status = 'travado' THEN
    DELETE FROM public.edu_sheet_forecast WHERE version_id = v.id AND tab_id = t.id;
    INSERT INTO public.edu_sheet_forecast (version_id, tab_id, unit_id, account_id, month, amount)
    SELECT v.id, t.id, st.unit_id, public.edu_sheet_account(p, st, e->>'kind', e->>'label'), m.month, SUM(m.amount)
    FROM jsonb_array_elements(_blocks) e
    CROSS JOIN LATERAL (SELECT ord::INT AS month, val::NUMERIC AS amount
                        FROM jsonb_array_elements_text(e->'months') WITH ORDINALITY AS z(val, ord)) m
    GROUP BY 4, m.month;
    RETURN 'previsao';
  END IF;

  -- Versão aberta: a planilha substitui o que havia do produto na unidade.
  DELETE FROM public.plan_lines WHERE version_id = v.id AND sheet_tab_id = t.id;
  DELETE FROM public.plan_lines l
  WHERE l.version_id = v.id AND l.unit_id = st.unit_id AND l.sheet_tab_id IS NULL AND l.person_id IS NULL
    AND l.benefit_person_id IS NULL AND l.event_id IS NULL
    AND (l.account_id = p.cost_account_id
         OR (l.product_id = p.id
             AND l.account_id IN (p.revenue_account_id, p.sponsor_account_id, p.extra_account_id)));

  FOR b IN SELECT * FROM jsonb_array_elements(_blocks) LOOP
    _account := public.edu_sheet_account(p, st, b->>'kind', b->>'label');
    -- Impostos sobre ROB deduzem a receita; as taxas sobre ROB são despesa do produto, como os custos.
    _origin := CASE WHEN b->>'kind' = 'imposto' THEN 'planilha_deducao' ELSE 'planilha' END;
    IF _account IS NULL THEN RAISE EXCEPTION 'Configure a conta de impostos da planilha.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(b->'months') z WHERE z::NUMERIC <> 0) THEN CONTINUE; END IF;
    INSERT INTO public.plan_lines (version_id, unit_id, account_id, product_id, description, origin, sheet_tab_id)
    VALUES (v.id, st.unit_id, _account, CASE WHEN b->>'kind' = 'receita' THEN p.id END,
      p.name || ' · ' || initcap(lower(b->>'label')), _origin, t.id)
    RETURNING id INTO _line;
    INSERT INTO public.plan_values (line_id, month, amount)
    SELECT _line, ord::INT, val::NUMERIC FROM jsonb_array_elements_text(b->'months') WITH ORDINALITY AS z(val, ord);
  END LOOP;
  RETURN 'plano';
END $function$
;

-- As taxas já lidas mudam na hora, sem esperar a próxima leitura.
UPDATE public.plan_lines l SET account_id = p.cost_account_id, origin = 'planilha'
FROM public.edu_sheet_tabs t, public.products p
WHERE l.origin = 'planilha_deducao' AND l.sheet_tab_id = t.id AND p.id = t.product_id AND p.cost_account_id IS NOT NULL
  AND l.account_id = (SELECT s.fee_account_id FROM public.edu_sheet_settings s ORDER BY s.created_at LIMIT 1);

-- Previsão da versão travada: a taxa soma ao custo do produto no mesmo mês.
WITH fee AS (
  DELETE FROM public.edu_sheet_forecast f
  USING public.edu_sheet_tabs t, public.products p
  WHERE f.tab_id = t.id AND p.id = t.product_id AND p.cost_account_id IS NOT NULL
    AND f.account_id = (SELECT s.fee_account_id FROM public.edu_sheet_settings s ORDER BY s.created_at LIMIT 1)
  RETURNING f.version_id, f.tab_id, f.unit_id, p.cost_account_id, f.month, f.amount
)
INSERT INTO public.edu_sheet_forecast (version_id, tab_id, unit_id, account_id, month, amount)
SELECT version_id, tab_id, unit_id, cost_account_id, month, SUM(amount) FROM fee GROUP BY 1, 2, 3, 4, 5
ON CONFLICT (version_id, tab_id, account_id, month)
DO UPDATE SET amount = public.edu_sheet_forecast.amount + EXCLUDED.amount;

COMMENT ON COLUMN public.edu_sheet_settings.fee_account_id IS
  'Sem uso: as taxas sobre ROB da planilha vão para a conta de custo do produto.';
