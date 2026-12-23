import { Pool } from "pg";

type SummaryRow = {
  turns: string;
  p50_model_calls: number | null;
  p90_model_calls: number | null;
  max_model_calls: number | null;
  turns_4plus_models: string;
  p90_tool_calls: number | null;
  max_tool_calls: number | null;
  model_cost_usd: string | null;
};

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const pool = new Pool({ connectionString: databaseUrl, max: 1 });

const turnCte = `
  with sequenced as (
    select
      chat_id,
      event_index,
      created_at,
      event,
      sum((event->>'type' = 'turn.started')::int)
        over (partition by chat_id order by event_index) as turn_seq
    from chat_event
    where event_index >= 0
  ),
  per_turn as (
    select
      chat_id,
      turn_seq,
      min(created_at) filter (where event->>'type' = 'turn.started') as started_at,
      count(*) filter (where event->>'type' = 'model.started') as model_calls,
      count(*) filter (where event->>'type' = 'call.requested') as tool_calls,
      string_agg(distinct event->'data'->>'modelId', ',')
        filter (where event->>'type' = 'model.started') as models,
      sum(coalesce((event->'data'->'usage'->>'inputTokens')::bigint, 0))
        filter (where event->>'type' = 'usage.recorded'
          and event->'data'->>'kind' = 'model') as input_tokens,
      sum(coalesce((event->'data'->'usage'->>'outputTokens')::bigint, 0))
        filter (where event->>'type' = 'usage.recorded'
          and event->'data'->>'kind' = 'model') as output_tokens,
      sum(coalesce((event->'data'->'usage'->>'costUsd')::numeric, 0))
        filter (where event->>'type' = 'usage.recorded'
          and event->'data'->>'kind' = 'model') as cost_usd,
      bool_or(
        event->>'type' = 'turn.settled'
        and coalesce((event->'data'->'cause')::text, '') like '%turn-budget%'
      ) as budget_stopped
    from sequenced
    where turn_seq > 0
    group by chat_id, turn_seq
  ),
  report_turns as (
    -- Event rows do not carry a reliable fixture marker. Keep every turn
    -- rather than silently dropping legitimate repeated or cancelled work.
    select * from per_turn
  )
`;

function number(value: string | number | null): number {
  if (typeof value === "number") return value;
  return value == null ? 0 : Number(value);
}

try {
  const [summaryResult, modelsResult, ledgerResult, budgetResult] =
    await Promise.all([
      pool.query<SummaryRow>(`${turnCte}
        select
          count(*) as turns,
          percentile_cont(0.5) within group (order by model_calls) as p50_model_calls,
          percentile_cont(0.9) within group (order by model_calls) as p90_model_calls,
          max(model_calls) as max_model_calls,
          count(*) filter (where model_calls >= 4) as turns_4plus_models,
          percentile_cont(0.9) within group (order by tool_calls) as p90_tool_calls,
          max(tool_calls) as max_tool_calls,
          round(sum(coalesce(cost_usd, 0)), 6) as model_cost_usd
        from report_turns
      `),
      pool.query<{ models: string | null; turns: string; cost_usd: string }>(
        `${turnCte}
          select coalesce(models, '(none)') as models, count(*) as turns,
            round(sum(coalesce(cost_usd, 0)), 6) as cost_usd
          from report_turns
          group by models
          order by count(*) desc
        `,
      ),
      pool.query<{ source: string; events: string; cost_usd: string }>(`
        select source, count(*) as events,
          round(sum(cost_micros)::numeric / 1000000, 6) as cost_usd
        from usage_event
        where source <> 'e2e'
        group by source
        order by sum(cost_micros) desc
      `),
      pool.query<{ budget_stops: string }>(`${turnCte}
        select count(*) filter (where budget_stopped) as budget_stops
        from report_turns
      `),
    ]);

  const summary = summaryResult.rows[0];
  if (!summary) throw new Error("History report returned no summary");

  process.stdout.write(
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        privacy: {
          messageContentRead: false,
          e2eLedgerExcluded: true,
          fixtureTurnsExcluded: false,
        },
        turns: {
          count: number(summary.turns),
          modelCalls: {
            p50: number(summary.p50_model_calls),
            p90: Math.round(number(summary.p90_model_calls) * 10) / 10,
            max: number(summary.max_model_calls),
            turnsAtLeast4: number(summary.turns_4plus_models),
          },
          toolCalls: {
            p90: Math.round(number(summary.p90_tool_calls) * 10) / 10,
            max: number(summary.max_tool_calls),
          },
          gatewayReportedModelCostUsd: number(summary.model_cost_usd),
          budgetStops: number(budgetResult.rows[0]?.budget_stops ?? 0),
        },
        routeMix: modelsResult.rows.map((row) => ({
          models: row.models,
          turns: number(row.turns),
          gatewayReportedCostUsd: number(row.cost_usd),
        })),
        ledger: ledgerResult.rows.map((row) => ({
          source: row.source,
          events: number(row.events),
          costUsd: number(row.cost_usd),
        })),
      },
      null,
      2,
    )}\n`,
  );
} finally {
  await pool.end();
}
