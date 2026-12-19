
export function at4a9p(p0: string): boolean;

export function c8vjkd(p0: number, p1: any, p2: Function | null): any;

export function eds3ko(): string;

export function f5l94l(p0: any, p1: string): any;

export function guf4qz(p0: any): number;

export function hb3mzd(p0: number): void;

export function hq3vzt(p0: number, p1: any): number;

export function irk2fy(p0: number, p1: number, p2: number): any;

export function jg9yot(p0: any, p1: any, p2: any): any;

export function jgu9kn(p0: number, p1: string): any;

export function k3tq7e(p0: any, p1: any): any;

export function k7vbqz(p0: Uint8Array, p1: number, p2: number, p3: number, p4: any, p5: string, p6: any, p7: any, p8: any, p9: Function | null | undefined, p10: any): any;

export function ld2gsx(p0: any, p1: number): any;

export function nwekzr(p0: number): any;

export function p6rou1(p0: number): any;

export function pjftzm(p0: number, p1: any, p2: any, p3: boolean): any;

export function pprlx7(p0: number): any;

export function q4m8zt(p0: string): string;

export function q7nmxa(p0: number, p1: any, p2: number): any;

export function qmdw4c(): string;

export function qz3hmr(p0: Uint8Array): any;

export function r6mqtv(p0: number, p1: any): any;

export function r7w2kx(p0: any, p1: any, p2: any): any;

export function rbe1a4(p0: any): any;

export function rk7wq2(p0: number, p1: any, p2: any): any;

export function u3qr1f(p0: number, p1: number, p2: number): any;

export function uq4cun(p0: Uint8Array, p1: number, p2: number, p3: number, p4: any, p5: any, p6: any, p7: Function | null | undefined, p8: any): any;

export function urxw0w(): number;

export function uxyfpl(p0: number, p1: number, p2: number): any;

export function vicdld(p0: number): void;

export function vye52n(p0: any): any;

export function w3hx8e(p0: number, p1: any, p2: Function | null): any;

export function xqg0dt(p0: number, p1: number): any;

export function zt5kqw(p0: any, p1: any): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly at4a9p: (a: any) => number;
    readonly c8vjkd: (a: number, b: any, c: number) => [number, number, number];
    readonly eds3ko: () => [number, number];
    readonly f5l94l: (a: any, b: any) => [number, number, number];
    readonly guf4qz: (a: any) => [number, number, number];
    readonly hb3mzd: (a: number) => [number, number];
    readonly hq3vzt: (a: number, b: any) => [number, number, number];
    readonly irk2fy: (a: number, b: number, c: number) => [number, number, number];
    readonly jg9yot: (a: any, b: any, c: any) => [number, number, number];
    readonly jgu9kn: (a: number, b: any) => [number, number, number];
    readonly k3tq7e: (a: any, b: any) => [number, number, number];
    readonly k7vbqz: (a: number, b: number, c: number, d: number, e: number, f: any, g: any, h: any, i: any, j: any, k: number, l: any) => [number, number, number];
    readonly ld2gsx: (a: any, b: number) => [number, number, number];
    readonly nwekzr: (a: number) => [number, number, number];
    readonly p6rou1: (a: number) => [number, number, number];
    readonly pjftzm: (a: number, b: any, c: any, d: number) => [number, number, number];
    readonly pprlx7: (a: number) => [number, number, number];
    readonly q4m8zt: (a: any) => [number, number, number, number];
    readonly q7nmxa: (a: number, b: any, c: number) => [number, number, number];
    readonly qmdw4c: () => [number, number];
    readonly qz3hmr: (a: number, b: number) => [number, number, number];
    readonly r6mqtv: (a: number, b: any) => [number, number, number];
    readonly r7w2kx: (a: any, b: any, c: any) => [number, number, number];
    readonly rbe1a4: (a: any) => [number, number, number];
    readonly rk7wq2: (a: number, b: any, c: any) => [number, number, number];
    readonly u3qr1f: (a: number, b: number, c: number) => [number, number, number];
    readonly uq4cun: (a: number, b: number, c: number, d: number, e: number, f: any, g: any, h: any, i: number, j: any) => [number, number, number];
    readonly urxw0w: () => number;
    readonly uxyfpl: (a: number, b: number, c: number) => [number, number, number];
    readonly vicdld: (a: number) => [number, number];
    readonly vye52n: (a: any) => [number, number, number];
    readonly w3hx8e: (a: number, b: any, c: number) => [number, number, number];
    readonly xqg0dt: (a: number, b: number) => [number, number, number];
    readonly zt5kqw: (a: any, b: any) => [number, number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
