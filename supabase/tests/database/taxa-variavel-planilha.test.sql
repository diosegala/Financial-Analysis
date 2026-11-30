-- Alíquota variável de uma unidade com planilha de Educação: as regras sobre a receita pesam só na receita que não é
-- da planilha, e os impostos da planilha entram sobre a receita lançada. Sem alíquota digitada esquecida.
BEGIN;
SELECT plan(4);

CREATE TEMP TABLE ids (k TEXT PRIMARY KEY, id UUID);
INSERT INTO ids VALUES
  ('unidade', gen_random_uuid()), ('rec', gen_random_uuid()), ('imp', gen_random_uuid()),
  ('versao', (SELECT id FROM budget_versions WHERE name = 'Orçamento 2027')),
  ('regra', (SELECT id FROM calc_rules WHERE name LIKE 'Carga tributária%'));
CREATE FUNCTION pg_temp.id(_k TEXT) RETURNS UUID LANGUAGE sql AS $$ SELECT id FROM ids WHERE k = _k $$;

INSERT INTO units (id, name, kind) VALUES (pg_temp.id('unidade'), 'Unidade com planilha - teste', 'negocio');
INSERT INTO accounts (id, name, kind, treatment, dre_line_id)
SELECT pg_temp.id('rec'), 'Receita - teste', 'receita', 'lancavel', (SELECT id FROM dre_lines WHERE code = 'receita_bruta')
UNION ALL
SELECT pg_temp.id('imp'), 'Impostos planilha - teste', 'despesa', 'lancavel', (SELECT id FROM dre_lines WHERE code = 'impostos');
-- Só a carga tributária, de 10,8%, para a conta ficar simples.
UPDATE calc_rules SET active = false WHERE base_kind = 'receita' AND id <> pg_temp.id('regra');
INSERT INTO parameter_values (definition_id, valid_from, value)
SELECT parameter_definition_id, '2027-01-01', 0.108 FROM calc_rules WHERE id = pg_temp.id('regra');

CREATE FUNCTION pg_temp.linha(_conta TEXT, _origem TEXT, _valor NUMERIC) RETURNS VOID LANGUAGE sql AS $$
  WITH l AS (INSERT INTO plan_lines (version_id, unit_id, account_id, origin)
             VALUES (pg_temp.id('versao'), pg_temp.id('unidade'), pg_temp.id(_conta), _origem) RETURNING id)
  INSERT INTO plan_values (line_id, month, amount) SELECT id, 1, _valor FROM l $$;
CREATE FUNCTION pg_temp.taxa() RETURNS NUMERIC LANGUAGE sql AS $$
  SELECT round(SUM(rate), 4) FROM variable_rate_parts(pg_temp.id('unidade'), '2027-01-01') WHERE included $$;

SELECT pg_temp.linha('rec', 'manual', 10000);
SELECT is(pg_temp.taxa(), 0.108, 'Sem planilha: a regra sobre toda a receita');

-- Receita da planilha de 10.000 com 1.200 de impostos da planilha.
SELECT pg_temp.linha('rec', 'planilha', 10000);
SELECT pg_temp.linha('imp', 'planilha_deducao', 1200);
SELECT is(pg_temp.taxa(), 0.114, 'Metade da receita com a regra (5,4%) e os impostos da planilha sobre o total (6%)');

DELETE FROM plan_lines WHERE unit_id = pg_temp.id('unidade') AND origin = 'manual';
SELECT is(pg_temp.taxa(), 0.12, 'Só planilha: os impostos dela, sem a regra');

SELECT is((SELECT count(*)::INT FROM target_unit_shares WHERE variable_pct_override IS NOT NULL), 0,
  'Nenhuma alíquota digitada trava o cálculo');

SELECT * FROM finish();
ROLLBACK;
