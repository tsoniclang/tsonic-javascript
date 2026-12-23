// A constant array that is mostly zero: these elements differ.
export function change(array, positions, values) {
    for (let index = 0; index < positions.length; index += 1) array[positions[index]] = values[index];
    return array;
}

// Releases the elements from `count` on, the last one first. Each one is taken out first. After an error the others are
// released too, and the last error is thrown.
export function cutList(list, count, release) {
    let failed = false, last;
    while (list.length > count) {
        try {
            release(list.pop());
        } catch (error) {
            failed = true;
            last = error;
        }
    }
    if (failed) throw last;
}

// `copy` gives one more value of its own for each new element. `copy` and `release` are null if there is nothing to do.
export function resizeList(list, count, value, copy, release) {
    while (list.length < count) list.push(copy === null ? value : copy(value));
    if (release !== null) cutList(list, count, release);
    else if (list.length > count) list.length = count;
}
