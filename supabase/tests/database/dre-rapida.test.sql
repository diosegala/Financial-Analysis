-- DRE com as permissões da função: o diretor só recebe as unidades dele; o financeiro, todas.
BEGIN;
SELECT plan(3);

CREATE TEMP TABLE ids (k TEXT PRIMARY KEY, id UUID);
GRANT SELECT ON ids TO authenticated;
INSERT INTO ids VALUES
  ('fin', gen_random_uuid()), ('lider', gen_random_uuid()),
  ('agencia', (SELECT id FROM units WHERE name = 'Agência')),
  ('consultoria', (SELECT id FROM units WHERE name = 'Consultoria')),
  ('versao', (SELECT id FROM budget_versions WHERE name = 'Orçamento 2027')),
  ('receita', (SELECT id FROM dre_lines WHERE code = 'receita_bruta')),
  ('conta', (SELECT id FROM accounts WHERE kind = 'receita' AND treatment = 'lancavel' AND active AND unit_ids IS NULL
             ORDER BY name LIMIT 1));
CREATE FUNCTION pg_temp.id(_k TEXT) RETURNS UUID LANGUAGE sql AS $$ SELECT id FROM ids WHERE k = _k $$;
INSERT INTO auth.users (id, email) VALUES (pg_temp.id('fin'), 'fin@teste'), (pg_temp.id('lider'), 'lider@teste');
INSERT INTO user_roles (user_id, role) VALUES (pg_temp.id('fin'), 'financeiro'), (pg_temp.id('lider'), 'lider');
INSERT INTO user_units (user_id, unit_id) VALUES (pg_temp.id('lider'), pg_temp.id('agencia'));
WITH l AS (INSERT INTO plan_lines (version_id, unit_id, account_id) VALUES (pg_temp.id('versao'), pg_temp.id('consultoria'), pg_temp.id('conta'))
           RETURNING id)
INSERT INTO plan_values (line_id, month, amount) SELECT id, 1, 1000 FROM l;

CREATE FUNCTION pg_temp.receita(_quem TEXT) RETURNS NUMERIC LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(_quem), 'role', 'authenticated')::TEXT, true);
  SET LOCAL ROLE authenticated;
  RETURN (SELECT amount FROM dre_report(pg_temp.id('versao'), NULL, ARRAY[pg_temp.id('consultoria')])
          WHERE dre_line_id = pg_temp.id('receita') AND month = 1);
END $$;

SELECT ok(pg_temp.receita('fin') >= 1000, 'O financeiro vê a unidade');
RESET ROLE;
SELECT is(pg_temp.receita('lider'), 0::NUMERIC, 'O diretor de outra unidade não vê os valores dela');
RESET ROLE;
SELECT is((SELECT has_function_privilege('anon', 'public.dre_report(uuid, uuid, uuid[])', 'EXECUTE')), false,
  'Sem login, não roda');

SELECT * FROM finish();
ROLLBACK;
