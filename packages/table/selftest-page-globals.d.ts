// Globals of the generated table page. The selftests read them inside Playwright
// page.evaluate callbacks, which run in the browser; Node never sees these names.
declare var DATA: any[];
declare var TYPE_WAIT: number;
declare var STATUS: string | undefined;
declare var COLS: any[];
declare var SPEC_TAGS: Record<string, string[]>;
declare var TOGGLES: any[];
declare var BYKEY: Map<string, any>;
declare var hidden: Set<string>;
declare var filt: Record<string, any>;
declare var sortL: any[][];
declare var virtNow: boolean;
declare var detKey: string | null;
declare var axe: any;
declare var _ev: any[];
declare function tagsOf(k: string): string[];
declare function applyCols(...a: any[]): any;
declare function applyState(...a: any[]): any;
declare function drawCols(...a: any[]): any;
declare function ensureRow(...a: any[]): any;
declare function getState(...a: any[]): any;
declare function closeDetail(...a: any[]): any;
declare function openDetail(...a: any[]): any;
declare function printFit(...a: any[]): any;
declare function render(...a: any[]): any;
declare function saveHidden(...a: any[]): any;
declare function setAll(...a: any[]): any;
declare function setTheme(...a: any[]): any;
