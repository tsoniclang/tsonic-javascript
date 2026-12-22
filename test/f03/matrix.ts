import { FixedArray } from "tsonic/collections";
import { product } from "./product.js";

export class Matrix<R extends comptime<uint32>, C extends comptime<uint32>> {
    cells: FixedArray<FixedArray<float32, C>, R>;

    constructor(cells: owned<FixedArray<FixedArray<float32, C>, R>>) {
        this.cells = move(cells);
    }

    static [operators.multiply]<
        M extends comptime<uint32>,
        K extends comptime<uint32>,
        N extends comptime<uint32>
    >(left: Matrix<M, K>, right: Matrix<K, N>): Matrix<M, N> {
        return product<M, K, N>(left, right);
    }
}
