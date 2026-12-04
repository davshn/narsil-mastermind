/** `claude-opus-5-5` reads as `opus 5.5`. From narsil-check's map/classify.ts. */
export function shortModel(model) {
    const m = /claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(model);
    return m === null ? model : `${m[1]} ${m[2]}${m[3] !== undefined ? `.${m[3]}` : ''}`;
}
