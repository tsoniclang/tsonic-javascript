import assert from "node:assert/strict";
import { test } from "node:test";

const imports = 'import { FixedArray, Fin } from "tsonic/collections";\n';

const shapes = `class A { n:int32; constructor(){this.n=5;} }
class B { n:int32; constructor(){this.n=6;} }
function read(x:A|B):int32 { return is<A>(x) ? x.n : 10*x.n; }
function choose(flag:boolean):A|B { return flag ? new A() : new B(); }
function inspect(x:A|B|null):int32 {
    if (x === null) return -1;
    return read(x);
}
export function run(flag:boolean):int32 {
    const x=choose(flag);
    return inspect(x);
}`;

const lazy = `function maybe(n:mut<int32>,present:boolean):int32|null {
    n+=1;
    return present ? 7 : null;
}
function fallback(n:mut<int32>):int32 { n+=2; return 4; }
export function run(flag:boolean):int32 {
    let n=0;
    const value=maybe(n,flag) ?? fallback(n);
    return value*10+n;
}`;

const arrays = imports + `function next(count:mut<uint32>):uint32 {
    const result=count;
    count+=1;
    return result;
}
export function run(i:uint32):int32 {
    let count:uint32=0;
    let row=new FixedArray<int32,3>(2,3,4);
    row[next(count)] += 8;
    const proof=Fin.from<3>(i);
    return proof===null ? -1 : row[proof]*10 + int32(count);
}`;

const fill = imports + `export function run(i:uint32):int32 {
    let values=new FixedArray<int32|null,2>();
    let numbers=new FixedArray<int32,2>();
    let flags=new FixedArray<boolean,2>();
    values[1]=5;
    return flags[i] ? 0 : numbers[i]+(values[i]??9);
}`;

const nested = imports + `function swap(x:mut<int32>,y:mut<int32>):void { const old=x;x=y;y=old; }
export function run(i:uint32):int32 {
    let matrix=new FixedArray<FixedArray<int32,2>,2>(
        new FixedArray<int32,2>(1,2),new FixedArray<int32,2>(3,4));
    swap(matrix[0][0],matrix[1][0]);
    return matrix[i][0]*10+matrix[i][1];
}`;

const released = `class Log { n:int32; constructor(){this.n=0;} }
class Stamp {
    log:mut<Log>;
    constructor(log:mut<Log>){this.log=log;}
    @drop note(this:mut<Stamp>):void{this.log.n+=1;}
}
function make(log:mut<Log>,flag:boolean):origins<Stamp|null, log>{
    return flag ? new Stamp(log) : null;
}
export function run(flag:boolean):int32 {
    let log=new Log();
    {
        let stamp=make(log,flag);
        if(stamp!==null){const taken=move(stamp);stamp=null;}
    }
    return log.n;
}`;

const phases = `export function run(stop:int32):int32 {
    let x:int32|null=null;
    for(let i=0;i<5;i+=1){
        if(i===stop)break;
        if(x===null){x=i;continue;}
        x=x+i;
    }
    return x??-1;
}`;

const releaseArray = imports + `class Log {
    n:int32;
    constructor(){this.n=0;}
}
class Stamp {
    log:mut<Log>;
    constructor(log:mut<Log>){this.log=log;}
    @drop note(this:mut<Stamp>):void{this.log.n+=1;}
}
export function run():int32 {
    let a=new Log();
    let b=new Log();
    {
        let pair=new FixedArray<Stamp,2>(new Stamp(a),new Stamp(b));
    }
    return a.n*10+b.n;
}`;

const chooseOwner = `class Box {
    n:int32;
    constructor(n:int32){this.n=n;}
}
export function run(flag:boolean):int32 {
    const selected=(flag?new Box(3):null)??new Box(5);
    return selected.n;
}`;

export function collectionPrograms(library) {
    test("a smaller union can be lent after absence is excluded", async () => {
        const { run } = await library(shapes);
        assert.equal(run(true), 5);
        assert.equal(run(false), 60);
    });
    test("a coalescing left operand runs once and the right operand only on absence", async () => {
        const { run } = await library(lazy);
        assert.equal(run(true), 71);
        assert.equal(run(false), 43);
    });
    test("a compound assignment saves its index and a Fin proof has the same extent", async () => {
        const { run } = await library(arrays);
        assert.deepEqual([0, 1, 2, 3, 0xffffffff].map(i => run(i)), [101, 31, 41, -1, -1]);
    });
    test("filled arrays use their own default and a dynamic out-of-bounds access throws", async () => {
        const { run } = await library(fill);
        assert.deepEqual([run(0), run(1)], [9, 5]);
        assert.throws(() => run(2));
    });
    test("a nested array place keeps distinct mutable elements apart", async () => {
        const { run } = await library(nested);
        assert.deepEqual([run(0), run(1)], [32, 14]);
    });
    test("moving the active payload keeps its hook at the destination only", async () => {
        const { run } = await library(released);
        assert.deepEqual([run(true), run(false)], [1, 0]);
    });
    test("a continue reaches the update and a break keeps its current payload", async () => {
        const { run } = await library(phases);
        assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => run(i)), [-1, 0, 1, 3, 6, 10]);
    });
    test("leaving an array releases each stored owner once", async () => {
        const { run } = await library(releaseArray);
        assert.equal(run(), 11);
    });
    test("a coalescing choice can deliver a freshly constructed noncopyable owner", async () => {
        const { run } = await library(chooseOwner);
        assert.deepEqual([run(true), run(false)], [3, 5]);
    });
}
