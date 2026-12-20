-- ============================================================================
-- 06_dynamic_funding_runway.sql
-- Dynamic Ended vs. Active Elapsed vs. Remaining Funds (as of CURRENT_DATE or any date)
-- Public Data Scope Only (public_atlas.grants — 100.0% date coverage: 16,259 / 16,259)
--
-- METHODOLOGY NOTE (Preserved in API & UI):
--   Elsevier Pure publishes award totals + period start/end dates, NOT university
--   ERP general-ledger expenditure. Therefore:
--     1. ended_award_amount   = EXACT sum of awards with end_date < as_of_date
--     2. active_award_amount  = EXACT sum of awards with start_date <= as_of_date <= end_date
--     3. est_elapsed_amount   = TIME-PRORATED straight-line estimate to as_of_date
--     4. est_remaining_amount = TIME-PRORATED straight-line estimate from as_of_date -> end_date
--   Zero stale materialized rollups: recomputed dynamically for CURRENT_DATE or any date!
-- ============================================================================

CREATE OR REPLACE VIEW public_atlas.v_grant_funding_dynamic AS
SELECT
    g.grant_id,
    g.pure_grant_slug,
    g.title,
    g.start_date,
    g.end_date,
    g.funding_total_usd,
    CURRENT_DATE AS as_of_date,
    CASE
        WHEN g.start_date IS NULL OR g.end_date IS NULL OR g.end_date < g.start_date THEN 'undated'
        WHEN g.end_date < CURRENT_DATE THEN 'ended'
        WHEN g.start_date > CURRENT_DATE THEN 'upcoming'
        ELSE 'active'
    END AS dynamic_status,
    CASE
        WHEN g.start_date IS NULL OR g.end_date IS NULL OR g.end_date < g.start_date THEN 0
        WHEN g.end_date < CURRENT_DATE THEN 0
        WHEN g.start_date > CURRENT_DATE THEN (g.end_date - g.start_date)
        ELSE GREATEST(0, (g.end_date - CURRENT_DATE))
    END AS days_remaining,
    CASE
        WHEN g.start_date IS NULL OR g.end_date IS NULL OR g.end_date < g.start_date THEN NULL
        WHEN g.end_date < CURRENT_DATE THEN 0.0::NUMERIC(6,4)
        WHEN g.start_date > CURRENT_DATE THEN 1.0::NUMERIC(6,4)
        ELSE ROUND(
            GREATEST(0, (g.end_date - CURRENT_DATE))::NUMERIC
            / GREATEST(1, (g.end_date - g.start_date))::NUMERIC,
            4
        )
    END AS remaining_ratio,
    CASE
        WHEN g.funding_total_usd IS NULL THEN 0::NUMERIC(16,2)
        WHEN g.end_date < CURRENT_DATE THEN 0::NUMERIC(16,2)
        WHEN g.start_date > CURRENT_DATE THEN g.funding_total_usd
        WHEN g.start_date IS NOT NULL AND g.end_date IS NOT NULL AND g.end_date >= g.start_date THEN
            ROUND(
                g.funding_total_usd
                * (GREATEST(0, (g.end_date - CURRENT_DATE))::NUMERIC
                   / GREATEST(1, (g.end_date - g.start_date))::NUMERIC),
                2
            )
        ELSE 0::NUMERIC(16,2)
    END AS est_remaining_usd,
    CASE
        WHEN g.funding_total_usd IS NULL THEN 0::NUMERIC(16,2)
        WHEN g.end_date < CURRENT_DATE THEN g.funding_total_usd
        WHEN g.start_date > CURRENT_DATE THEN 0::NUMERIC(16,2)
        WHEN g.start_date IS NOT NULL AND g.end_date IS NOT NULL AND g.end_date >= g.start_date THEN
            ROUND(
                g.funding_total_usd
                * (1.0 - (GREATEST(0, (g.end_date - CURRENT_DATE))::NUMERIC
                          / GREATEST(1, (g.end_date - g.start_date))::NUMERIC)),
                2
            )
        ELSE 0::NUMERIC(16,2)
    END AS est_elapsed_usd,
    'straight_line_time_prorated'::TEXT AS estimation_method
FROM public_atlas.grants g;

-- Parameterized function supporting ANY "As-of Date" slider (past, today, or future forecast)
-- Optional filters: p_person_id (single scholar) or p_org_id (single unit/Biodesign center)
CREATE OR REPLACE FUNCTION public_atlas.get_funding_runway_as_of(
    p_as_of_date DATE DEFAULT CURRENT_DATE,
    p_person_id  UUID DEFAULT NULL,
    p_org_id     UUID DEFAULT NULL
)
RETURNS TABLE (
    as_of_date           DATE,
    total_grants_count   BIGINT,
    ended_grants_count   BIGINT,
    active_grants_count  BIGINT,
    upcoming_grants_cnt  BIGINT,
    total_awarded_usd    NUMERIC(18,2),
    ended_awarded_usd    NUMERIC(18,2),
    active_awarded_usd   NUMERIC(18,2),
    active_elapsed_usd   NUMERIC(18,2),
    est_remaining_usd    NUMERIC(18,2),
    upcoming_awarded_usd NUMERIC(18,2),
    pct_active_remaining NUMERIC(6,2),
    estimation_method    TEXT
)
LANGUAGE SQL
STABLE
SECURITY INVOKER
AS $$
WITH scoped_grants AS (
    SELECT DISTINCT g.grant_id, g.start_date, g.end_date, COALESCE(g.funding_total_usd, 0)::NUMERIC(18,2) AS amt
    FROM public_atlas.grants g
    LEFT JOIN public_atlas.grant_investigators gi ON gi.grant_id = g.grant_id
    LEFT JOIN public_atlas.person_affiliations pa ON pa.person_id = gi.person_id
    WHERE (p_person_id IS NULL OR gi.person_id = p_person_id)
      AND (p_org_id    IS NULL OR pa.org_id = p_org_id)
),
classified AS (
    SELECT
        amt,
        CASE
            WHEN start_date IS NULL OR end_date IS NULL OR end_date < start_date THEN 'undated'
            WHEN end_date < p_as_of_date THEN 'ended'
            WHEN start_date > p_as_of_date THEN 'upcoming'
            ELSE 'active'
        END AS bucket,
        CASE
            WHEN start_date IS NOT NULL AND end_date IS NOT NULL AND end_date >= start_date
                 AND start_date <= p_as_of_date AND end_date >= p_as_of_date THEN
                ROUND(amt * (GREATEST(0, (end_date - p_as_of_date))::NUMERIC / GREATEST(1, (end_date - start_date))::NUMERIC), 2)
            WHEN start_date IS NOT NULL AND start_date > p_as_of_date THEN amt
            ELSE 0::NUMERIC(18,2)
        END AS rem_usd
    FROM scoped_grants
)
SELECT
    p_as_of_date AS as_of_date,
    COUNT(*)::BIGINT AS total_grants_count,
    COUNT(*) FILTER (WHERE bucket = 'ended')::BIGINT AS ended_grants_count,
    COUNT(*) FILTER (WHERE bucket = 'active')::BIGINT AS active_grants_count,
    COUNT(*) FILTER (WHERE bucket = 'upcoming')::BIGINT AS upcoming_grants_cnt,
    COALESCE(SUM(amt), 0)::NUMERIC(18,2) AS total_awarded_usd,
    COALESCE(SUM(amt) FILTER (WHERE bucket = 'ended'), 0)::NUMERIC(18,2) AS ended_awarded_usd,
    COALESCE(SUM(amt) FILTER (WHERE bucket = 'active'), 0)::NUMERIC(18,2) AS active_awarded_usd,
    COALESCE(SUM(amt - rem_usd) FILTER (WHERE bucket = 'active'), 0)::NUMERIC(18,2) AS active_elapsed_usd,
    COALESCE(SUM(rem_usd) FILTER (WHERE bucket IN ('active', 'upcoming')), 0)::NUMERIC(18,2) AS est_remaining_usd,
    COALESCE(SUM(amt) FILTER (WHERE bucket = 'upcoming'), 0)::NUMERIC(18,2) AS upcoming_awarded_usd,
    CASE
        WHEN COALESCE(SUM(amt) FILTER (WHERE bucket = 'active'), 0) > 0 THEN
            ROUND(100.0 * COALESCE(SUM(rem_usd) FILTER (WHERE bucket = 'active'), 0)
                  / SUM(amt) FILTER (WHERE bucket = 'active'), 2)
        ELSE 0.00
    END AS pct_active_remaining,
    'straight_line_time_prorated_pure_awards'::TEXT AS estimation_method
FROM classified;
$$;

-- Expiration cliff rollup by calendar year for the UI bar chart
CREATE OR REPLACE FUNCTION public_atlas.get_funding_expiry_cliff_as_of(
    p_as_of_date DATE DEFAULT CURRENT_DATE
)
RETURNS TABLE (
    expiry_year       INT,
    active_grants     BIGINT,
    active_award_usd  NUMERIC(18,2),
    est_remaining_usd NUMERIC(18,2)
)
LANGUAGE SQL
STABLE
SECURITY INVOKER
AS $$
SELECT
    EXTRACT(YEAR FROM g.end_date)::INT AS expiry_year,
    COUNT(*)::BIGINT AS active_grants,
    COALESCE(SUM(g.funding_total_usd), 0)::NUMERIC(18,2) AS active_award_usd,
    COALESCE(SUM(
        ROUND(
            COALESCE(g.funding_total_usd, 0)
            * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC
               / GREATEST(1, (g.end_date - g.start_date))::NUMERIC),
            2
        )
    ), 0)::NUMERIC(18,2) AS est_remaining_usd
FROM public_atlas.grants g
WHERE g.start_date IS NOT NULL
  AND g.end_date   IS NOT NULL
  AND g.end_date   >= g.start_date
  AND g.start_date <= p_as_of_date
  AND g.end_date   >= p_as_of_date
GROUP BY 1
ORDER BY 1;
$$;

-- Index to keep date-range runway queries sub-10ms across 16,259 grants
CREATE INDEX IF NOT EXISTS idx_grants_active_date_window
    ON public_atlas.grants (end_date, start_date)
    INCLUDE (funding_total_usd)
    WHERE start_date IS NOT NULL AND end_date IS NOT NULL;

-- Grant read-only execution to Atlas AI assistant role
GRANT SELECT ON public_atlas.v_grant_funding_dynamic TO ai_assistant_ro;
GRANT EXECUTE ON FUNCTION public_atlas.get_funding_runway_as_of(DATE, UUID, UUID) TO ai_assistant_ro;
GRANT EXECUTE ON FUNCTION public_atlas.get_funding_expiry_cliff_as_of(DATE) TO ai_assistant_ro;


-- ============================================================================
-- Shared vs. Unshared & Lead PI Dynamic Remaining Funds Leaderboard Function
-- Supports 4 attribution lenses dynamically on CURRENT_DATE or any picked date:
--   'lead_pi'       -> 100% credit ONLY where investigator_role = 'PI' (zero Co-I double-count)
--   'equal_split'   -> 1 / investigator_count fractional share (sums strictly to ASU total)
--   'sole_unshared' -> ONLY single-investigator (1 PI) unshared awards
--   'full_credit'   -> 100% full grant attribution for every listed PI or CoI
-- ============================================================================
CREATE OR REPLACE FUNCTION public_atlas.get_scholar_funding_leaderboard_as_of(
    p_as_of_date      DATE    DEFAULT CURRENT_DATE,
    p_allocation_mode TEXT    DEFAULT 'lead_pi',
    p_biodesign_only  BOOLEAN DEFAULT FALSE,
    p_limit           INT     DEFAULT 50
)
RETURNS TABLE (
    rank_pos                  BIGINT,
    person_id                 UUID,
    full_name                 TEXT,
    primary_unit              TEXT,
    is_biodesign              BOOLEAN,
    active_grants_count       BIGINT,
    sole_active_count         BIGINT,
    shared_active_count       BIGINT,
    lead_pi_remaining_usd     NUMERIC(18,2),
    equal_split_remaining_usd NUMERIC(18,2),
    sole_unshared_rem_usd     NUMERIC(18,2),
    shared_split_rem_usd      NUMERIC(18,2),
    full_credit_rem_usd       NUMERIC(18,2),
    ended_awarded_usd         NUMERIC(18,2),
    ranked_metric_usd         NUMERIC(18,2),
    allocation_mode           TEXT
)
LANGUAGE SQL
STABLE
SECURITY INVOKER
AS $$
WITH grant_team_sizes AS (
    SELECT
        gi.grant_id,
        GREATEST(1, COUNT(DISTINCT gi.person_id))::NUMERIC AS team_size
    FROM public_atlas.grant_investigators gi
    GROUP BY gi.grant_id
),
grant_runway AS (
    SELECT
        g.grant_id,
        COALESCE(g.funding_total_usd, 0)::NUMERIC(18,2) AS amt,
        CASE
            WHEN g.start_date IS NOT NULL AND g.end_date IS NOT NULL AND g.end_date >= g.start_date
                 AND g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN 'active'
            WHEN g.end_date IS NOT NULL AND g.end_date < p_as_of_date THEN 'ended'
            ELSE 'other'
        END AS bucket,
        CASE
            WHEN g.start_date IS NOT NULL AND g.end_date IS NOT NULL AND g.end_date >= g.start_date
                 AND g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN
                ROUND(COALESCE(g.funding_total_usd, 0)
                      * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC
                         / GREATEST(1, (g.end_date - g.start_date))::NUMERIC), 2)
            ELSE 0::NUMERIC(18,2)
        END AS rem_usd,
        COALESCE(ts.team_size, 1) AS team_size
    FROM public_atlas.grants g
    LEFT JOIN grant_team_sizes ts ON ts.grant_id = g.grant_id
),
per_scholar AS (
    SELECT
        p.person_id,
        p.display_name AS full_name,
        COALESCE(p.primary_org_name, 'Arizona State University') AS primary_unit,
        COALESCE(p.is_biodesign_unit, FALSE) AS is_biodesign,
        COUNT(DISTINCT gr.grant_id) FILTER (WHERE gr.bucket = 'active')::BIGINT AS active_grants_count,
        COUNT(DISTINCT gr.grant_id) FILTER (WHERE gr.bucket = 'active' AND gr.team_size = 1)::BIGINT AS sole_active_count,
        COUNT(DISTINCT gr.grant_id) FILTER (WHERE gr.bucket = 'active' AND gr.team_size > 1)::BIGINT AS shared_active_count,
        COALESCE(SUM(gr.rem_usd) FILTER (WHERE gr.bucket = 'active' AND UPPER(COALESCE(gi.role, '')) = 'PI'), 0)::NUMERIC(18,2) AS lead_pi_remaining_usd,
        COALESCE(SUM(ROUND(gr.rem_usd / gr.team_size, 2)) FILTER (WHERE gr.bucket = 'active'), 0)::NUMERIC(18,2) AS equal_split_remaining_usd,
        COALESCE(SUM(gr.rem_usd) FILTER (WHERE gr.bucket = 'active' AND gr.team_size = 1), 0)::NUMERIC(18,2) AS sole_unshared_rem_usd,
        COALESCE(SUM(ROUND(gr.rem_usd / gr.team_size, 2)) FILTER (WHERE gr.bucket = 'active' AND gr.team_size > 1), 0)::NUMERIC(18,2) AS shared_split_rem_usd,
        COALESCE(SUM(gr.rem_usd) FILTER (WHERE gr.bucket = 'active'), 0)::NUMERIC(18,2) AS full_credit_rem_usd,
        COALESCE(SUM(gr.amt) FILTER (WHERE gr.bucket = 'ended'), 0)::NUMERIC(18,2) AS ended_awarded_usd
    FROM public_atlas.mv_researcher_directory p
    JOIN public_atlas.grant_investigators gi ON gi.person_id = p.person_id
    JOIN grant_runway gr ON gr.grant_id = gi.grant_id
    WHERE (NOT p_biodesign_only OR COALESCE(p.is_biodesign_unit, FALSE))
    GROUP BY p.person_id, p.display_name, p.primary_org_name, p.is_biodesign_unit
),
scored AS (
    SELECT
        ps.*,
        CASE LOWER(COALESCE(p_allocation_mode, 'lead_pi'))
            WHEN 'equal_split'   THEN ps.equal_split_remaining_usd
            WHEN 'sole_unshared' THEN ps.sole_unshared_rem_usd
            WHEN 'full_credit'   THEN ps.full_credit_rem_usd
            ELSE ps.lead_pi_remaining_usd
        END AS ranked_metric_usd
    FROM per_scholar ps
)
SELECT
    ROW_NUMBER() OVER (ORDER BY ranked_metric_usd DESC, equal_split_remaining_usd DESC, full_name ASC)::BIGINT AS rank_pos,
    person_id,
    full_name,
    primary_unit,
    is_biodesign,
    active_grants_count,
    sole_active_count,
    shared_active_count,
    lead_pi_remaining_usd,
    equal_split_remaining_usd,
    sole_unshared_rem_usd,
    shared_split_rem_usd,
    full_credit_rem_usd,
    ended_awarded_usd,
    ranked_metric_usd,
    LOWER(COALESCE(p_allocation_mode, 'lead_pi'))::TEXT AS allocation_mode
FROM scored
WHERE ranked_metric_usd > 0
ORDER BY rank_pos
LIMIT GREATEST(1, LEAST(p_limit, 250));
$$;

GRANT EXECUTE ON FUNCTION public_atlas.get_scholar_funding_leaderboard_as_of(DATE, TEXT, BOOLEAN, INT) TO ai_assistant_ro;


-- ============================================================================
-- Shared Multi-PI Team Roster Drill-Down (Powers Screen 11 -> Screen 12 flow)
-- Given any shared grant_id + as_of_date, returns all PI & CoI team members,
-- each member's equal 1/N share of THIS grant, AND each member's complete
-- personal active / sole / split / ended funding summary in a single query.
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_grant_inv_grant_person
    ON public_atlas.grant_investigators (grant_id, person_id)
    INCLUDE (role, investigator_name);

CREATE OR REPLACE FUNCTION public_atlas.get_grant_shared_team_as_of(
    p_grant_id   UUID,
    p_as_of_date DATE DEFAULT CURRENT_DATE
)
RETURNS TABLE (
    member_order               BIGINT,
    person_id                  UUID,
    display_name               TEXT,
    grant_role                 TEXT,
    primary_org_name           TEXT,
    primary_org_code           TEXT,
    is_biodesign_unit          BOOLEAN,
    team_size                  INT,
    this_grant_award_usd       NUMERIC(18,2),
    this_grant_remaining_usd   NUMERIC(18,2),
    this_grant_split_rem_usd   NUMERIC(18,2),
    this_grant_days_left       INT,
    personal_active_grants     BIGINT,
    personal_sole_grants       BIGINT,
    personal_full_rem_usd      NUMERIC(18,2),
    personal_split_rem_usd     NUMERIC(18,2),
    personal_sole_rem_usd      NUMERIC(18,2),
    personal_lead_rem_usd      NUMERIC(18,2),
    personal_ended_usd         NUMERIC(18,2),
    personal_ended_grants      BIGINT,
    skysong_ip_count           BIGINT,
    fe_awards_count            BIGINT
)
LANGUAGE SQL
STABLE
SECURITY INVOKER
AS $$
WITH target_grant AS (
    SELECT
        g.grant_id,
        COALESCE(g.funding_total_usd, 0)::NUMERIC(18,2) AS award_usd,
        CASE
            WHEN g.start_date IS NOT NULL AND g.end_date IS NOT NULL AND g.end_date >= g.start_date
                 AND g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN
                ROUND(COALESCE(g.funding_total_usd, 0)
                      * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC
                         / GREATEST(1, (g.end_date - g.start_date))::NUMERIC), 2)
            ELSE 0::NUMERIC(18,2)
        END AS rem_usd,
        CASE
            WHEN g.end_date IS NOT NULL AND g.end_date >= p_as_of_date THEN (g.end_date - p_as_of_date)::INT
            ELSE 0
        END AS days_left
    FROM public_atlas.grants g
    WHERE g.grant_id = p_grant_id
),
roster AS (
    SELECT DISTINCT ON (COALESCE(gi.person_id::TEXT, LOWER(gi.investigator_name)))
        gi.person_id,
        COALESCE(d.display_name, gi.investigator_name) AS display_name,
        COALESCE(NULLIF(UPPER(TRIM(gi.role)), ''), 'CoI') AS grant_role,
        COALESCE(d.primary_org_name, 'Arizona State University') AS primary_org_name,
        COALESCE(d.primary_org_code, '') AS primary_org_code,
        COALESCE(d.is_biodesign_unit, FALSE) AS is_biodesign_unit,
        COALESCE(d.technologies_count, 0)::BIGINT AS skysong_ip_count,
        COALESCE(d.fe_awards_count, 0)::BIGINT AS fe_awards_count
    FROM public_atlas.grant_investigators gi
    LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = gi.person_id
    WHERE gi.grant_id = p_grant_id
    ORDER BY COALESCE(gi.person_id::TEXT, LOWER(gi.investigator_name)),
             CASE WHEN UPPER(TRIM(COALESCE(gi.role, ''))) = 'PI' THEN 0 ELSE 1 END
),
team_meta AS (
    SELECT GREATEST(1, COUNT(*))::INT AS team_size FROM roster
),
member_grant_sizes AS (
    SELECT gi2.grant_id, GREATEST(1, COUNT(DISTINCT COALESCE(gi2.person_id::TEXT, LOWER(gi2.investigator_name))))::NUMERIC AS n_members
    FROM public_atlas.grant_investigators gi2
    WHERE gi2.grant_id IN (
        SELECT DISTINCT gi3.grant_id
        FROM public_atlas.grant_investigators gi3
        JOIN roster r ON r.person_id = gi3.person_id
    )
    GROUP BY gi2.grant_id
),
member_portfolios AS (
    SELECT
        r.person_id,
        COUNT(DISTINCT g.grant_id) FILTER (
            WHERE g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date
        )::BIGINT AS active_grants,
        COUNT(DISTINCT g.grant_id) FILTER (
            WHERE g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date AND mgs.n_members = 1
        )::BIGINT AS sole_grants,
        COALESCE(SUM(
            ROUND(COALESCE(g.funding_total_usd, 0)
                  * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC / GREATEST(1, (g.end_date - g.start_date))::NUMERIC), 2)
        ) FILTER (WHERE g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date), 0)::NUMERIC(18,2) AS full_rem_usd,
        COALESCE(SUM(
            ROUND((COALESCE(g.funding_total_usd, 0)
                  * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC / GREATEST(1, (g.end_date - g.start_date))::NUMERIC)) / mgs.n_members, 2)
        ) FILTER (WHERE g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date), 0)::NUMERIC(18,2) AS split_rem_usd,
        COALESCE(SUM(
            ROUND(COALESCE(g.funding_total_usd, 0)
                  * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC / GREATEST(1, (g.end_date - g.start_date))::NUMERIC), 2)
        ) FILTER (WHERE g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date AND mgs.n_members = 1), 0)::NUMERIC(18,2) AS sole_rem_usd,
        COALESCE(SUM(
            ROUND(COALESCE(g.funding_total_usd, 0)
                  * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC / GREATEST(1, (g.end_date - g.start_date))::NUMERIC), 2)
        ) FILTER (WHERE g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date AND UPPER(TRIM(COALESCE(gi.role, ''))) = 'PI'), 0)::NUMERIC(18,2) AS lead_rem_usd,
        COALESCE(SUM(g.funding_total_usd) FILTER (WHERE g.end_date < p_as_of_date), 0)::NUMERIC(18,2) AS ended_usd,
        COUNT(DISTINCT g.grant_id) FILTER (WHERE g.end_date < p_as_of_date)::BIGINT AS ended_grants
    FROM roster r
    JOIN public_atlas.grant_investigators gi ON gi.person_id = r.person_id
    JOIN public_atlas.grants g ON g.grant_id = gi.grant_id
    JOIN member_grant_sizes mgs ON mgs.grant_id = g.grant_id
    WHERE g.start_date IS NOT NULL AND g.end_date IS NOT NULL AND g.end_date >= g.start_date
    GROUP BY r.person_id
)
SELECT
    ROW_NUMBER() OVER (
        ORDER BY CASE WHEN r.grant_role = 'PI' THEN 0 ELSE 1 END,
                 COALESCE(mp.active_grants, 0) DESC,
                 COALESCE(mp.full_rem_usd, 0) DESC,
                 COALESCE(mp.ended_usd, 0) DESC,
                 r.display_name ASC
    )::BIGINT AS member_order,
    r.person_id,
    r.display_name,
    r.grant_role,
    r.primary_org_name,
    r.primary_org_code,
    r.is_biodesign_unit,
    tm.team_size,
    tg.award_usd AS this_grant_award_usd,
    tg.rem_usd AS this_grant_remaining_usd,
    ROUND(tg.rem_usd / tm.team_size::NUMERIC, 2)::NUMERIC(18,2) AS this_grant_split_rem_usd,
    tg.days_left AS this_grant_days_left,
    COALESCE(mp.active_grants, 0) AS personal_active_grants,
    COALESCE(mp.sole_grants, 0) AS personal_sole_grants,
    COALESCE(mp.full_rem_usd, 0)::NUMERIC(18,2) AS personal_full_rem_usd,
    COALESCE(mp.split_rem_usd, 0)::NUMERIC(18,2) AS personal_split_rem_usd,
    COALESCE(mp.sole_rem_usd, 0)::NUMERIC(18,2) AS personal_sole_rem_usd,
    COALESCE(mp.lead_rem_usd, 0)::NUMERIC(18,2) AS personal_lead_rem_usd,
    COALESCE(mp.ended_usd, 0)::NUMERIC(18,2) AS personal_ended_usd,
    COALESCE(mp.ended_grants, 0) AS personal_ended_grants,
    r.skysong_ip_count,
    r.fe_awards_count
FROM roster r
CROSS JOIN target_grant tg
CROSS JOIN team_meta tm
LEFT JOIN member_portfolios mp ON mp.person_id = r.person_id
ORDER BY member_order;
$$;


-- ============================================================================
-- Individual Scholar Dynamic Funding & Co-PI Ledger (Powers Screen 12)
-- Returns every active + ended grant for one scholar, with clickable team_size,
-- sole vs. shared flags, time-prorated elapsed/remaining $, and co-PI JSONB
-- so users can click back into any shared team or hop to any co-investigator.
-- ============================================================================
CREATE OR REPLACE FUNCTION public_atlas.get_scholar_funding_portfolio_as_of(
    p_person_id  UUID,
    p_as_of_date DATE DEFAULT CURRENT_DATE
)
RETURNS TABLE (
    grant_id                  UUID,
    grant_title               TEXT,
    primary_funder            TEXT,
    scholar_role              TEXT,
    funding_bucket            TEXT,
    is_sole_unshared          BOOLEAN,
    team_size                 INT,
    start_date                DATE,
    end_date                  DATE,
    award_total_usd           NUMERIC(18,2),
    est_elapsed_usd           NUMERIC(18,2),
    est_remaining_usd         NUMERIC(18,2),
    equal_split_remaining_usd NUMERIC(18,2),
    days_remaining            INT,
    remaining_pct             NUMERIC(5,2),
    co_investigators          JSONB
)
LANGUAGE SQL
STABLE
SECURITY INVOKER
AS $$
WITH my_grants AS (
    SELECT DISTINCT ON (gi.grant_id)
        gi.grant_id,
        COALESCE(NULLIF(UPPER(TRIM(gi.role)), ''), 'CoI') AS scholar_role
    FROM public_atlas.grant_investigators gi
    WHERE gi.person_id = p_person_id
    ORDER BY gi.grant_id, CASE WHEN UPPER(TRIM(COALESCE(gi.role, ''))) = 'PI' THEN 0 ELSE 1 END
),
team_agg AS (
    SELECT
        gi.grant_id,
        GREATEST(1, COUNT(DISTINCT COALESCE(gi.person_id::TEXT, LOWER(gi.investigator_name))))::INT AS team_size,
        COALESCE(
            JSONB_AGG(
                JSONB_BUILD_OBJECT(
                    'person_id', gi.person_id,
                    'name', COALESCE(d.display_name, gi.investigator_name),
                    'role', COALESCE(NULLIF(UPPER(TRIM(gi.role)), ''), 'CoI'),
                    'unit_code', COALESCE(d.primary_org_code, '')
                )
                ORDER BY CASE WHEN UPPER(TRIM(COALESCE(gi.role, ''))) = 'PI' THEN 0 ELSE 1 END, gi.investigator_name
            ) FILTER (WHERE gi.person_id IS DISTINCT FROM p_person_id),
            '[]'::JSONB
        ) AS co_investigators
    FROM public_atlas.grant_investigators gi
    LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = gi.person_id
    WHERE gi.grant_id IN (SELECT grant_id FROM my_grants)
    GROUP BY gi.grant_id
),
funders_agg AS (
    SELECT DISTINCT ON (gft.grant_id)
        gft.grant_id,
        gft.raw_funder_name AS primary_funder
    FROM public_atlas.grant_funding_tranches gft
    WHERE gft.grant_id IN (SELECT grant_id FROM my_grants)
    ORDER BY gft.grant_id, gft.amount_numeric DESC NULLS LAST
)
SELECT
    g.grant_id,
    g.title AS grant_title,
    COALESCE(fa.primary_funder, 'External Sponsor') AS primary_funder,
    mg.scholar_role,
    CASE
        WHEN g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN 'active'
        WHEN g.end_date < p_as_of_date THEN 'ended'
        ELSE 'upcoming'
    END AS funding_bucket,
    (COALESCE(ta.team_size, 1) = 1) AS is_sole_unshared,
    COALESCE(ta.team_size, 1) AS team_size,
    g.start_date,
    g.end_date,
    COALESCE(g.funding_total_usd, 0)::NUMERIC(18,2) AS award_total_usd,
    CASE
        WHEN g.end_date < p_as_of_date THEN COALESCE(g.funding_total_usd, 0)::NUMERIC(18,2)
        WHEN g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN
            ROUND(COALESCE(g.funding_total_usd, 0)
                  * (GREATEST(0, (p_as_of_date - g.start_date))::NUMERIC
                     / GREATEST(1, (g.end_date - g.start_date))::NUMERIC), 2)
        ELSE 0::NUMERIC(18,2)
    END AS est_elapsed_usd,
    CASE
        WHEN g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN
            ROUND(COALESCE(g.funding_total_usd, 0)
                  * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC
                     / GREATEST(1, (g.end_date - g.start_date))::NUMERIC), 2)
        ELSE 0::NUMERIC(18,2)
    END AS est_remaining_usd,
    CASE
        WHEN g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN
            ROUND((COALESCE(g.funding_total_usd, 0)
                  * (GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC
                     / GREATEST(1, (g.end_date - g.start_date))::NUMERIC)) / GREATEST(1, ta.team_size)::NUMERIC, 2)
        ELSE 0::NUMERIC(18,2)
    END AS equal_split_remaining_usd,
    CASE
        WHEN g.end_date >= p_as_of_date THEN (g.end_date - p_as_of_date)::INT
        ELSE 0
    END AS days_remaining,
    CASE
        WHEN g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN
            ROUND(100.0 * GREATEST(0, (g.end_date - p_as_of_date))::NUMERIC
                  / GREATEST(1, (g.end_date - g.start_date))::NUMERIC, 2)
        ELSE 0::NUMERIC(5,2)
    END AS remaining_pct,
    COALESCE(ta.co_investigators, '[]'::JSONB) AS co_investigators
FROM my_grants mg
JOIN public_atlas.grants g ON g.grant_id = mg.grant_id
LEFT JOIN team_agg ta ON ta.grant_id = g.grant_id
LEFT JOIN funders_agg fa ON fa.grant_id = g.grant_id
WHERE g.start_date IS NOT NULL AND g.end_date IS NOT NULL AND g.end_date >= g.start_date
ORDER BY
    CASE
        WHEN g.start_date <= p_as_of_date AND g.end_date >= p_as_of_date THEN 0
        WHEN g.start_date > p_as_of_date THEN 1
        ELSE 2
    END,
    est_remaining_usd DESC,
    award_total_usd DESC;
$$;

GRANT EXECUTE ON FUNCTION public_atlas.get_grant_shared_team_as_of(UUID, DATE) TO ai_assistant_ro;
GRANT EXECUTE ON FUNCTION public_atlas.get_scholar_funding_portfolio_as_of(UUID, DATE) TO ai_assistant_ro;
