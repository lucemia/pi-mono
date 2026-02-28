/**
 * How-to Plan Extension
 *
 * Loads how-tos (planning templates) from ~/.pi/agent/how-tos/, .pi/how-tos/, and .agents/how-tos/.
 * When the agent starts a task, matches the prompt to relevant how-tos and injects planning
 * guidance so the agent can update its plan accordingly.
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { findRelevantHowTos, getAgentDir, loadHowTos } from "@mariozechner/pi-coding-agent";

export default function howToPlanExtension(pi: ExtensionAPI): void {
	pi.on("before_agent_start", async (event, ctx) => {
		const prompt = event.prompt?.trim();
		if (!prompt) return;

		const { howTos } = loadHowTos({
			cwd: ctx.cwd,
			agentDir: getAgentDir(),
		});

		if (howTos.length === 0) return;

		const relevant = findRelevantHowTos(howTos, prompt);
		if (relevant.length === 0) return;

		const blocks: string[] = [];
		for (const h of relevant) {
			blocks.push(`### ${h.name}\n${h.content}`);
		}

		const content = `[HOW-TO PLANNING GUIDANCE]
The following how-tos match this task. Use them to inform your plan structure and steps.

${blocks.join("\n\n---\n\n")}

Adapt the above templates to the current task. Output your plan under a "Plan:" header with numbered steps.`;

		return {
			message: {
				customType: "how-to-plan-guidance",
				content,
				display: false,
			},
		};
	});
}
