// A constant array that is mostly zero: these elements differ.
export function change(array, positions, values) {
    for (let index = 0; index < positions.length; index += 1) array[positions[index]] = values[index];
    return array;
}
