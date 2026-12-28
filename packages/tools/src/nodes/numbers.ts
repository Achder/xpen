import { defineNode } from '../graph/types'

/**
 * The numbers that a Number or Math node takes; a wired param limits them to its own range. The step is the finest one
 * of a param (Noise Freq), so that a node can hold the value of each.
 */
const range = { kind: 'number', min: -100_000, max: 100_000, step: 0.00001 } as const

/** The ends of the sliders of `min` and `max`; any number can be typed. */
const endSlider = { min: -100, max: 100 }

/** One number for one or more params. */
export const numberNode = defineNode({
    type: 'number',
    name: 'Number',
    category: 'number',
    inputs: [],
    output: 'number',
    params: {
        value: {
            ...range,
            label: 'Value',
            section: 'Number',
            default: 0.5,
            slider: { min: 'min', max: 'max' },
            hint: 'The number that each connected setting gets, within the range of that setting.',
        },
        min: {
            ...range,
            label: 'Min',
            section: 'Number',
            default: 0,
            slider: endSlider,
            hint: 'The left end of the Value slider. It does not limit the number.',
        },
        max: {
            ...range,
            label: 'Max',
            section: 'Number',
            default: 1,
            slider: endSlider,
            hint: 'The right end of the Value slider. It does not limit the number. A larger value is good for counts, for example columns.',
        },
    },
    lineArt: ({ value }) => value,
})

/** For the numbers of a Math node when nothing is wired to them; any number can be typed. */
const slider = { min: 0, max: 10 }

/** Makes one number of two. */
export const mathNode = defineNode({
    type: 'math',
    name: 'Math',
    category: 'number',
    inputs: [],
    output: 'number',
    params: {
        a: { ...range, slider, label: 'a', section: 'Math', default: 0, hint: 'The first number.' },
        b: { ...range, slider, label: 'b', section: 'Math', default: 1, hint: 'The second number.' },
        operation: {
            kind: 'select',
            label: 'Operation',
            section: 'Math',
            options: [
                { value: 'add', label: 'Add' },
                { value: 'subtract', label: 'Subtract' },
                { value: 'multiply', label: 'Multiply' },
                { value: 'divide', label: 'Divide' },
                { value: 'min', label: 'Minimum' },
                { value: 'max', label: 'Maximum' },
            ],
            default: 'multiply',
            hint: 'How the two numbers become one.',
        },
    },
    sockets: ['a', 'b'],
    lineArt({ a, b, operation }) {
        switch (operation) {
            case 'add':
                return a + b
            case 'subtract':
                return a - b
            case 'divide':
                // by 0: not finite, so the connected param keeps its own value
                return a / b
            case 'min':
                return Math.min(a, b)
            case 'max':
                return Math.max(a, b)
            default:
                return a * b
        }
    },
})
