import {
    bracketPair,
    quotePair,
    searchWrapIndex,
    vimFindTarget,
} from "@src/lib/editor_text"

describe("vimFindTarget", () => {
    test("f jumps to the next occurrence, skipping the caret's own", () => {
        expect(vimFindTarget("alpha beta", 0, "a", "f")).toBe(4)
        expect(vimFindTarget("aba", 0, "a", "f")).toBe(2)
    })

    test("f stays on the caret's logical line", () => {
        expect(vimFindTarget("ab\ncd", 1, "c", "f")).toBeNull()
        expect(vimFindTarget("ab a", 0, "a", "f")).toBe(3)
    })

    test("t stops one short of the occurrence, or stays put when adjacent", () => {
        expect(vimFindTarget("abcd", 0, "c", "t")).toBe(1)
        expect(vimFindTarget("abc", 0, "b", "t")).toBe(0)
    })

    test("a t repeat moves past the occurrence it sits next to", () => {
        expect(vimFindTarget("xaxa", 0, "a", "t", true)).toBe(2)
        // The adjacent occurrence is the only one: the repeat misses.
        expect(vimFindTarget("xab", 0, "a", "t", true)).toBeNull()
    })

    test("F jumps to the previous occurrence", () => {
        expect(vimFindTarget("axb", 2, "a", "F")).toBe(0)
    })

    test("F and T from the line's first character find nothing", () => {
        // lastIndexOf clamps a negative position to 0, which would
        // "find" the character under the caret itself.
        expect(vimFindTarget("abc", 0, "a", "F")).toBeNull()
        expect(vimFindTarget("ab", 0, "a", "T")).toBeNull()
        expect(vimFindTarget("ab", 1, "a", "T", true)).toBeNull()
    })

    test("F stays on the caret's logical line", () => {
        expect(vimFindTarget("ab\ncda", 4, "a", "F")).toBeNull()
    })

    test("T stops one past the previous occurrence, or stays put when adjacent", () => {
        expect(vimFindTarget("xay", 2, "a", "T")).toBe(2)
        expect(vimFindTarget("ab", 1, "a", "T")).toBe(1)
    })

    test("a T repeat moves past the occurrence it sits next to", () => {
        expect(vimFindTarget("axa", 2, "a", "T", true)).toBe(1)
    })
})

describe("searchWrapIndex", () => {
    test("forward searches at or after from", () => {
        expect(searchWrapIndex("abc abc", "abc", 4, false)).toBe(4)
    })

    test("forward wraps to the first match", () => {
        expect(searchWrapIndex("abc abc", "abc", 7, false)).toBe(0)
        expect(searchWrapIndex("abc", "abc", 1, false)).toBe(0)
    })

    test("backward finds the last match that ends at or before from", () => {
        expect(searchWrapIndex("abc x abc", "abc", 8, true)).toBe(0)
        expect(searchWrapIndex("xxabc", "abc", 5, true)).toBe(2)
        expect(searchWrapIndex("abc zz", "abc", 3, true)).toBe(0)
    })

    test("backward from the first match wraps to the last one", () => {
        // Nothing can end at or before the very start of the text:
        // the wrap must not re-find the match at 0.
        expect(searchWrapIndex("abc abc", "abc", 0, true)).toBe(4)
        expect(searchWrapIndex("zz abc", "abc", 2, true)).toBe(3)
        expect(searchWrapIndex("abc", "abc", 0, true)).toBe(0)
    })

    test("misses return null, as does an empty query", () => {
        expect(searchWrapIndex("abc def", "zz", 4, true)).toBeNull()
        expect(searchWrapIndex("abc", "", 0, false)).toBeNull()
    })
})

describe("bracketPair", () => {
    test("picks the innermost pair that encloses the caret", () => {
        expect(bracketPair("a (b (c) d) e", 6)).toEqual([5, 7])
    })

    test("mixed bracket types nest by their own kind", () => {
        expect(bracketPair("(a [b] c)", 4)).toEqual([3, 5])
    })

    test("a closer that matches nothing pops the opener without pairing", () => {
        expect(bracketPair("(a ] b)", 4)).toBeNull()
    })

    test("escaped brackets never pair", () => {
        expect(bracketPair("\\(a\\)", 2)).toBeNull()
    })

    test("takes the first pair later on the caret's line", () => {
        expect(bracketPair("x (a) y (b)", 0)).toEqual([2, 4])
    })

    test("the caret on the closer still counts as inside", () => {
        expect(bracketPair("(a) (b)", 5)).toEqual([4, 6])
    })

    test("no pair at all returns null", () => {
        expect(bracketPair("abc", 1)).toBeNull()
    })
})

describe("quotePair", () => {
    test("pairs ASCII double quotes around the caret", () => {
        expect(quotePair('say "hi" ok', 6, '"')).toEqual([4, 7])
    })

    test("pairs curly quotes as their ASCII family", () => {
        expect(quotePair("say “hi” ok", 6, '"')).toEqual([4, 7])
        expect(quotePair("say ‘curly’ done", 6, "'")).toEqual([4, 10])
    })

    test("a close-shaped quote with none open is a misdirected opener", () => {
        // Jira turns i"abc" into i”abc”: the only pair starts at the ”.
        expect(quotePair("i”abc”", 2, '"')).toEqual([1, 5])
    })

    test("single and backtick families pair independently", () => {
        expect(quotePair("a 'quote' b", 5, "'")).toEqual([2, 8])
        expect(quotePair("code `x = 1` here", 8, "`")).toEqual([5, 11])
    })

    test("backticks ignore curly quotes, but quotes pair between backticks", () => {
        expect(quotePair("“a`x`b”c", 4, "`")).toEqual([2, 4])
        expect(quotePair("`a“b”c`", 3, '"')).toEqual([2, 4])
    })

    test("escaped quotes never pair", () => {
        expect(quotePair('\\" a \\" b', 3, '"')).toBeNull()
    })

    test("an unmatched quote or unknown family returns null", () => {
        expect(quotePair("it's", 3, "'")).toBeNull()
        expect(quotePair("abc", 1, "x")).toBeNull()
    })
})
