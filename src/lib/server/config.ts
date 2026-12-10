import { config as loadDotenv } from 'dotenv';
import { InfisicalSDK } from '@infisical/sdk';
import OpenAI from 'openai';
import { z } from 'zod';
type UserId = string & { readonly __brand: 'UserId' };

export const DEFAULT_LANGUAGE_MODEL_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_GENERATION_MODEL = 'deepseek/deepseek-v4-flash';

/** Mistral Document AI, which serves OCR on its own API rather than through OpenRouter. */
export const DEFAULT_MISTRAL_BASE_URL = 'https://api.mistral.ai/v1';
export const DEFAULT_OCR_MODEL = 'mistral-ocr-latest';

export const positiveNumberFromEnvironment = (name: string): number | undefined => {
	const raw = process.env[name];
	if (raw === undefined) return undefined;
	const value = Number(raw);
	if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be a positive number`);
	return value;
};

/**
 * A positive integer setting that has an application default. Hydration publishes the default
 * when the secrets backend has no value; a process that never hydrated reads it here.
 */
const positiveIntegerSetting = (
	name:
		| 'AUTHENTIK_REQUEST_TIMEOUT_MS'
		| 'MCP_CLIENT_UNUSED_RETENTION_MS'
		| 'MCP_CLIENT_SWEEP_INTERVAL_MS'
		| 'SESSION_MAX_LIFETIME_DAYS'
): number => {
	const value = Number(process.env[name] ?? APPLICATION_DEFAULTS[name]);
	if (!Number.isSafeInteger(value) || value < 1)
		throw new Error(`${name} must be a positive safe integer`);
	return value;
};

export const optionalProperty = <K extends string, V>(key: K, value: V | undefined) =>
	(value === undefined ? {} : { [key]: value }) as { [P in K]?: V };

export const requestActor = (user?: { readonly id: UserId }) => {
	if (!user) throw new Error('Authenticated user is required');
	return { userId: user.id };
};

export const authentikConfiguration = () => {
	const requestTimeoutMs = positiveIntegerSetting('AUTHENTIK_REQUEST_TIMEOUT_MS');
	const domain = process.env.AUTHENTIK_DOMAIN?.trim();
	const clientId = process.env.AUTHENTIK_CLIENT_ID?.trim();
	const clientSecret = process.env.AUTHENTIK_CLIENT_SECRET?.trim();
	const callbackUrl = process.env.AUTHENTIK_CALLBACK_URL?.trim();
	if (!domain || !clientId || !clientSecret || !callbackUrl)
		throw new Error(
			'Authentik OAuth not configured. Set AUTHENTIK_DOMAIN, AUTHENTIK_CLIENT_ID, AUTHENTIK_CLIENT_SECRET, AUTHENTIK_CALLBACK_URL.'
		);
	return { domain, clientId, clientSecret, callbackUrl, requestTimeoutMs };
};

export const requiredEnvironmentValue = (name: string): string => {
	const value = process.env[name];
	if (!value)
		throw new Error(
			`${name} is required. Refusing to start with its capability silently disabled.`
		);
	return value;
};

/** The public origin the deployment is reached at (`ORIGIN`); requests name its host. */
export const canonicalOrigin = (): URL => new URL(requiredEnvironmentValue('ORIGIN'));

export interface LanguageModelClientOptions {
	readonly baseURL?: string;
	readonly appURL?: string;
}

export const createLanguageModelClient = (
	apiKey: string,
	options: LanguageModelClientOptions = {}
): OpenAI =>
	new OpenAI({
		apiKey,
		baseURL: options.baseURL ?? DEFAULT_LANGUAGE_MODEL_BASE_URL,
		defaultHeaders: {
			'HTTP-Referer': options.appURL ?? 'http://localhost:5173',
			'X-OpenRouter-Title': 'FollowThrough'
		}
	});

/** Cached secrets are considered fresh for this long before Infisical is consulted again. */
export const DEFAULT_SECRET_TTL_SECONDS = 30 * 60;

/**
 * Retry a transient Infisical fetch failure (e.g. a cold-start network race)
 * before giving up, so a boot-time hiccup doesn't get cached as "no secret"
 * for the lifetime of the process.
 */
const INFISICAL_FETCH_RETRIES = 3;
const INFISICAL_FETCH_BACKOFF_SECONDS = [0.5, 1, 2];

export class SecretsNotFoundError extends Error {}
export class SecretsBackendError extends Error {}

export const REQUIRED_APPLICATION_KEYS = [
	'DATABASE_URL',
	'OPENROUTER_API_KEY',
	'MISTRAL_API_KEY',
	'AUTHENTIK_DOMAIN',
	'AUTHENTIK_CLIENT_ID',
	'AUTHENTIK_CLIENT_SECRET',
	'AUTHENTIK_CALLBACK_URL'
] as const;

/*
 * Request admission defaults. Each body limit admits the largest request its endpoint's schema
 * accepts, written in the longest encoding the format allows: JSON can write any character as a
 * 6-byte `\uXXXX` escape, and a form can write one as 9 bytes (three percent-encoded UTF-8
 * bytes). A body the schema accepts is therefore never refused for its size.
 */
const REQUEST_ADMISSION_DEFAULTS = {
	/* `CLIENT_ERROR_LIMITS`: a 2,000-character message, an 8,000-character stack and a route and
	   pathname of 500 each are 11,000 characters, 66,000 bytes escaped. The keys, escaped too,
	   the status and the punctuation add under 300 bytes. Rounded up to 65 KiB. */
	clientErrorBodyBytes: 65 * 1024,
	/* `OAUTH_REQUEST_LIMITS`: 10 redirect URIs of 8,000 characters and a 200-character name are
	   80,200 characters, 481,200 bytes escaped. The keys, the fixed grant, response and auth
	   method values, escaped too, and the punctuation add under 1 KiB. Rounded up to 480 KiB. */
	oauthRegistrationBodyBytes: 480 * 1024,
	/* `OAUTH_REQUEST_LIMITS` for an authorization-code grant, the larger kind: a 47-character
	   code, a 128-character PKCE verifier, an 8,000-character redirect URI, client_id and
	   resource, an 18-character grant type and 56 characters of keys are 24,249 characters,
	   218,241 bytes percent-encoded. The separators add 11. Rounded up to 216 KiB. */
	oauthTokenBodyBytes: 216 * 1024,
	/* One page's own cap (`MAX_REPORTS_PER_PAGE` in report-error.ts), so a page that sends every
	   report it may still fits in one window. */
	clientErrorReportsPerWindow: 20,
	/* The rolling minute the inline completion budget uses. Starting value; no measurement of
	   client error volume yet. */
	clientErrorWindowSeconds: 60
} as const;

export const APPLICATION_DEFAULTS = Object.freeze({
	ARCHIVE_MAX_EXPANDED_BYTES: '26214400',
	ARCHIVE_MAX_ENTRIES: '2000',
	CLIENT_ERROR_MAX_BODY_BYTES: String(REQUEST_ADMISSION_DEFAULTS.clientErrorBodyBytes),
	CLIENT_ERROR_REPORTS_PER_WINDOW: String(REQUEST_ADMISSION_DEFAULTS.clientErrorReportsPerWindow),
	CLIENT_ERROR_WINDOW_SECONDS: String(REQUEST_ADMISSION_DEFAULTS.clientErrorWindowSeconds),
	OAUTH_REGISTRATION_MAX_BODY_BYTES: String(REQUEST_ADMISSION_DEFAULTS.oauthRegistrationBodyBytes),
	OAUTH_TOKEN_MAX_BODY_BYTES: String(REQUEST_ADMISSION_DEFAULTS.oauthTokenBodyBytes),
	/* How long sign-in waits for each Authentik token or profile request. Starting value; no
	   measurement yet. The user waits on the callback page for the whole exchange. */
	AUTHENTIK_REQUEST_TIMEOUT_MS: '10000',
	/* How long an anonymous MCP client registration may go without a code before it is
	   deleted. Starting value; no measurement yet. A client normally uses its registration
	   within the 60-second code lifetime of the flow that created it; one day leaves room for a
	   user who abandons the consent screen and resumes later. */
	MCP_CLIENT_UNUSED_RETENTION_MS: '86400000',
	/* How often the worker deletes unused registrations. Starting value; no measurement yet.
	   Matches the upload reservation sweep, and is short beside the one-day retention. */
	MCP_CLIENT_SWEEP_INTERVAL_MS: '900000',
	/* A DOCX template is a ZIP package like an import archive, so its limits start from the
	   archive admission values above; no template-specific measurement exists yet. */
	TEMPLATE_MAX_BYTES: '26214400',
	TEMPLATE_MAX_EXPANDED_BYTES: '26214400',
	TEMPLATE_MAX_ENTRIES: '2000',
	/* One connector operation (listing tools, signing in, fetching an icon) in total. The MCP
	   SDK's default timeout for a single request (DEFAULT_REQUEST_TIMEOUT_MSEC, 60000 in
	   @modelcontextprotocol/sdk 1.29.0); without a total, paging resets it on every page. */
	CONNECTOR_OPERATION_TIMEOUT_MS: '60000',
	/* 'true' keeps agent turns readable in Phoenix (ADR 0030): prompts, answers and tool
	   payloads. 'false' keeps the trace shape, timing, ids and lengths without the text. */
	AGENT_TRACE_CONTENT: 'true',
	/* Agent run admission (ADR 0053). Starting values with no measurement yet, for an operator
	   to tune: five chat runs executing at once per account, fifty for the deployment. */
	AGENT_MAX_ACTIVE_RUNS_PER_USER: '5',
	AGENT_MAX_ACTIVE_RUNS: '50',
	/* How long a browser session may last from sign-in, however often it is renewed. Starting
	   value; no measurement yet. Three of the 30-day periods a session is issued and renewed
	   for; past it the user signs in again. */
	SESSION_MAX_LIFETIME_DAYS: '90',
	DB_NAME: 'followthrough',
	DB_USER: 'followthrough',
	ORIGIN: 'http://localhost:5173',
	OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
	OPENROUTER_DEFAULT_MODEL: 'openai/gpt-6-luna',
	OPENROUTER_RECOMMENDED_MODELS: 'openai/gpt-6-luna,anthropic/claude-sonnet-4.5',
	OPENROUTER_INLINE_MODEL: 'deepseek/deepseek-v4-flash',
	/* Read by services that hydrate lazily. Without entries here they are never
	   pulled from the secrets backend, so a user who clears the matching per-user
	   setting would fall back to a hard-coded literal rather than to whatever
	   this deployment configured. OPENROUTER_INLINE_COMPLETION_MODEL is
	   deliberately absent: it is checked ahead of OPENROUTER_INLINE_MODEL, so
	   giving it a default here would make that one unreachable. */
	OPENROUTER_ATTACHMENT_VISION_MODEL: 'google/gemini-2.5-flash-lite',
	MISTRAL_BASE_URL: 'https://api.mistral.ai/v1',
	MISTRAL_OCR_MODEL: 'mistral-ocr-latest',
	/* 'auto' rather than Exa: with the Exa engine attached, OpenAI reasoning models stream no
	   reasoning summary (GPT-6 Luna: 0 of 8 runs), so the chat shows no thinking at all. Auto
	   uses each provider's native search where it has one. Exa returned page content where
	   native search returns snippets; that is the trade made here.
	   Accepts auto | native | exa | firecrawl | parallel | perplexity. */
	OPENROUTER_WEB_SEARCH_ENGINE: 'auto',
	OPENROUTER_WEB_SEARCH_MAX_RESULTS: '20',
	OPENROUTER_WEB_SEARCH_MAX_TOTAL_RESULTS: '40',
	RETRIEVAL_CHUNK_TOKENS: '2400',
	RETRIEVAL_CHUNK_OVERLAP_TOKENS: '480',
	/* Attached context notes at or under this many tokens ride inside the user
	   message; larger ones are replaced by a pointer to the search_note tool. */
	CONTEXT_NOTE_TOKEN_LIMIT: '4000',
	S3_ENDPOINT: 'http://localhost:9000',
	S3_REGION: 'us-east-1',
	S3_ACCESS_KEY_ID: 'followthrough',
	S3_SECRET_ACCESS_KEY: 'followthrough-local-secret',
	S3_BUCKET: 'followthrough-attachments',
	S3_FORCE_PATH_STYLE: 'true',
	EVAL_RECORD: '0',
	EVAL_STRICT_CACHE: '0',
	EVAL_MODEL: 'deepseek/deepseek-v4-pro',
	EVAL_JUDGE_MODEL: 'deepseek/deepseek-v4-pro',
	EVAL_GATE: '0'
});

/**
 * Read from the secrets backend when present and left unset otherwise. Each one
 * turns a capability on; its absence is a state the capability reports, not a
 * default (connectors without CONNECTOR_SECRET_KEYS say they are not set up).
 */
/** The keys holding the client a deployment registered with a catalog vendor that offers no self-registration. */
export const connectorClientKeys = (id: string) => {
	const prefix = `CONNECTOR_${id.toUpperCase()}`;
	return { clientId: `${prefix}_CLIENT_ID`, clientSecret: `${prefix}_CLIENT_SECRET` } as const;
};

/**
 * The catalog vendors that need the operator's own client (ADR 0051). Spelled
 * out because `vite.config.ts` loads this module before `$lib` resolves; the
 * config spec holds it equal to the catalog's preregistered entries.
 */
export const PREREGISTERED_CONNECTORS = [
	'asana',
	'box',
	'github',
	'hubspot',
	'pagerduty',
	'render',
	'slack'
] as const;

export const OPTIONAL_APPLICATION_KEYS: readonly string[] = [
	'ATTACHMENT_RESERVATION_MAX_BYTES',
	'CONNECTOR_SECRET_KEYS',
	...PREREGISTERED_CONNECTORS.flatMap((id) => {
		const keys = connectorClientKeys(id);
		return [keys.clientId, keys.clientSecret];
	})
];

export const APPLICATION_KEYS: string[] = [
	...REQUIRED_APPLICATION_KEYS,
	...Object.keys(APPLICATION_DEFAULTS),
	...OPTIONAL_APPLICATION_KEYS
];

export const BOOTSTRAP_KEYS = [
	'INFISICAL_CLIENT_ID',
	'INFISICAL_CLIENT_SECRET',
	'INFISICAL_PROJECT_ID',
	'INFISICAL_ENVIRONMENT',
	'INFISICAL_URL'
] as const;

const PLATFORM_KEYS = new Set<string>([
	'CONFIG_SOURCE',
	'NODE_ENV',
	'CI',
	'GIT_COMMIT',
	/* adapter-node reads BODY_SIZE_LIMIT at module load, before hooks.server.ts can run
	   hydrateEnvironment(), so a hydrated value is always too late and the adapter keeps its
	   512K default. It has to be in the process environment before `node build` starts:
	   the Dockerfile sets it, docker-compose.prod.yml can override it. */
	'BODY_SIZE_LIMIT',
	/* Log verbosity is deployment policy (dev wants debug, prod wants info), never
	   an application secret. Read once by resolveLogLevel in infrastructure/telemetry/tracing. */
	'LOG_LEVEL',
	...BOOTSTRAP_KEYS
]);

/** Platform keys are supplied by the deployment, never by the secrets backend. */
const isPlatformKey = (key: string): boolean =>
	PLATFORM_KEYS.has(key) || key.startsWith('OTEL_') || key.startsWith('PHOENIX_');

export type Environment = Record<string, string | undefined>;

/** Copy platform-only keys from a .env file into the environment without overwriting it. */
export function mergePlatformEnvironment(
	environment: Environment,
	fileEnvironment: Record<string, string>
): Environment {
	for (const [key, value] of Object.entries(fileEnvironment)) {
		if (isPlatformKey(key) && environment[key] === undefined) environment[key] = value;
	}
	return environment;
}

export interface SecretsBackend {
	readSecret(secretName: string): Promise<string>;
	readOrDefault(secretName: string, fallback: string): Promise<string>;
	readOptional(secretName: string): Promise<string | undefined>;
}

export class EnvSecretsBackend implements SecretsBackend {
	constructor(private readonly environment: Environment = process.env) {}

	async readSecret(secretName: string): Promise<string> {
		const value = this.environment[secretName];
		if (value === undefined) throw new SecretsNotFoundError(`Missing env var: ${secretName}`);
		return value;
	}

	async readOrDefault(secretName: string, fallback: string): Promise<string> {
		return (await this.readOptional(secretName)) ?? fallback;
	}

	async readOptional(secretName: string): Promise<string | undefined> {
		return this.environment[secretName];
	}
}

/** Structural view of the Infisical SDK surface this module uses, so tests can supply a fake. */
export interface InfisicalLikeClient {
	auth(): {
		universalAuth: {
			login(options: { clientId: string; clientSecret: string }): Promise<unknown>;
		};
	};
	secrets(): {
		listSecrets(options: {
			projectId: string;
			environment: string;
			secretPath?: string;
			expandSecretReferences?: boolean;
			includeImports?: boolean;
			recursive?: boolean;
			viewSecretValue?: boolean;
		}): Promise<unknown>;
	};
}

const sleep = (seconds: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/**
 * What `listSecrets` answers with, as this adapter reads it.
 *
 * Two shapes, because the SDK has returned both: a bare array and an envelope
 * with the array under `secrets`. Only the two fields this code reads are
 * named, and the object is open, so the rest of a secret record passes through
 * untouched. An entry missing either field used to be dropped by a hand-written
 * predicate — a missing key then reached the application as an absent
 * environment variable rather than as a failed secret fetch, which is the same
 * silence a wrong project id produces.
 */
const infisicalSecretSchema = z.object({ secretKey: z.string(), secretValue: z.string() });
const infisicalSecretListSchema = z.union([
	z.array(infisicalSecretSchema),
	z.object({ secrets: z.array(infisicalSecretSchema) }).transform((body) => body.secrets)
]);

function snapshotFromResponse(response: unknown): Record<string, string> {
	const parsed = infisicalSecretListSchema.safeParse(response);
	if (!parsed.success) throw new Error('Infisical returned an invalid secret-list response');
	return Object.fromEntries(
		parsed.data
			.filter((secret) => !isPlatformKey(secret.secretKey))
			.map((secret) => [secret.secretKey, secret.secretValue])
	);
}

/**
 * Infisical backend with an in-memory TTL cache.
 *
 * The whole project is fetched in one `listSecrets` call and cached for `ttl`
 * seconds, so repeated reads (e.g. the per-request `hydrateEnvironment()`) never
 * hit the Infisical API more than once per TTL window.
 */
export class InfisicalSecretsBackend implements SecretsBackend {
	private snapshot: Record<string, string> = {};
	private expiresAt = 0;
	private inFlight: Promise<Record<string, string>> | undefined;

	constructor(
		private readonly client: InfisicalLikeClient,
		private readonly projectId: string,
		private readonly environment: string,
		private readonly ttl: number = DEFAULT_SECRET_TTL_SECONDS,
		private readonly login: () => Promise<unknown> = async () => undefined,
		private readonly now: () => number = () => Date.now() / 1000,
		private readonly wait: (seconds: number) => Promise<void> = sleep
	) {}

	async readSecret(secretName: string): Promise<string> {
		const snapshot = await this.currentSnapshot();
		const value = snapshot[secretName];
		if (value === undefined) throw new SecretsNotFoundError(`Secret ${secretName} not found`);
		return value;
	}

	async readOrDefault(secretName: string, fallback: string): Promise<string> {
		return (await this.readOptional(secretName)) ?? fallback;
	}

	async readOptional(secretName: string): Promise<string | undefined> {
		try {
			return await this.readSecret(secretName);
		} catch (error) {
			if (error instanceof SecretsNotFoundError) return undefined;
			throw error;
		}
	}

	private async currentSnapshot(): Promise<Record<string, string>> {
		if (this.now() < this.expiresAt) return this.snapshot;
		// Concurrent requests share a single refresh instead of stampeding Infisical.
		this.inFlight ??= this.fetchSnapshot().finally(() => (this.inFlight = undefined));
		return this.inFlight;
	}

	private async fetchSnapshot(): Promise<Record<string, string>> {
		let lastError: unknown;
		for (let attempt = 0; attempt < INFISICAL_FETCH_RETRIES; attempt += 1) {
			try {
				const response = await this.client.secrets().listSecrets({
					projectId: this.projectId,
					environment: this.environment,
					secretPath: '/',
					expandSecretReferences: true,
					includeImports: false,
					recursive: false,
					viewSecretValue: true
				});
				this.snapshot = snapshotFromResponse(response);
				this.expiresAt = this.now() + this.ttl;
				return this.snapshot;
				// chisel-ignore fail-loudly:silent-catch -- this bounded retry loop re-authenticates between attempts and throws the final backend failure below.
			} catch (error) {
				lastError = error;
				if (attempt === INFISICAL_FETCH_RETRIES - 1) break;
				console.warn(`[secrets] Infisical fetch failed (attempt ${attempt + 1}), retrying`);
				await this.wait(INFISICAL_FETCH_BACKOFF_SECONDS[attempt]);
				// The access token may simply have expired — re-authenticate before retrying.
				await this.login();
			}
		}
		throw new SecretsBackendError(
			`Failed to fetch secrets from Infisical: ${lastError instanceof Error ? lastError.message : String(lastError)}`
		);
	}
}

export class SecretsReader implements SecretsBackend {
	constructor(readonly backend: SecretsBackend) {}

	readSecret(secretName: string): Promise<string> {
		return this.backend.readSecret(secretName);
	}

	readOrDefault(secretName: string, fallback: string): Promise<string> {
		return this.backend.readOrDefault(secretName, fallback);
	}

	readOptional(secretName: string): Promise<string | undefined> {
		return this.backend.readOptional(secretName);
	}

	static async fromEnv(environment: Environment = process.env): Promise<SecretsReader> {
		loadDotenv({ processEnv: environment as NodeJS.ProcessEnv, quiet: true });

		const source = environment.CONFIG_SOURCE ?? 'infisical';
		if (source === 'env') return new SecretsReader(new EnvSecretsBackend(environment));
		if (source !== 'infisical')
			throw new Error('CONFIG_SOURCE must be either "infisical" or "env"');

		const missing = BOOTSTRAP_KEYS.filter((key) => !environment[key]?.trim());
		if (missing.length > 0)
			throw new Error(
				`Infisical bootstrap configuration is missing required variable${
					missing.length === 1 ? '' : 's'
				}: ${missing.join(', ')}`
			);

		const client = new InfisicalSDK({ siteUrl: environment.INFISICAL_URL });
		const login = () =>
			client.auth().universalAuth.login({
				clientId: environment.INFISICAL_CLIENT_ID!,
				clientSecret: environment.INFISICAL_CLIENT_SECRET!
			});
		await login();
		const secretsClient: InfisicalLikeClient = {
			auth: () => ({ universalAuth: { login } }),
			secrets: () => ({
				listSecrets: (options) => client.secrets().listSecrets(options)
			})
		};

		return new SecretsReader(
			new InfisicalSecretsBackend(
				secretsClient,
				environment.INFISICAL_PROJECT_ID!,
				environment.INFISICAL_ENVIRONMENT!,
				DEFAULT_SECRET_TTL_SECONDS,
				login
			)
		);
	}
}

let readerPromise: Promise<SecretsReader> | undefined;

/** Reset the process-wide reader. Tests use this to isolate cases. */
export function resetSecretsReader(): void {
	readerPromise = undefined;
}

export function secretsReader(environment: Environment = process.env): Promise<SecretsReader> {
	return (readerPromise ??= SecretsReader.fromEnv(environment).catch((error) => {
		readerPromise = undefined;
		throw error;
	}));
}

/**
 * Pull every application key through the secrets reader and publish it on the
 * environment. Safe to call on every request: reads are served from the
 * backend's TTL cache, so Infisical is consulted at most once per TTL window.
 */
export async function hydrateEnvironment({
	environment = process.env,
	reader
}: { environment?: Environment; reader?: SecretsReader } = {}): Promise<Environment> {
	const secrets = reader ?? (await secretsReader(environment));

	for (const key of APPLICATION_KEYS) {
		if (isPlatformKey(key)) continue;
		const value = (await secrets.readOptional(key))?.trim();
		const fallback = APPLICATION_DEFAULTS[key as keyof typeof APPLICATION_DEFAULTS];
		if (value) environment[key] = value;
		else if (fallback !== undefined) environment[key] = fallback;
		else delete environment[key];
	}

	const missing = REQUIRED_APPLICATION_KEYS.filter((key) => !environment[key]?.trim());
	if (missing.length > 0)
		throw new Error(
			`Application configuration is missing required variable${
				missing.length === 1 ? '' : 's'
			}: ${missing.join(', ')}`
		);

	return environment;
}

interface CookieJar {
	get(name: string): string | undefined;
	set(name: string, value: string, options: CookieOptions): void;
	delete(name: string, options: { path: string }): void;
}

interface CookieOptions {
	path: string;
	httpOnly: boolean;
	secure: boolean;
	sameSite: 'lax';
	maxAge: number;
}

const cookieOptions = (secure: boolean, maxAge: number): CookieOptions => ({
	path: '/',
	httpOnly: true,
	secure,
	sameSite: 'lax',
	maxAge
});

export const getSessionCookie = (cookies: Pick<CookieJar, 'get'>): string | null =>
	cookies.get('session') ?? null;

/** `token` is the session token itself, never the stored digest. */
export const setSessionCookie = (
	cookies: Pick<CookieJar, 'set'>,
	token: string,
	secure: boolean,
	expiresAt: Date,
	now = Date.now()
): void =>
	cookies.set(
		'session',
		token,
		cookieOptions(secure, Math.max(0, Math.floor((expiresAt.getTime() - now) / 1000)))
	);

// Public cookie protocol, also named by the browser's bootstrap model.
// Configuration must remain independent of application imports.
const workspaceAccountCookieName = 'workspace_account';

const workspaceAccountRenewalCookieName = 'workspace_account_renewed';
const workspaceAccountLifetime = 60 * 60 * 24 * 30;

export const setWorkspaceAccountCookie = (
	cookies: Pick<CookieJar, 'get' | 'set'>,
	accountId: string,
	secure: boolean,
	now = Date.now()
): void => {
	const renewed = Number(cookies.get(workspaceAccountRenewalCookieName));
	if (
		cookies.get(workspaceAccountCookieName) === accountId &&
		Number.isFinite(renewed) &&
		renewed > 0 &&
		renewed <= now &&
		now - renewed < workspaceAccountLifetime * 500
	)
		return;
	cookies.set(workspaceAccountCookieName, accountId, {
		...cookieOptions(secure, workspaceAccountLifetime),
		httpOnly: false
	});
	cookies.set(
		workspaceAccountRenewalCookieName,
		String(now),
		cookieOptions(secure, workspaceAccountLifetime)
	);
};

export const clearWorkspaceAccountCookie = (cookies: Pick<CookieJar, 'delete'>): void => {
	cookies.delete(workspaceAccountCookieName, { path: '/' });
	cookies.delete(workspaceAccountRenewalCookieName, { path: '/' });
};

export const deleteSessionCookie = (cookies: Pick<CookieJar, 'delete'>): void => {
	cookies.delete('session', { path: '/' });
	clearWorkspaceAccountCookie(cookies);
};

const pkceCookieSchema = z
	.object({ codeVerifier: z.string().min(1), state: z.string().min(1), returnTo: z.string() })
	.strict();

export const getPkceCookie = (
	cookies: Pick<CookieJar, 'get'>,
	state: string
): { codeVerifier: string; state: string; returnTo: string } | null => {
	const data = cookies.get(`oauth_${state}`);
	if (!data) return null;
	try {
		return pkceCookieSchema.parse(JSON.parse(data));
	} catch (error) {
		throw new Error('The OAuth verification cookie is corrupt', { cause: error });
	}
};

/** `returnTo` is where the browser goes after sign-in: a path on this origin. */
export const setPkceCookie = (
	cookies: Pick<CookieJar, 'set'>,
	sign: { state: string; codeVerifier: string; returnTo: string },
	secure: boolean
): void =>
	cookies.set(
		`oauth_${sign.state}`,
		JSON.stringify({ codeVerifier: sign.codeVerifier, state: sign.state, returnTo: sign.returnTo }),
		cookieOptions(secure, 600)
	);

export const deletePkceCookie = (cookies: Pick<CookieJar, 'delete'>, state: string): void =>
	cookies.delete(`oauth_${state}`, { path: '/' });

const positiveInteger = (name: string, fallback: number): number => {
	const value = process.env[name] === undefined ? fallback : Number(process.env[name]);
	if (!Number.isSafeInteger(value) || value < 1)
		throw new Error(`${name} must be a positive safe integer`);
	return value;
};

/**
 * Deployment admission for direct attachment uploads. Unset by default, so any size is
 * admitted: the product carries no attachment size ceiling (self-hosting docs, "Request and
 * archive admission"), and a deployment that wants one sets ATTACHMENT_RESERVATION_MAX_BYTES.
 */
export const attachmentAdmissionLimits = (): { readonly maxBytes?: number } => {
	const raw = process.env.ATTACHMENT_RESERVATION_MAX_BYTES;
	if (raw === undefined) return {};
	const maxBytes = Number(raw);
	if (!Number.isSafeInteger(maxBytes) || maxBytes < 1)
		throw new Error('ATTACHMENT_RESERVATION_MAX_BYTES must be a positive safe integer');
	return { maxBytes };
};

/** When an anonymous MCP client registration counts as unused, and how often the worker looks. */
export const mcpClientRetention = () => ({
	unusedRetentionMs: positiveIntegerSetting('MCP_CLIENT_UNUSED_RETENTION_MS'),
	sweepIntervalMs: positiveIntegerSetting('MCP_CLIENT_SWEEP_INTERVAL_MS')
});

/** Whether agent traces carry content: `AGENT_TRACE_CONTENT`, exactly `true` or `false`. */
export const agentTraceContent = (): boolean => {
	const value = process.env.AGENT_TRACE_CONTENT ?? APPLICATION_DEFAULTS.AGENT_TRACE_CONTENT;
	if (value === 'true') return true;
	if (value === 'false') return false;
	throw new Error('AGENT_TRACE_CONTENT must be "true" or "false"');
};

/** How long a browser session may last in total from sign-in, however often it is renewed. */
export const sessionLifetime = () => ({
	maxLifetimeMs: positiveIntegerSetting('SESSION_MAX_LIFETIME_DAYS') * 24 * 60 * 60 * 1000
});

/** Deployment admission for decompression, not a per-document product limit. */
export const archiveAdmissionLimits = () => ({
	maxTotalBytes: positiveInteger('ARCHIVE_MAX_EXPANDED_BYTES', 25 * 1024 * 1024),
	maxEntries: positiveInteger('ARCHIVE_MAX_ENTRIES', 2000)
});

/** The most bytes each small JSON or form endpoint reads from a request body. */
export const requestBodyLimits = () => ({
	clientErrorReport: positiveInteger(
		'CLIENT_ERROR_MAX_BODY_BYTES',
		REQUEST_ADMISSION_DEFAULTS.clientErrorBodyBytes
	),
	oauthRegistration: positiveInteger(
		'OAUTH_REGISTRATION_MAX_BODY_BYTES',
		REQUEST_ADMISSION_DEFAULTS.oauthRegistrationBodyBytes
	),
	oauthToken: positiveInteger(
		'OAUTH_TOKEN_MAX_BODY_BYTES',
		REQUEST_ADMISSION_DEFAULTS.oauthTokenBodyBytes
	)
});

/** How many browser error reports one user may send in one rolling window. */
export const clientErrorBudgetLimits = () => ({
	reportsPerWindow: positiveInteger(
		'CLIENT_ERROR_REPORTS_PER_WINDOW',
		REQUEST_ADMISSION_DEFAULTS.clientErrorReportsPerWindow
	),
	windowMs:
		positiveInteger(
			'CLIENT_ERROR_WINDOW_SECONDS',
			REQUEST_ADMISSION_DEFAULTS.clientErrorWindowSeconds
		) * 1000
});

/**
 * Deployment admission for an uploaded DOCX template: the stored file, the bytes its entries
 * inflate to, and its entry count. The defaults are the archive admission values, because a
 * template is the same kind of ZIP package.
 */
export const templateAdmissionLimits = () => ({
	maxBytes: positiveInteger('TEMPLATE_MAX_BYTES', 25 * 1024 * 1024),
	maxExpandedBytes: positiveInteger('TEMPLATE_MAX_EXPANDED_BYTES', 25 * 1024 * 1024),
	maxEntries: positiveInteger('TEMPLATE_MAX_ENTRIES', 2000)
});

/** The total time one connector operation may take before it fails (see APPLICATION_DEFAULTS). */
export const connectorOperationTimeoutMs = (): number => {
	const raw = process.env.CONNECTOR_OPERATION_TIMEOUT_MS;
	const value =
		raw === undefined ? Number(APPLICATION_DEFAULTS.CONNECTOR_OPERATION_TIMEOUT_MS) : Number(raw);
	if (!Number.isSafeInteger(value) || value < 1)
		throw new Error('CONNECTOR_OPERATION_TIMEOUT_MS must be a positive safe integer');
	return value;
};

/**
 * How many chat runs may execute at once, per account and for the deployment (ADR 0053). The
 * fallbacks are the defaults above, for a process that reads the environment before hydration.
 */
export const agentRunAdmissionLimits = () => ({
	perAccount: positiveInteger(
		'AGENT_MAX_ACTIVE_RUNS_PER_USER',
		Number(APPLICATION_DEFAULTS.AGENT_MAX_ACTIVE_RUNS_PER_USER)
	),
	total: positiveInteger(
		'AGENT_MAX_ACTIVE_RUNS',
		Number(APPLICATION_DEFAULTS.AGENT_MAX_ACTIVE_RUNS)
	)
});
