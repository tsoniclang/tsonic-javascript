export interface Token { kind: "word" | "space"; text: string; at?: number }
export interface Rule { name: string; accept(text: string): boolean }
export type Upper = { upper: boolean };
export type Settings = Upper & { limit?: number };
export declare class Store<K extends {}, V> {
    constructor(first?: V);
    static readonly most: number;
    static named(name: string): Store<string, string>;
    readonly size: number;
    label: string | undefined;
    protected values: Map<K, V>;
    set(key: K, value: V): this;
    get(key: K): V | undefined;
    each(call: (value: V, key: K) => void): void;
}
export declare let count: number;
export declare const version: "2.1.0";
export declare function increase(by?: number): void;
export declare function map<T, U>(list: readonly T[], call: (item: T, index: number) => U): U[];
export declare function longest<T extends string>(list: T[]): T | undefined;
export declare function later<T = void>(milliseconds?: number, value?: T): Promise<T>;
export declare function failing(value: unknown): Promise<string>;
export declare function split(text: string): Token[];
export declare function show(token: Token, settings?: Settings): string;
export declare function read(text: string, options: { as: "bytes" }): Uint8Array;
export declare function read(text: string, options: { as: "text"; upper?: boolean }): string;
export declare function read(text: string, options?: { as?: "bytes" | "text"; upper?: boolean } | null): string | Uint8Array;
export declare function sum(bytes: Uint8Array): Promise<number>;
export declare function waiting(work: () => Promise<number>): Promise<number>;
export declare function compile(pattern: string): (text: string, from?: number) => boolean;
export declare function rule(name: string): Rule;
export declare function check(rule: Rule, text: string): boolean;
