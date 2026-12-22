export class Point implements ImplicitlyCopyable {
    x: int32;
    y: int32;

    constructor(x: int32, y: int32) {
        this.x = x;
        this.y = y;
    }
}

export class Pair<T extends ImplicitlyCopyable> implements ImplicitlyCopyable {
    first: origins<T, first>;
    second: origins<T, second>;

    constructor(first: T, second: T) {
        this.first = first;
        this.second = second;
    }
}

export function shift(line: Pair<Point>, dx: int32): Pair<Point> {
    let shifted = line;
    shifted.first.x += dx;
    shifted.second.x += dx;
    return move(shifted);
}
