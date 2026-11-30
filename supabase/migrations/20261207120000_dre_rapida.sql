-- DRE mais rápida: com as permissões de leitura conferidas linha a linha, a DRE da empresa passava do tempo limite e
-- não abria. A função passa a rodar com as permissões dela e filtra as unidades que quem pede pode ver (as mesmas da
-- leitura dos lançamentos: financeiro, VP e CEO veem todas; o diretor, as dele). Só saem os totais da DRE.
CREATE OR REPLACE FUNCTION public.dre_report(_version_id uuid, _scenario_id uuid, _unit_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(dre_line_id uuid, month integer, amount numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH ids AS (
    -- Sem usuário (rotinas do próprio banco), vale o pedido como veio.
    SELECT CASE WHEN auth.uid() IS NULL THEN _unit_ids
                ELSE ARRAY(SELECT u.id FROM public.units u
                           WHERE (_unit_ids IS NULL OR u.id = ANY (_unit_ids)) AND public.has_unit(auth.uid(), u.id)) END AS a
  ),
  v AS (
    SELECT u.dre_line_id, u.month, SUM(u.amount) AS amount
    FROM public.dre_unit_values(_version_id, _scenario_id, (SELECT a FROM ids)) u
    GROUP BY u.dre_line_id, u.month
  ),
  months AS (SELECT generate_series(0, 12) AS month),
  grid AS (
    SELECT dl.id AS dre_line_id, m.month,
      CASE WHEN m.month = 0 THEN (SELECT SUM(v.amount) FROM v WHERE v.dre_line_id = dl.id)
           ELSE (SELECT v.amount FROM v WHERE v.dre_line_id = dl.id AND v.month = m.month) END AS amount
    FROM public.dre_lines dl CROSS JOIN months m
    WHERE dl.active AND dl.kind <> 'percentual'
  )
  SELECT g.dre_line_id, g.month, COALESCE(g.amount, 0) FROM grid g
  UNION ALL
  SELECT p.id, m.month,
    COALESCE((SELECT g.amount FROM grid g WHERE g.dre_line_id = p.numerator_line_id AND g.month = m.month)
      / NULLIF((SELECT g.amount FROM grid g WHERE g.dre_line_id = p.denominator_line_id AND g.month = m.month), 0), 0)
  FROM public.dre_lines p CROSS JOIN months m
  WHERE p.kind = 'percentual' AND p.active
$function$;
REVOKE ALL ON FUNCTION public.dre_report(uuid, uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dre_report(uuid, uuid, uuid[]) TO authenticated, service_role;
