/**
 * How-tos: Planning templates that guide the agent when creating plans.
 * Similar structure to skills but focused on step-by-step planning guidance.
 * When the agent starts a task, relevant how-tos are matched and injected to update the plan.
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "fs";
import ignore from "ignore";
import { homedir } from "os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "path";
import { CONFIG_DIR_NAME, getAgentDir } from "../config.js";
import { parseFrontmatter } from "../utils/frontmatter.js";
import type { ResourceDiagnostic } from "./diagnostics.js";

const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;
const IGNORE_FILE_NAMES = [".gitignore", ".ignore", ".fdignore"];
const MIN_SIMILARITY_THRESHOLD = 0.15;
const MAX_MATCHES = 3;

type IgnoreMatcher = ReturnType<typeof ignore>;

function toPosixPath(p: string): string {
	return p.split(sep).join("/");
}

function prefixIgnorePattern(line: string, prefix: string): string | null {
	const trimmed = line.trim();
	if (!trimmed) return null;
	if (trimmed.startsWith("#") && !trimmed.startsWith("\\#")) return null;

	let pattern = line;
	let negated = false;

	if (pattern.startsWith("!")) {
		negated = true;
		pattern = pattern.slice(1);
	} else if (pattern.startsWith("\\!")) {
		pattern = pattern.slice(1);
	}

	if (pattern.startsWith("/")) {
		pattern = pattern.slice(1);
	}

	const prefixed = prefix ? `${prefix}${pattern}` : pattern;
	return negated ? `!${prefixed}` : prefixed;
}

function addIgnoreRules(ig: IgnoreMatcher, dir: string, rootDir: string): void {
	const relativeDir = relative(rootDir, dir);
	const prefix = relativeDir ? `${toPosixPath(relativeDir)}/` : "";

	for (const filename of IGNORE_FILE_NAMES) {
		const ignorePath = join(dir, filename);
		if (!existsSync(ignorePath)) continue;
		try {
			const content = readFileSync(ignorePath, "utf-8");
			const patterns = content
				.split(/\r?\n/)
				.map((line) => prefixIgnorePattern(line, prefix))
				.filter((line): line is string => Boolean(line));
			if (patterns.length > 0) {
				ig.add(patterns);
			}
		} catch {}
	}
}

export interface HowToFrontmatter {
	name?: string;
	description?: string;
	keywords?: string;
	[key: string]: unknown;
}

export interface HowTo {
	name: string;
	description: string;
	keywords: string;
	filePath: string;
	baseDir: string;
	source: string;
	content: string;
}

export interface LoadHowTosResult {
	howTos: HowTo[];
	diagnostics: ResourceDiagnostic[];
}

function tokenize(text: string): Set<string> {
	return new Set(
		text
			.toLowerCase()
			.replace(/[^\w\s-]/g, " ")
			.split(/\s+/)
			.filter((w) => w.length > 2),
	);
}

const STOP_WORDS = new Set([
	"the",
	"and",
	"for",
	"with",
	"from",
	"that",
	"this",
	"have",
	"has",
	"are",
	"was",
	"were",
	"been",
	"will",
	"would",
	"could",
	"should",
	"about",
	"into",
	"through",
	"during",
	"before",
	"after",
	"which",
	"when",
	"what",
	"where",
	"how",
	"can",
	"need",
	"your",
	"you",
]);

function filterStopWords(tokens: Set<string>): Set<string> {
	const filtered = new Set<string>();
	for (const t of tokens) {
		if (!STOP_WORDS.has(t) && t.length > 2) filtered.add(t);
	}
	return filtered;
}

/**
 * Compute similarity between a task prompt and a how-to.
 * Uses normalized keyword overlap. Returns 0-1.
 */
export function computeSimilarity(prompt: string, howTo: HowTo): number {
	const promptTokens = filterStopWords(tokenize(prompt));
	if (promptTokens.size === 0) return 0;

	const howToText = `${howTo.description} ${howTo.keywords}`.trim();
	const howToTokens = filterStopWords(tokenize(howToText));
	if (howToTokens.size === 0) return 0;

	let matches = 0;
	for (const t of promptTokens) {
		if (howToTokens.has(t)) matches++;
	}

	return matches / Math.max(promptTokens.size, howToTokens.size);
}

/**
 * Find how-tos relevant to the given task prompt.
 * Returns up to MAX_MATCHES how-tos above MIN_SIMILARITY_THRESHOLD, sorted by relevance.
 */
export function findRelevantHowTos(howTos: HowTo[], prompt: string): HowTo[] {
	const scored = howTos
		.map((h) => ({ howTo: h, score: computeSimilarity(prompt, h) }))
		.filter((s) => s.score >= MIN_SIMILARITY_THRESHOLD)
		.sort((a, b) => b.score - a.score);

	return scored.slice(0, MAX_MATCHES).map((s) => s.howTo);
}

function loadHowTosFromDirInternal(
	dir: string,
	source: string,
	includeRootFiles: boolean,
	ignoreMatcher?: IgnoreMatcher,
	rootDir?: string,
): LoadHowTosResult {
	const howTos: HowTo[] = [];
	const diagnostics: ResourceDiagnostic[] = [];

	if (!existsSync(dir)) {
		return { howTos, diagnostics };
	}

	const root = rootDir ?? dir;
	const ig = ignoreMatcher ?? ignore();
	addIgnoreRules(ig, dir, root);

	try {
		const entries = readdirSync(dir, { withFileTypes: true });

		for (const entry of entries) {
			if (entry.name.startsWith(".")) continue;
			if (entry.name === "node_modules") continue;

			const fullPath = join(dir, entry.name);

			let isDirectory = entry.isDirectory();
			let isFile = entry.isFile();
			if (entry.isSymbolicLink()) {
				try {
					const stats = statSync(fullPath);
					isDirectory = stats.isDirectory();
					isFile = stats.isFile();
				} catch {
					continue;
				}
			}

			const relPath = toPosixPath(relative(root, fullPath));
			const ignorePath = isDirectory ? `${relPath}/` : relPath;
			if (ig.ignores(ignorePath)) continue;

			if (isDirectory) {
				const subResult = loadHowTosFromDirInternal(fullPath, source, false, ig, root);
				howTos.push(...subResult.howTos);
				diagnostics.push(...subResult.diagnostics);
				continue;
			}

			if (!isFile) continue;

			const isRootMd = includeRootFiles && entry.name.endsWith(".md");
			const isHowToMd = !includeRootFiles && entry.name === "HOW_TO.md";
			if (!isRootMd && !isHowToMd) continue;

			const result = loadHowToFromFile(fullPath, source);
			if (result.howTo) {
				howTos.push(result.howTo);
			}
			diagnostics.push(...result.diagnostics);
		}
	} catch {}

	return { howTos, diagnostics };
}

function loadHowToFromFile(
	filePath: string,
	source: string,
): { howTo: HowTo | null; diagnostics: ResourceDiagnostic[] } {
	const diagnostics: ResourceDiagnostic[] = [];

	try {
		const rawContent = readFileSync(filePath, "utf-8");
		const { frontmatter, body } = parseFrontmatter<HowToFrontmatter>(rawContent);
		const howToDir = dirname(filePath);
		const parentDirName = basename(howToDir);

		if (!frontmatter.description || frontmatter.description.trim() === "") {
			diagnostics.push({ type: "warning", message: "how-to description is required", path: filePath });
			return { howTo: null, diagnostics };
		}

		if (frontmatter.description.length > MAX_DESCRIPTION_LENGTH) {
			diagnostics.push({
				type: "warning",
				message: `description exceeds ${MAX_DESCRIPTION_LENGTH} characters`,
				path: filePath,
			});
		}

		const name = frontmatter.name || parentDirName;
		if (name.length > MAX_NAME_LENGTH) {
			diagnostics.push({
				type: "warning",
				message: `name exceeds ${MAX_NAME_LENGTH} characters`,
				path: filePath,
			});
		}

		const keywords = typeof frontmatter.keywords === "string" ? frontmatter.keywords : "";

		return {
			howTo: {
				name,
				description: frontmatter.description,
				keywords,
				filePath,
				baseDir: howToDir,
				source,
				content: body.trim(),
			},
			diagnostics,
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : "failed to parse how-to file";
		diagnostics.push({ type: "warning", message, path: filePath });
		return { howTo: null, diagnostics };
	}
}

export interface LoadHowTosOptions {
	cwd?: string;
	agentDir?: string;
	howToPaths?: string[];
	includeDefaults?: boolean;
}

function normalizePath(input: string): string {
	const trimmed = input.trim();
	if (trimmed === "~") return homedir();
	if (trimmed.startsWith("~/")) return join(homedir(), trimmed.slice(2));
	if (trimmed.startsWith("~")) return join(homedir(), trimmed.slice(1));
	return trimmed;
}

function resolveHowToPath(p: string, cwd: string): string {
	const normalized = normalizePath(p);
	return isAbsolute(normalized) ? normalized : resolve(cwd, normalized);
}

/**
 * Load how-tos from all configured locations.
 */
export function loadHowTos(options: LoadHowTosOptions = {}): LoadHowTosResult {
	const { cwd = process.cwd(), agentDir, howToPaths = [], includeDefaults = true } = options;

	const resolvedAgentDir = agentDir ?? getAgentDir();
	const howToMap = new Map<string, HowTo>();
	const realPathSet = new Set<string>();
	const allDiagnostics: ResourceDiagnostic[] = [];

	function addHowTos(result: LoadHowTosResult) {
		allDiagnostics.push(...result.diagnostics);
		for (const h of result.howTos) {
			let realPath: string;
			try {
				realPath = realpathSync(h.filePath);
			} catch {
				realPath = h.filePath;
			}
			if (realPathSet.has(realPath)) continue;

			const existing = howToMap.get(h.name);
			if (existing) {
				allDiagnostics.push({
					type: "collision",
					message: `how-to name "${h.name}" collision`,
					path: h.filePath,
					collision: {
						resourceType: "how-to",
						name: h.name,
						winnerPath: existing.filePath,
						loserPath: h.filePath,
					},
				});
			} else {
				howToMap.set(h.name, h);
				realPathSet.add(realPath);
			}
		}
	}

	if (includeDefaults) {
		addHowTos(loadHowTosFromDirInternal(join(resolvedAgentDir, "how-tos"), "user", true));
		addHowTos(loadHowTosFromDirInternal(resolve(cwd, CONFIG_DIR_NAME, "how-tos"), "project", true));
		// .agents/how-tos in cwd and ancestors (mirror skills)
		const agentsHowTosDir = resolve(cwd, ".agents", "how-tos");
		if (existsSync(agentsHowTosDir)) {
			addHowTos(loadHowTosFromDirInternal(agentsHowTosDir, "project", true));
		}
	}

	for (const rawPath of howToPaths) {
		const resolvedPath = resolveHowToPath(rawPath, cwd);
		if (!existsSync(resolvedPath)) {
			allDiagnostics.push({ type: "warning", message: "how-to path does not exist", path: resolvedPath });
			continue;
		}

		try {
			const stats = statSync(resolvedPath);
			if (stats.isDirectory()) {
				addHowTos(loadHowTosFromDirInternal(resolvedPath, "path", true));
			} else if (stats.isFile() && resolvedPath.endsWith(".md")) {
				const result = loadHowToFromFile(resolvedPath, "path");
				if (result.howTo) {
					addHowTos({ howTos: [result.howTo], diagnostics: result.diagnostics });
				} else {
					allDiagnostics.push(...result.diagnostics);
				}
			} else {
				allDiagnostics.push({
					type: "warning",
					message: "how-to path is not a markdown file",
					path: resolvedPath,
				});
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : "failed to read how-to path";
			allDiagnostics.push({ type: "warning", message, path: resolvedPath });
		}
	}

	return {
		howTos: Array.from(howToMap.values()),
		diagnostics: allDiagnostics,
	};
}
