/** Who fetched the data: saved in x-fetch and exported as the PROV-O agent. */
export interface Agent { name: string; version?: string; url?: string }

/** How a source was fetched: the `x-fetch` object in datapackage.json and the `fetch` object of a snapshot file. */
export interface FetchRecord {
	agent: Agent;
	method: string;
	arguments?: unknown;
	endpoints: string[];
	startedAt: string;
	endedAt: string;
	commit?: string;
	records: number;
	note?: string;
	/** Present when items came through `cached`: how many were fetched in this run, how many came from the cache, and the oldest fetch time. */
	cache?: { fresh: number; cached: number; oldest: string | null };
}

export interface SaveCall {
	method: string;
	endpoints: string[];
	arguments?: unknown;
	note?: string;
	/** Replaces the extractor's default agent, for a source with its own client package. */
	agent?: Agent;
	/** YYYY-MM-DD; keeps an imported file's own date instead of today. */
	retrieved?: string;
	/** Also writes the records as an OData feed in data/feeds/<name>/. */
	feed?: FeedOptions;
}

/** `fromRecords` options (packages/feed/feed.js). */
export interface FeedOptions {
	/** The record id that is the feed's Key. */
	key: string;
	/** Entity set name (default: the source name). */
	set?: string;
	title?: string;
	/** Records are an object by id; the id becomes the `key` property. */
	keyed?: boolean;
	/** No unique id: `key` is the record's 1-based position. */
	numbered?: boolean;
	/** Declared fields win over inferred types. */
	fields?: { name: string; type?: string; title?: string; description?: string; unit?: string }[];
	/** UCUM units of number properties. */
	units?: Record<string, string>;
	agent?: Agent;
}

export interface GetOptions {
	headers?: Record<string, string>;
	/** Retries on 429, 5xx, network errors and timeouts (default 3). */
	retries?: number;
	/** First wait between retries, doubled each time (default 500 ms); a Retry-After on 429 or 503 replaces it. */
	delayMs?: number;
	/** Each attempt stops after this long (default 30000 ms). */
	timeoutMs?: number;
	/** Longest wait a Retry-After can ask for (default 120000 ms). */
	maxWaitMs?: number;
	signal?: AbortSignal;
}
export interface ODataOptions {
	select?: string | string[];
	filter?: string;
	orderby?: string | string[];
	top?: number;
	/** Sent as `Prefer: odata.maxpagesize=N`. */
	pageSize?: number;
	/** More pages than this throws (default 1000). */
	maxPages?: number;
	/** Sent, never cached or saved. */
	headers?: Record<string, string>;
	/** Cache folder under `.cache` (default "odata"). */
	source?: string;
	/** An `odataSpec` result or its fields: Decimal and Int64 strings in number or integer fields become numbers. */
	schema?: ODataSpec | { name: string; type: string }[];
}
export interface ODataSpec {
	name: string;
	title?: string;
	description?: string;
	schema: { fields: { name: string; type: string; title?: string; description?: string; unit?: string; constraints?: { required: true } }[]; primaryKey: string[] };
	notes: string[];
}
export interface PoolOptions { concurrency?: number; delayMs?: number }

export interface ExtractorOptions {
	/** Project folder holding data/ and datapackage.json (default: the current folder). */
	dir?: string;
	dataDir?: string;
	packageFile?: string;
	/** Folder for the git commit recorded in x-fetch (default: dir). */
	repoDir?: string;
	/** Item cache folder (default: <dir>/.cache; keep it out of git). */
	cacheDir?: string;
	agent: Agent;
	mode?: "live" | "precache" | "offline";
	/** Cached items older than this are fetched again: milliseconds, or "30s", "10m", "24h", "7d". */
	maxAge?: number | string;
	refresh?: boolean;
}

export interface Settings { mode: "live" | "precache" | "offline"; maxAge: number; refresh: boolean }

export interface Extractor {
	/** Runs `run()` for the records, writes data/<name>.json and sets x-retrieved and x-fetch in the package. Nothing is written if it throws. */
	save<T = unknown>(name: string, call: SaveCall, run: () => Promise<T>): Promise<T>;
	/** Converts data/<name>.json into an OData feed (default folder data/feeds/<name>/, replaced); returns notes. */
	feed(name: string, opts: FeedOptions & { dir?: string }): string[];
	/** One item of a long fetch, through the cache. `fn` must return something JSON can hold. */
	cached<T>(source: string, key: string, fn: () => Promise<T>): Promise<T>;
	/** Command line: `[name ...] [--from file] [--precache | --offline] [--refresh] [--max-age 7d]`. A failing source sets exitCode 1. */
	run(sources: Record<string, (from?: string) => Promise<unknown>>, argv?: string[]): Promise<void>;
	get(url: string, as?: "text" | "json", opts?: GetOptions): Promise<any>;
	/** An OData v4 entity set as records: follows `@odata.nextLink`, drops `@odata.*`, each page through `cached`. */
	odata(url: string, opts?: ODataOptions): Promise<Record<string, unknown>[]>;
	/** Table Schema fields for an entity type, from `$metadata` (url: the service root or the `$metadata` URL). */
	odataSpec(url: string, opts?: { entity?: string; headers?: Record<string, string>; source?: string }): Promise<ODataSpec>;
	pool<T, R>(items: readonly T[], worker: (item: T, index: number) => Promise<R>, opts?: PoolOptions): Promise<R[]>;
	importFrom(file: string): { records: unknown; retrieved?: string; endpoints?: string[] };
	date(iso: string): string;
	dir: string;
	dataDir: string;
	packageFile: string;
	cacheDir: string;
	/** Mutable: the command-line flags set these. */
	settings: Settings;
}

export function createExtractor(opts: ExtractorOptions): Extractor;
export function get(url: string, as?: "text" | "json", opts?: GetOptions): Promise<any>;
export function pool<T, R>(items: readonly T[], worker: (item: T, index: number) => Promise<R>, opts?: PoolOptions): Promise<R[]>;
export function importFrom(file: string): { records: unknown; retrieved?: string; endpoints?: string[] };
export function date(iso: string): string;
export function commit(cwd: string): string | undefined;
export function duration(v: number | string): number;
