import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Widget } from '$lib/models/widgets';
import type { McpHostRun } from './mcp-host';
import type { AgentRunResult } from './run-case';

/**
 * What one case run did and left, kept on disk for diagnosis when `EVAL_TRANSCRIPT_DIR` is set.
 *
 * Phoenix keeps the output of a recorded run, but a dry run (no `PHOENIX_HOST`) keeps nothing,
 * and the lab's database is gone when the suite ends. A red case is only useful when someone can
 * read what the agent sent and what was saved, so the run's tool calls, its reply and the
 * widgets it left are written as JSON beside the result log. Unset, nothing is written.
 */
export async function keepTranscript(
	caseId: string,
	record: {
		/** An in-app run, or a run through the MCP surface. */
		readonly result: AgentRunResult | McpHostRun;
		readonly widgets: readonly Widget[];
		readonly verdict: string;
	}
): Promise<void> {
	const directory = process.env.EVAL_TRANSCRIPT_DIR;
	if (!directory) return;
	await mkdir(directory, { recursive: true });
	const { result } = record;
	const file = join(
		directory,
		`${caseId}--${result.model.replaceAll('/', '_')}--${new Date().toISOString().replaceAll(':', '-')}.json`
	);
	await writeFile(
		file,
		JSON.stringify(
			{
				caseId,
				model: result.model,
				status: result.status,
				failure: 'failure' in result ? (result.failure ?? null) : null,
				durationMs: result.durationMs,
				...('instructions' in result
					? { path: 'mcp', instructions: result.instructions, listedTools: result.listedTools }
					: { path: 'in-app' }),
				verdict: record.verdict,
				toolCalls: result.toolCalls,
				finalResponse: result.finalResponse,
				widgets: record.widgets.map((widget) => ({
					id: widget.id,
					title: widget.title,
					layout: widget.layout,
					data: widget.data,
					layoutRevision: widget.layoutRevision,
					dataRevision: widget.dataRevision
				}))
			},
			null,
			2
		),
		'utf8'
	);
}
